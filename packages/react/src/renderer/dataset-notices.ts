/**
 * What a reader is told under a block whose dataset the limits cut (m9.md 3.1): inline rows are cut
 * by the parser (`ParsedDocument.truncated`), `url` rows by the data store. A block uses its own
 * `dataset` and, for an insight, the datasets its claims are checked against. A `repeat` says
 * nothing itself: each of its replicas does.
 */
import type { ParsedDocument } from "@8sk-tty/distill-schema";
import { useMemo } from "react";
import { useUrlCuts } from "../data/index.tsx";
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

export function datasetsOf(block: object): string[] {
  const { type, dataset, props } = block as {
    type?: unknown;
    dataset?: unknown;
    props?: { claims?: unknown };
  };
  if (type === "repeat") return [];
  const ids = typeof dataset === "string" ? [dataset] : [];
  if (type === "insight" && Array.isArray(props?.claims)) {
    for (const claim of props.claims as { dataset?: unknown }[]) {
      if (typeof claim?.dataset === "string") ids.push(claim.dataset);
    }
  }
  return [...new Set(ids)];
}

/** The cuts the parser made, by dataset id. */
export function parsedCuts(document: ParsedDocument): Map<string, DatasetCut> {
  const cuts = new Map<string, DatasetCut>();
  for (const { id, rows, values } of document?.truncated?.datasets ?? []) {
    const entry = Object.hasOwn(document.datasets, id) ? document.datasets[id] : undefined;
    if (entry?.status !== "ok" || entry.dataset.type !== "inline") continue;
    cuts.set(id, { rows, values, count: entry.dataset.rows.length });
  }
  return cuts;
}

/** The answer of `useUrlCuts` as cuts by dataset id. */
export function urlCuts(snapshot: string): Map<string, DatasetCut> {
  const entries = JSON.parse(snapshot) as [string, boolean, boolean, number][];
  return new Map(entries.map(([id, rows, values, count]) => [id, { rows, values, count }]));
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

/** The text notices of each block, for the slide planner. */
export function noticesByBlock(
  cuts: ReadonlyMap<string, DatasetCut>,
  messages: Pick<Messages, "rowsTruncated" | "valuesTruncated">,
  formatters: Pick<Formatters, "number">,
): (block: object) => string[] {
  return (block) => noticeLines(datasetsOf(block), cuts, messages, formatters);
}

export function useDatasetNotices(block: object): string[] {
  const { document, messages, formatters } = useRenderContext();
  const ids = datasetsOf(block);
  const fetched = useUrlCuts(ids);
  const parsed = useMemo(() => parsedCuts(document), [document]);
  return noticeLines(ids, new Map([...parsed, ...urlCuts(fetched)]), messages, formatters);
}
