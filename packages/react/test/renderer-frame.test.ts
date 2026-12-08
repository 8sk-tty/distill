import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument, type OkBlockNode, type ParsedDocument } from "@8sk-tty/distill-schema";
import { buildBlockProps } from "../src/renderer/block-props.ts";
import { createBoundaryGuard, deriveFromError, deriveFromProps, INITIAL_BOUNDARY } from "../src/renderer/boundary-state.ts";
import { dataPurpose } from "../src/renderer/data-purpose.ts";
import { buildDataRequest, detectMissingResolver, missingResolverDiagnostic, settleInputs } from "../src/renderer/request.ts";
import { rootStyle } from "../src/renderer/root.ts";
import { entryStatus, recordStatus, sameInputs } from "../src/renderer/settle-status.ts";
import { DEFAULT_PRINT_MAX_ROWS } from "../src/internal/constants.ts";
import type { DatasetState, Target } from "../src/types.ts";
import { VERSION } from "../src/version.ts";

const SAMPLES = join(import.meta.dirname, "../../../samples");
function load(name: string): ParsedDocument {
  const r = safeParseDocument(JSON.parse(readFileSync(join(SAMPLES, `${name}.json`), "utf8")), { rendererVersion: VERSION });
  if (!r.success) throw new Error(name);
  return r.document;
}
function find(node: ParsedDocument["root"], id: string): OkBlockNode {
  if (node.status === "ok") {
    if (node.block.id === id) return node;
    for (const c of node.children) {
      try {
        return find(c, id);
      } catch {}
    }
  }
  throw new Error(`no ${id}`);
}

describe("data purpose mapping (seam decision 8, contracts print-paths table)", () => {
  const rows: { name: string; targetProp: Target; browserPrint: boolean; printCopy: boolean; expected: "screen" | "print" | "snapshot" }[] = [
    { name: "screen", targetProp: "screen", browserPrint: false, printCopy: false, expected: "screen" },
    { name: "print button (offscreen copy)", targetProp: "screen", browserPrint: false, printCopy: true, expected: "print" },
    { name: 'target="print" mount', targetProp: "print", browserPrint: false, printCopy: false, expected: "print" },
    { name: "Ctrl+P (beforeprint) on a screen tree", targetProp: "screen", browserPrint: true, printCopy: false, expected: "snapshot" },
    { name: 'target="print" + beforeprint: print wins', targetProp: "print", browserPrint: true, printCopy: false, expected: "print" },
    { name: "print copy while beforeprint fires: print", targetProp: "screen", browserPrint: true, printCopy: true, expected: "print" },
    { name: 'target="print" copy', targetProp: "print", browserPrint: false, printCopy: true, expected: "print" },
  ];
  for (const r of rows) test(r.name, () => expect(dataPurpose(r)).toBe(r.expected));
});

