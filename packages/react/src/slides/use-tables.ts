// The pre-plan fetch (m4.md 3.1): every table the deck shows is read before it is planned, because the
// number of its slides depends on its rows.
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import { useContext } from "react";
import { displayedColumns } from "../blocks/table/logic.ts";
import { allColumnsOf } from "../data/columns.ts";
import { isDatasetFiltered } from "../data/filtered.ts";
import { useBulkDataset } from "../data/index.tsx";
import type { DataRequest, RenderContextValue } from "../internal/contracts.ts";
import { datasetUnavailable, UrlAccessContext } from "../renderer/dataset-unavailable.ts";
import type { RendererInternals } from "../renderer/internals.ts";
import { buildDataRequest, detectMissingResolver } from "../renderer/request.ts";
import type { TableFacts } from "./plan/index.ts";
import { isDrawn, resolveNode } from "./plan/tree.ts";
import { onlySparklineColumns } from "./table-columns.ts";
import { slideTableEntries, slideTableFacts } from "./table-entries.ts";

const noSort = () => {};

/** The table blocks slides mode draws, with the current switch selection. */
function tablesOf(root: BlockNode, selection: Readonly<Record<string, string>>): OkBlockNode[] {
  const found: OkBlockNode[] = [];
  const visit = (node: BlockNode) => {
    const drawn = isDrawn(node) ? resolveNode(node, selection) : undefined;
    if (drawn?.status !== "ok") return;
    if (drawn.block.type === "table") found.push(drawn);
    drawn.children.forEach(visit);
  };
  visit(root);
  return found;
}

export function useSlideTables(
  ctx: RenderContextValue,
  internals: RendererInternals,
  /** The tree the deck shows; undefined when it shows nothing, and then nothing is requested. */
  shown: BlockNode | undefined,
): { settled: boolean; facts: ReadonlyMap<string, TableFacts>; unread: ReadonlySet<string> } {
  const { document, state, messages } = ctx;
  const urlAccess = useContext(UrlAccessContext);
  const fetched: { node: OkBlockNode; request: DataRequest }[] = [];
  for (const node of shown ? tablesOf(shown, state.switch) : []) {
    const { resolverKeys, cursorResolverKeys } = internals;
    if (detectMissingResolver(document, node.block, resolverKeys, cursorResolverKeys)) continue;
    // A `url` table that may not be fetched stays "loading" for good: the deck must not wait for it.
    if (datasetUnavailable({ document, block: node.block, access: urlAccess, messages })) continue;
    const request = buildDataRequest({
      node,
      document,
      purpose: internals.dataPurpose,
      state,
      setSort: noSort,
      completeTables: true,
      slides: true,
    });
    if (request) fetched.push({ node, request });
  }
  const bulk = useBulkDataset(fetched.map((f) => f.request));

  const facts = new Map<string, TableFacts>();
  for (const [i, { node, request }] of fetched.entries()) {
    const data = bulk.states[i];
    const block = node.block;
    // Not loaded (failed): no facts, so it is planned at the fallback height and never split.
    if (block.type !== "table" || data === undefined || data.kind === "ref") continue;
    if (data.status !== "ready" && data.status !== "empty") continue;
    const entry = document.datasets[request.datasetKey];
    const refData = entry?.status === "ok" && entry.dataset.type === "ref";
    const groupBy = block.props?.groupBy;
    const filtered = isDatasetFiltered(request.datasetKey, ctx);
    const allColumns = allColumnsOf(data);
    const { columns, sparklines } = block.props ?? {};
    const displayed = displayedColumns(columns, data.columns, sparklines, allColumns);
    const entries = slideTableEntries({
      rows: data.rows,
      columns: allColumns,
      groupBy: refData ? undefined : groupBy,
      showSubtotals: !refData && !filtered && (groupBy?.subtotals?.length ?? 0) > 0,
    });
    facts.set(block.id, {
      ...slideTableFacts(entries, { omitted: data.kind === "print" ? data.omitted : 0 }, filtered),
      // The CSV button of the screen table; print plans with it too, so both split alike.
      toolbar: ctx.csvExport && block.props?.csv !== false && !onlySparklineColumns(displayed),
    });
  }
  const unread = new Set(fetched.map((f) => f.node.block.id).filter((id) => !facts.has(id)));
  return { settled: bulk.settled, facts, unread };
}
