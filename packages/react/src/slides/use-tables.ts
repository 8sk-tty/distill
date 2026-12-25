// The pre-plan fetch (m4.md 3.1): every table the deck shows is read before it is planned, because the
// number of its slides depends on its rows. A `repeat` of tables has one table per replica. A `url` or `paging: "none"`
// repeat needs the dataset's rows too: without `values` they give its replicas, and a replica that is
// neither a chart nor a table is measured over them.
import type { BlockNode, OkBlockNode, Row } from "@8sk-tty/distill-schema";
import { replicaState, holdsAllRows } from "@8sk-tty/distill-schema/internal";
import { useContext } from "react";
import { displayedColumns } from "../blocks/table/logic.ts";
import { allColumnsOf } from "../data/columns.ts";
import { isDatasetFiltered } from "../data/filtered.ts";
import { useBulkDataset } from "../data/index.tsx";
import type { DataRequest, RenderContextValue } from "../internal/contracts.ts";
import { emptyText, hasRows } from "../ui/empty-text.ts";
import { datasetUnavailable, UrlAccessContext } from "../renderer/dataset-unavailable.ts";
import type { RendererInternals } from "../renderer/internals.ts";
import { documentBlockIds, type ReplicaScope } from "../renderer/replica.tsx";
import { buildDataRequest, detectMissingResolver } from "../renderer/request.ts";
import type { TableFacts } from "./plan/index.ts";
import { slideReplicas } from "./plan/replicas.ts";
import { isDrawn, resolveNode } from "./plan/tree.ts";
import { isBareRepeat } from "./bare-repeat.ts";
import { offersCsv } from "./table-columns.ts";
import { slideTableEntries, slideTableFacts } from "./table-entries.ts";

const noSort = () => {};

/** A table the deck shows: a block of the document, or one replica of a `repeat`. */
interface Shown {
  node: OkBlockNode;
  replica?: ReplicaScope;
}

/** The table and repeat blocks slides mode draws, with the current switch selection. */
function blocksOf(root: BlockNode, selection: Readonly<Record<string, string>>): OkBlockNode[] {
  const found: OkBlockNode[] = [];
  const visit = (node: BlockNode) => {
    const drawn = isDrawn(node) ? resolveNode(node, selection) : undefined;
    if (drawn?.status !== "ok") return;
    if (drawn.block.type === "table" || drawn.block.type === "repeat") found.push(drawn);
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
): {
  settled: boolean;
  facts: ReadonlyMap<string, TableFacts>;
  unread: ReadonlySet<string>;
  /** All rows of the `url` datasets whose repeats need them before the plan, once arrived. */
  rows: ReadonlyMap<string, readonly Row[]>;
} {
  const { document, state, messages } = ctx;
  const urlAccess = useContext(UrlAccessContext);
  // A repeat drawn as one fallback card asks for nothing.
  const blocks = (shown ? blocksOf(shown, state.switch) : []).filter(
    (node) =>
      node.block.type !== "repeat" || !isBareRepeat(document, node, internals, urlAccess, messages),
  );
  // A `url` dataset that may not be fetched, or a `paging: "none"` one without its function, stays "loading" for good: the deck must not wait for it.
  const unavailable = (node: OkBlockNode) =>
    datasetUnavailable({ document, block: node.block, access: urlAccess, messages }) !== undefined;

  const valueRequests = new Map<string, DataRequest>();
  for (const { block, ...node } of blocks) {
    if (block.type !== "repeat") continue;
    const { values: listed, template } = block.props;
    // Listed values and a template of a planned height: the plan needs no rows of the dataset.
    if (listed !== undefined && (template.type === "chart" || template.type === "table")) continue;
    const key = block.dataset!;
    const entry = document.datasets[key];
    // Inline rows are in the document, and a paged `ref` dataset has no rows to take values from.
    if (entry?.status !== "ok" || valueRequests.has(key)) continue;
    if (entry.dataset.type === "inline" || !holdsAllRows(entry.dataset)) continue;
    if (unavailable({ ...node, block })) continue;
    // No filter, sort or transform: the values come from all rows.
    valueRequests.set(key, {
      blockId: block.id,
      datasetKey: key,
      purpose: internals.dataPurpose,
      maxRows: Number.POSITIVE_INFINITY,
      sort: [],
      filters: [],
      setSort: noSort,
      complete: true,
    });
  }
  const values = useBulkDataset([...valueRequests.values()]);
  const rows = new Map<string, readonly Row[]>();
  for (const [i, key] of [...valueRequests.keys()].entries()) {
    const data = values.states[i];
    if (data && "rows" in data && (data.status === "ready" || data.status === "empty"))
      rows.set(key, data.rows);
  }

  const tables: Shown[] = [];
  let ids: ReadonlySet<string> | undefined;
  for (const node of blocks) {
    const { block } = node;
    if (block.type === "table") tables.push({ node });
    if (block.type !== "repeat" || block.props.template.type !== "table") continue;
    ids ??= documentBlockIds(document.root);
    const found = slideReplicas(node, document.datasets, ids, (id) => rows.get(id));
    for (const { node: replicaNode, ...replica } of found?.replicas ?? [])
      tables.push({
        node: replicaNode,
        replica: {
          ...replica,
          by: block.props.by,
          blockId: replicaNode.block.id,
          path: replicaNode.path,
          node: replicaNode,
        },
      });
  }

  const fetched: (Shown & { request: DataRequest })[] = [];
  for (const { node, replica } of tables) {
    const { resolverKeys, cursorResolverKeys, rowsResolverKeys } = internals;
    const keys = [resolverKeys, cursorResolverKeys, rowsResolverKeys] as const;
    if (detectMissingResolver(document, node.block, ...keys)) continue;
    if (unavailable(node)) continue;
    // A replica's sort is kept by the repeat's id and its number, not by its block id.
    const own = replica && replicaState(state.repeat, replica);
    const request = buildDataRequest({
      node,
      document,
      purpose: internals.dataPurpose,
      state: replica ? { ...state, sort: own?.sort ? { [replica.blockId]: own.sort } : {} } : state,
      setSort: noSort,
      completeTables: true,
      slides: true,
      replica,
    });
    if (request) fetched.push({ node, replica, request });
  }
  const bulk = useBulkDataset(fetched.map((f) => f.request));

  const facts = new Map<string, TableFacts>();
  for (const [i, { node, replica, request }] of fetched.entries()) {
    const data = bulk.states[i];
    const block = node.block;
    // Not loaded (failed): no facts, so it is planned at the fallback height and never split.
    if (block.type !== "table" || data === undefined || data.kind === "ref") continue;
    if (data.status !== "ready" && data.status !== "empty") continue;
    const entry = document.datasets[request.datasetKey];
    const refData = entry?.status === "ok" && !holdsAllRows(entry.dataset);
    const groupBy = block.props?.groupBy;
    // A replica is a filtered table: it shows no totals.
    const filtered = isDatasetFiltered(request.datasetKey, ctx, replica);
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
      toolbar: offersCsv(ctx.csvExport, block, displayed),
      // The text the block will show: the same function as its frame (renderer/block-frame).
      ...(hasRows(data) ? {} : { emptyText: emptyText(block, { document, state }, messages) }),
    });
  }
  const unread = new Set(fetched.map((f) => f.node.block.id).filter((id) => !facts.has(id)));
  return { settled: values.settled && bulk.settled, facts, unread, rows };
}