describe("buildDataRequest (R4, R5)", () => {
  const doc = load("clean/monthly-report");
  const base = { document: doc, setSort: () => {} };
  test("no dataset → no request", () => {
    expect(buildDataRequest({ ...base, node: find(doc.root, "root"), purpose: "screen", state: { switch: {}, sort: {} } })).toBeUndefined();
  });
  test("a table gets print.maxRows ?? the default; others get Infinity (R5)", () => {
    const table = find(doc.root, "orders-table");
    const req = buildDataRequest({ ...base, node: table, purpose: "print", state: { switch: {}, sort: {} } })!;
    expect(req.maxRows).toBe(table.block.print?.maxRows ?? DEFAULT_PRINT_MAX_ROWS);
    const withMax = { ...table, block: { ...table.block, print: { maxRows: 7 } } } as OkBlockNode;
    expect(buildDataRequest({ ...base, node: withMax, purpose: "print", state: { switch: {}, sort: {} } })!.maxRows).toBe(7);
    const zero = { ...table, block: { ...table.block, print: { maxRows: 0 } } } as OkBlockNode;
    expect(buildDataRequest({ ...base, node: zero, purpose: "print", state: { switch: {}, sort: {} } })!.maxRows).toBe(0);
    const chart = [...collect(doc.root)].find((n) => n.block.type === "chart")!;
    expect(buildDataRequest({ ...base, node: chart, purpose: "print", state: { switch: {}, sort: {} } })!.maxRows).toBe(Number.POSITIVE_INFINITY);
  });
  test("the sort goes through resolveEffectiveSort: state first, then defaultSort, sanitized", () => {
    const table = find(doc.root, "orders-table");
    const cols = (doc.datasets[table.block.dataset!] as { status: "ok"; dataset: { columns: { key: string }[] } }).dataset.columns;
    const key = cols[0]!.key;
    const req = buildDataRequest({ ...base, node: table, purpose: "screen", state: { switch: {}, sort: { "orders-table": [{ field: key, dir: "desc" }] } } })!;
    expect(req.sort).toEqual([{ field: key, dir: "desc" }]);
    const bad = buildDataRequest({ ...base, node: table, purpose: "screen", state: { switch: {}, sort: { "orders-table": [{ field: "no_such_column", dir: "asc" }] } } })!;
    expect(bad.sort.every((s) => cols.some((c) => c.key === s.field))).toBe(true);
    const chart = [...collect(doc.root)].find((n) => n.block.type === "chart")!;
    expect(buildDataRequest({ ...base, node: chart, purpose: "screen", state: { switch: {}, sort: { [chart.block.id]: [{ field: "x", dir: "asc" }] } } })!.sort).toEqual([]);
  });
  test("setSort of the request writes for this block id", () => {
    const calls: unknown[] = [];
    const table = find(doc.root, "orders-table");
    const req = buildDataRequest({ document: doc, node: table, purpose: "screen", state: { switch: {}, sort: {} }, setSort: (id, s) => calls.push([id, s]) })!;
    req.setSort([{ field: "a", dir: "asc" }]);
    expect(calls).toEqual([["orders-table", [{ field: "a", dir: "asc" }]]]);
    expect(req.blockId).toBe("orders-table");
    expect(req.datasetKey).toBe(table.block.dataset!);
    expect(req.purpose).toBe("screen");
  });
});

function* collect(node: ParsedDocument["root"]): Generator<OkBlockNode> {
  if (node.status !== "ok") return;
  yield node;
  for (const c of node.children) yield* collect(c);
}

describe("missing resolver (seam decision 4)", () => {
  const doc = load("clean/ref-table");
  const table = [...collect(doc.root)].find((n) => n.block.type === "table")!;
  test("a ref dataset without a resolver is detected; with one it is not", () => {
    const found = detectMissingResolver(doc, table.block, new Set());
    expect(found?.sourceKey).toBe("orders");
    expect(found?.datasetKey).toBe(table.block.dataset!);
    expect(detectMissingResolver(doc, table.block, new Set(["orders"]))).toBeUndefined();
  });
  test("inline datasets and blocks without a dataset never need one", () => {
    const inline = load("clean/kpi-dashboard");
    for (const n of collect(inline.root)) expect(detectMissingResolver(inline, n.block, new Set())).toBeUndefined();
  });
  test("the diagnostic is a resolver_missing warning at the dataset path with the block id", () => {
    const d = missingResolverDiagnostic(table.block, "ds", "orders");
    expect(d).toMatchObject({ code: "resolver_missing", path: ["datasets", "ds"], blockId: table.block.id });
  });
});

