/** Pure builders of the frame: data request, missing-resolver detection, readiness inputs. */
import type { Block, OkBlockNode, ParsedDocument } from "@8sk-tty/distill-schema";
import { blockFilters } from "../data/filtered.ts";
import { resolveEffectiveSort } from "../data/sort.ts";
import { DEFAULT_PRINT_MAX_ROWS } from "../internal/constants.ts";
import {
  filtersKey,
  type DataRequest,
  type EffectiveMode,
  type SpanWidth,
  type SlideScope,
} from "../internal/contracts.ts";
import type { ReplicaScope } from "./replica.tsx";
import type {
  DatasetState,
  DistillState,
  RendererDiagnostic,
  ResolvedFilter,
  SortSpec,
  Target,
  Tier,
} from "../types.ts";

function datasetOf(document: ParsedDocument, key: string | undefined) {
  if (key === undefined || !Object.hasOwn(document.datasets, key)) return undefined;
  const entry = document.datasets[key];
  return entry?.status === "ok" ? entry.dataset : undefined;
}

/**
 * Builds the request the frame gives `useDataset`. R4: the effective sort comes from
 * `resolveEffectiveSort` and nowhere else. R5: `maxRows` is for tables only.
 */
export function buildDataRequest(input: {
  node: OkBlockNode;
  document: ParsedDocument;
  purpose: DataRequest["purpose"];
  state: DistillState;
  setSort(blockId: string, sort: SortSpec[]): void;
  /** Tables ask for every row up to `print.maxRows` (`DataRequest.complete`): slides. */
  completeTables?: boolean | undefined;
  /** The tables are slides tables (`DataRequest.slides`); the page preview also completes, without it. */
  slides?: boolean | undefined;
  /** The replica of a `repeat` the block is drawn as: only its rows are asked for. */
  replica?: ReplicaScope | undefined;
}): DataRequest | undefined {
  const b = input.node.block;
  if (b.type === "repeat" || b.dataset === undefined) return undefined;
  const ds = datasetOf(input.document, b.dataset);
  const columns = ds?.columns ?? [];
  const { prefix, user } = resolveEffectiveSort(b, columns, input.state.sort[b.id], ds?.type);
  const request: DataRequest = {
    // Errors are raised with this id: a replica's are the repeat's.
    blockId: input.replica?.repeatId ?? b.id,
    datasetKey: b.dataset,
    purpose: input.purpose,
    maxRows:
      b.type === "table" ? (b.print?.maxRows ?? DEFAULT_PRINT_MAX_ROWS) : Number.POSITIVE_INFINITY,
    sort: user,
    filters: blockFilters(b, { document: input.document, state: input.state }, input.replica),
    setSort: (sort) => input.setSort(b.id, sort),
  };
  // Optional fields are set only when they matter, so a v0.2 request keeps its exact shape.
  if (input.replica) request.replica = { by: input.replica.by, value: input.replica.value };
  if (input.completeTables && b.type === "table") request.complete = true;
  if (input.slides && b.type === "table") request.slides = true;
  if (prefix.length > 0) request.sortPrefix = prefix;
  if (ds?.type === "ref" && ds.paging === "cursor") request.cursor = true;
  // transform is for inline datasets only; ref / url blocks ignore it (resolveEffectiveSort too)
  if (ds?.type === "inline" && b.transform !== undefined) request.transform = b.transform;
  return request;
}

/**
 * Seam decision 4: a ref dataset whose `sourceKey` has no resolver. Static, no store call. A page
 * dataset needs a `resolvers` key, a `paging: "cursor"` one a `cursorResolvers` key and a
 * `paging: "none"` one a `rowsResolvers` key (the store reads only that one for it), so each key set
 * is an input of its own.
 */
export function detectMissingResolver(
  document: ParsedDocument,
  block: Block,
  resolverKeys: ReadonlySet<string>,
  cursorResolverKeys: ReadonlySet<string>,
  rowsResolverKeys: ReadonlySet<string>,
): { datasetKey: string; sourceKey: string } | undefined {
  const ds = datasetOf(document, block.dataset);
  if (ds?.type !== "ref") return undefined;
  const keys =
    ds.paging === "none"
      ? rowsResolverKeys
      : ds.paging === "cursor"
        ? cursorResolverKeys
        : resolverKeys;
  if (keys.has(ds.sourceKey)) return undefined;
  return { datasetKey: block.dataset as string, sourceKey: ds.sourceKey };
}

export function missingResolverDiagnostic(
  block: Block,
  datasetKey: string,
  sourceKey: string,
): RendererDiagnostic {
  return {
    code: "resolver_missing",
    severity: "error",
    category: "semantic",
    // The data layer's path for this diagnostic: the same code + path lets report() collapse both.
    path: ["datasets", datasetKey, "sourceKey"],
    message: `dataset "${datasetKey}" needs a resolver for "${sourceKey}", but none was given`,
    blockId: block.id,
  };
}

/**
 * Inputs of `useBlockSettle` (seam decision 2): fixed length, primitives except the block
 * (stable per parsed document) and the ref columns. Ref data is described by value, never by the
 * changing state object, so scrolling a ref table never unsettles it; `width` is flattened.
 */
export function settleInputs(input: {
  block: Block;
  datasetKey: string | undefined;
  sort: readonly SortSpec[];
  filters: readonly ResolvedFilter[] | undefined;
  data: DatasetState | undefined;
  width: SpanWidth;
  mode: EffectiveMode;
  target: Target;
  tier: Tier;
  /** The block's slide scope. Only a chart takes it: see below. */
  slide?: SlideScope | undefined;
}): unknown[] {
  // Only a block whose report effect runs again when the frame unsettles it may have these as
  // inputs; markdown, KPI and insight would stay pending. The chart is the one that draws the size.
  const slide = input.block.type === "chart" ? input.slide : undefined;
  const d = input.data;
  const isRef = d?.kind === "ref";
  return [
    input.block,
    d?.kind ?? "none",
    input.datasetKey ?? "",
    JSON.stringify(input.sort),
    filtersKey(input.filters ?? []),
    // a ref table settles on its first range: its loading → ready change is not an input
    d === undefined || isRef ? "" : d.status,
    d === undefined || isRef ? -1 : d.total,
    d === undefined ? undefined : d.columns,
    d?.kind === "print" ? d.omitted : 0,
    d?.kind === "print" ? d.complete : true,
    input.width.kind,
    input.width.kind === "grid" ? input.width.span : input.width.width,
    input.mode,
    input.target,
    input.tier,
    slide?.height ?? -1,
    slide?.width ?? -1,
  ];
}
