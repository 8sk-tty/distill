/**
 * What a reader is told under a block whose dataset the limits cut (m9.md 3.1). The parser says
 * what it cut in `ParsedDocument.truncated` (inline rows; columns and cells of any dataset), the
 * data store what it cut from fetched `url` rows. Only a block that draws from a dataset says so:
 * a chart, table or custom block its own `dataset`, an insight those its claims are checked
 * against. A container says nothing. Nor does a `repeat`, since each of its replicas does; one the
 * limits or its data left without a replica says it itself.
 */
import type { Block, BlockType, ParsedDocument } from "@8sk-tty/distill-schema";
import { expandRepeat } from "@8sk-tty/distill-schema/internal";
import { useMemo } from "react";
import { useFetchedRows, useUrlCuts } from "../data/index.tsx";
import { interpolate } from "../i18n/index.ts";
import type { Messages } from "../internal/contracts.ts";
import type { Formatters } from "../types.ts";
import { useRenderContext } from "./context.ts";

/** A cut dataset: what was cut, and the number of rows in use. */
export interface DatasetCut {
  rows: boolean;
  values: boolean;
  count: number;
}

/** Where the datasets a block draws from are named. A new block type has to be put here. */
const DRAWS_FROM: Record<BlockType, "dataset" | "claims" | "nothing"> = {
  chart: "dataset",
  table: "dataset",
  custom: "dataset",
  insight: "claims",
  grid: "nothing",
  switch: "nothing",
  stack: "nothing",
  section: "nothing",
  kpi_grid: "nothing",
  markdown: "nothing",
  page_break: "nothing",
  callout: "nothing",
  image: "nothing",
  divider: "nothing",
  repeat: "nothing",
};

export function datasetsOf(block: object): string[] {
  const { type, dataset, props } = block as {
    type?: BlockType;
    dataset?: unknown;
    props?: { claims?: unknown };
  };
  const from = type !== undefined && Object.hasOwn(DRAWS_FROM, type) ? DRAWS_FROM[type] : undefined;
  if (from === "dataset") return typeof dataset === "string" ? [dataset] : [];
  if (from !== "claims" || !Array.isArray(props?.claims)) return [];
  const ids = (props.claims as { dataset?: unknown }[]).map((claim) => claim?.dataset);
  return [...new Set(ids.filter((id) => typeof id === "string"))];
}

type RepeatBlock = Extract<Block, { type: "repeat" }>;

/** Whether no replica will say what was cut: the values are known, and there are none. */
function withoutReplicas(
  document: ParsedDocument,
  block: RepeatBlock,
  rows: Parameters<typeof expandRepeat>[2],
): boolean {
  const entry = Object.hasOwn(document.datasets, block.dataset)
    ? document.datasets[block.dataset]
    : undefined;
  if (entry?.status !== "ok") return false;
  const expansion = expandRepeat(block, entry.dataset, rows);
  return expansion !== "pending" && expansion.replicas.length === 0;
}

/**
 * The cuts the parser made, by dataset id. It cuts rows from `inline` data only, so only there is
 * the number of rows in use known.
 */
export function parsedCuts(document: ParsedDocument): Map<string, DatasetCut> {
  const cuts = new Map<string, DatasetCut>();
  for (const { id, rows, values } of document?.truncated?.datasets ?? []) {
    const entry = Object.hasOwn(document.datasets, id) ? document.datasets[id] : undefined;
    if (entry?.status !== "ok") continue;
    const inline = entry.dataset.type === "inline" ? entry.dataset.rows : undefined;
    cuts.set(id, { rows: rows && inline !== undefined, values, count: inline?.length ?? 0 });
  }
  return cuts;
}

/** The parser's cuts and those of the fetched rows (`useUrlCuts`): neither hides the other. */
export function mergedCuts(
  parsed: ReadonlyMap<string, DatasetCut>,
  fetched: string,
): Map<string, DatasetCut> {
  const cuts = new Map(parsed);
  const entries = JSON.parse(fetched) as [string, boolean, boolean, number][];
  for (const [id, rows, values, count] of entries) {
    const known = cuts.get(id);
    cuts.set(id, {
      rows: rows || (known?.rows ?? false),
      values: values || (known?.values ?? false),
      count: rows ? count : (known?.count ?? count),
    });
  }
  return cuts;
}

/** The notice lines for the datasets `ids`, each sentence once. */
export function noticeLines(
  ids: readonly string[],
  cuts: ReadonlyMap<string, DatasetCut>,
  messages: Pick<Messages, "rowsTruncated" | "valuesTruncated">,
  formatters: Pick<Formatters, "number">,
): string[] {
  const lines = new Set<string>();
  for (const id of ids) {
    const cut = cuts.get(id);
    if (cut?.rows)
      lines.add(interpolate(messages.rowsTruncated, { count: formatters.number(cut.count) }));
    if (cut?.values) lines.add(messages.valuesTruncated);
  }
  return [...lines];
}

/**
 * The text notices of each block, for the slide planner. `ownRepeat`: the block is a `repeat` that
 * says those of its dataset itself.
 */
export function noticesByBlock(
  cuts: ReadonlyMap<string, DatasetCut>,
  messages: Pick<Messages, "rowsTruncated" | "valuesTruncated">,
  formatters: Pick<Formatters, "number">,
): (block: object, ownRepeat?: boolean) => string[] {
  return (block, ownRepeat) => {
    const ids = ownRepeat ? [(block as RepeatBlock).dataset] : datasetsOf(block);
    return noticeLines(ids, cuts, messages, formatters);
  };
}

export function useDatasetNotices(block: object): string[] {
  const { document, messages, formatters } = useRenderContext();
  const repeat = (block as Block).type === "repeat" ? (block as RepeatBlock) : undefined;
  const rows = useFetchedRows(repeat?.dataset ?? "");
  // Kept between renders: without written values it reads every row.
  const own = useMemo(
    () => repeat !== undefined && withoutReplicas(document, repeat, rows),
    [document, repeat, rows],
  );
  const ids = repeat && own ? [repeat.dataset] : datasetsOf(block);
  const fetched = useUrlCuts(ids);
  const parsed = useMemo(() => parsedCuts(document), [document]);
  return noticeLines(ids, mergedCuts(parsed, fetched), messages, formatters);
}