describe("settleInputs (seam decision 2)", () => {
  const doc = load("clean/monthly-report");
  const table = find(doc.root, "orders-table");
  const columns: never[] = [];
  const mk = (data: DatasetState | undefined, over: Partial<Parameters<typeof settleInputs>[0]> = {}) =>
    settleInputs({ block: table.block, datasetKey: "ds", sort: [], data, width: { kind: "grid", span: 12 }, mode: "dashboard", target: "screen", tier: "wide", ...over });
  const ref = (over: Record<string, unknown> = {}) =>
    ({ kind: "ref", status: "loading", columns, total: undefined, sort: [], setSort: () => {}, getRow: () => ({ state: "pending" }), ensureRange() {}, retry() {}, ...over }) as unknown as DatasetState;

  test("a fresh width object with the same values is the same input", () => {
    expect(sameInputs(mk(undefined, { width: { kind: "grid", span: 6 } }), mk(undefined, { width: { kind: "grid", span: 6 } }))).toBe(true);
    expect(sameInputs(mk(undefined, { width: { kind: "flow", width: "half" } }), mk(undefined, { width: { kind: "flow", width: "full" } }))).toBe(false);
    expect(sameInputs(mk(undefined, { width: { kind: "grid", span: 6 } }), mk(undefined, { width: { kind: "grid", span: 12 } }))).toBe(false);
  });
  test("ref data: paging and status changes never change the inputs", () => {
    const a = mk(ref());
    const b = mk(ref({ status: "ready", total: 100000, getRow: () => ({ state: "pending" }) }));
    expect(sameInputs(a, b)).toBe(true);
  });
  test("ref data: another sort, dataset or columns identity changes the inputs", () => {
    expect(sameInputs(mk(ref()), mk(ref(), { sort: [{ field: "a", dir: "asc" }] }))).toBe(false);
    expect(sameInputs(mk(ref()), mk(ref(), { datasetKey: "other" }))).toBe(false);
    expect(sameInputs(mk(ref()), mk(ref({ columns: [] })))).toBe(false);
  });
  test("print data: the status change (loading → ready) changes the inputs", () => {
    const p = (status: string) => ({ kind: "print", status, columns, rows: [], total: 5, omitted: 0, complete: true }) as unknown as DatasetState;
    expect(sameInputs(mk(p("loading")), mk(p("ready")))).toBe(false);
    expect(sameInputs(mk(p("ready")), mk(p("ready")))).toBe(true);
  });
  test("mode, target, tier and the block change the inputs", () => {
    expect(sameInputs(mk(undefined), mk(undefined, { mode: "report" }))).toBe(false);
    expect(sameInputs(mk(undefined), mk(undefined, { target: "print" }))).toBe(false);
    expect(sameInputs(mk(undefined), mk(undefined, { tier: "narrow" }))).toBe(false);
    expect(sameInputs(mk(undefined), mk(undefined, { block: { ...table.block } }))).toBe(false);
  });
  test("every element except the block and the columns is a primitive; length is fixed", () => {
    const list = mk(ref());
    expect(list.length).toBe(mk(undefined).length);
    const nonPrimitive = list.filter((v) => typeof v === "object" && v !== null);
    expect(nonPrimitive.length).toBeLessThanOrEqual(2);
  });
});

describe("settle status mirror (data-distill-status)", () => {
  const inputsA = ["a", 1];
  test("pending until it settles, then the reported status", () => {
    expect(entryStatus(undefined, inputsA)).toBe("pending");
    expect(entryStatus(recordStatus(inputsA, "success"), inputsA)).toBe("success");
    expect(entryStatus(recordStatus(inputsA, "empty"), inputsA)).toBe("empty");
    expect(entryStatus(recordStatus(inputsA, "error"), inputsA)).toBe("error");
  });
  test("changed inputs reset it to pending", () => {
    expect(entryStatus(recordStatus(inputsA, "success"), ["a", 2])).toBe("pending");
  });
  test("sameInputs compares element by element with Object.is", () => {
    expect(sameInputs([1, "a", NaN], [1, "a", NaN])).toBe(true);
    expect(sameInputs([1], [1, 2])).toBe(false);
    expect(sameInputs([{}], [{}])).toBe(false);
  });
});

describe("block error boundary pure state", () => {
  test("an error switches to the failed state and keeps the error", () => {
    const err = new Error("boom");
    expect(deriveFromError(err)).toEqual({ failed: true, error: err, resetKey: undefined });
  });
  test("a new reset key (new document) clears a failure; the same key keeps it", () => {
    const failed = { ...deriveFromError(new Error("x")), resetKey: 1 };
    expect(deriveFromProps(failed, 1)).toBe(failed);
    expect(deriveFromProps(failed, 2)).toEqual({ ...INITIAL_BOUNDARY, resetKey: 2 });
  });
  test("the render event is claimed once per failure (StrictMode / re-render safe)", () => {
    const g = createBoundaryGuard();
    expect(g.claim(1)).toBe(true);
    expect(g.claim(1)).toBe(false);
    expect(g.claim(2)).toBe(true);
  });
});

describe("custom blocks get only the public props", () => {
  test("buildBlockProps keys", () => {
    const doc = load("clean/monthly-report");
    const node = find(doc.root, "orders-table");
    const props = buildBlockProps(node, { data: undefined, mode: "dashboard", target: "screen", tier: "wide", format: {} as never, reportSettled: () => {} });
    expect(Object.keys(props).sort()).toEqual(["block", "data", "format", "mode", "reportSettled", "target", "tier"]);
    expect(Object.keys(props.block).sort()).toEqual(["dataset", "description", "id", "props", "title", "type"]);
    expect(props.block.id).toBe("orders-table");
  });
});

describe("root element", () => {
  test("container-type inline-size on screen only (print root has none)", () => {
    expect(rootStyle("screen")).toEqual({ containerType: "inline-size" });
    expect(rootStyle("print")).toBeUndefined();
  });
});
