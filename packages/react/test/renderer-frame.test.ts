import { describe, expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument, type OkBlockNode, type ParsedDocument } from "@8sk-tty/distill-schema";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as filtered from "../src/data/filtered.ts";
import { buildBlockProps } from "../src/renderer/block-props.ts";
import {
  createRenderEventGuard,
  deriveFromError,
  deriveFromProps,
  INITIAL_BOUNDARY,
  retried,
} from "../src/renderer/boundary-state.ts";
import { dataPurpose } from "../src/renderer/data-purpose.ts";
import { createReporter } from "../src/renderer/diagnostics.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import * as requests from "../src/renderer/request.ts";
import {
  buildDataRequest,
  detectMissingResolver,
  missingResolverDiagnostic,
  settleInputs,
} from "../src/renderer/request.ts";
import { rootStyle, rootWidth } from "../src/renderer/root.ts";
import {
  createStatusMirror,
  entryStatus,
  recordStatus,
  sameInputs,
} from "../src/renderer/settle-status.ts";
import { DEFAULT_PRINT_MAX_ROWS } from "../src/internal/constants.ts";
import type { DatasetState, RendererDiagnostic, ResolvedFilter, Target } from "../src/types.ts";
import { VERSION } from "../src/version.ts";

const SAMPLES = join(import.meta.dirname, "../../../samples");
function load(name: string): ParsedDocument {
  const r = safeParseDocument(JSON.parse(readFileSync(join(SAMPLES, `${name}.json`), "utf8")), {
    rendererVersion: VERSION,
  });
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
  const rows: {
    name: string;
    targetProp: Target;
    browserPrint: boolean;
    printCopy: boolean;
    expected: "screen" | "print" | "snapshot";
  }[] = [
    {
      name: "screen",
      targetProp: "screen",
      browserPrint: false,
      printCopy: false,
      expected: "screen",
    },
    {
      name: "print button (offscreen copy)",
      targetProp: "screen",
      browserPrint: false,
      printCopy: true,
      expected: "print",
    },
    {
      name: 'target="print" mount',
      targetProp: "print",
      browserPrint: false,
      printCopy: false,
      expected: "print",
    },
    {
      name: "Ctrl+P (beforeprint) on a screen tree",
      targetProp: "screen",
      browserPrint: true,
      printCopy: false,
      expected: "snapshot",
    },
    {
      name: 'target="print" + beforeprint: print wins',
      targetProp: "print",
      browserPrint: true,
      printCopy: false,
      expected: "print",
    },
    {
      name: "print copy while beforeprint fires: print",
      targetProp: "screen",
      browserPrint: true,
      printCopy: true,
      expected: "print",
    },
    {
      name: 'target="print" copy',
      targetProp: "print",
      browserPrint: false,
      printCopy: true,
      expected: "print",
    },
  ];
  for (const r of rows) test(r.name, () => expect(dataPurpose(r)).toBe(r.expected));
});

describe("buildDataRequest (R4, R5)", () => {
  const doc = load("clean/monthly-report");
  const base = { document: doc, setSort: () => {} };
  test("no dataset → no request", () => {
    expect(
      buildDataRequest({
        ...base,
        node: find(doc.root, "root"),
        purpose: "screen",
        state: { switch: {}, sort: {} },
      }),
    ).toBeUndefined();
  });
  test("a table gets print.maxRows ?? the default; others get Infinity (R5)", () => {
    const table = find(doc.root, "orders-table");
    const req = buildDataRequest({
      ...base,
      node: table,
      purpose: "print",
      state: { switch: {}, sort: {} },
    })!;
    expect(req.maxRows).toBe(table.block.print?.maxRows ?? DEFAULT_PRINT_MAX_ROWS);
    const withMax = { ...table, block: { ...table.block, print: { maxRows: 7 } } } as OkBlockNode;
    expect(
      buildDataRequest({
        ...base,
        node: withMax,
        purpose: "print",
        state: { switch: {}, sort: {} },
      })!.maxRows,
    ).toBe(7);
    const zero = { ...table, block: { ...table.block, print: { maxRows: 0 } } } as OkBlockNode;
    expect(
      buildDataRequest({ ...base, node: zero, purpose: "print", state: { switch: {}, sort: {} } })!
        .maxRows,
    ).toBe(0);
    const chart = [...collect(doc.root)].find((n) => n.block.type === "chart")!;
    expect(
      buildDataRequest({ ...base, node: chart, purpose: "print", state: { switch: {}, sort: {} } })!
        .maxRows,
    ).toBe(Number.POSITIVE_INFINITY);
  });
  test("the sort goes through resolveEffectiveSort: state first, then defaultSort, sanitized", () => {
    const table = find(doc.root, "orders-table");
    const cols = (
      doc.datasets[table.block.dataset!] as {
        status: "ok";
        dataset: { columns: { key: string }[] };
      }
    ).dataset.columns;
    const key = cols[0]!.key;
    const req = buildDataRequest({
      ...base,
      node: table,
      purpose: "screen",
      state: { switch: {}, sort: { "orders-table": [{ field: key, dir: "desc" }] } },
    })!;
    expect(req.sort).toEqual([{ field: key, dir: "desc" }]);
    const bad = buildDataRequest({
      ...base,
      node: table,
      purpose: "screen",
      state: { switch: {}, sort: { "orders-table": [{ field: "no_such_column", dir: "asc" }] } },
    })!;
    expect(bad.sort.every((s) => cols.some((c) => c.key === s.field))).toBe(true);
    const chart = [...collect(doc.root)].find((n) => n.block.type === "chart")!;
    expect(
      buildDataRequest({
        ...base,
        node: chart,
        purpose: "screen",
        state: { switch: {}, sort: { [chart.block.id]: [{ field: "x", dir: "asc" }] } },
      })!.sort,
    ).toEqual([]);
  });
  test("setSort of the request writes for this block id", () => {
    const calls: unknown[] = [];
    const table = find(doc.root, "orders-table");
    const req = buildDataRequest({
      document: doc,
      node: table,
      purpose: "screen",
      state: { switch: {}, sort: {} },
      setSort: (id, s) => calls.push([id, s]),
    })!;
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
  const none = new Set<string>();
  test("a ref dataset without a resolver is detected; with one it is not", () => {
    const found = detectMissingResolver(doc, table.block, none, none, none);
    expect(found?.sourceKey).toBe("orders");
    expect(found?.datasetKey).toBe(table.block.dataset!);
    expect(
      detectMissingResolver(doc, table.block, new Set(["orders"]), none, none),
    ).toBeUndefined();
  });
  test("inline datasets and blocks without a dataset never need one", () => {
    const inline = load("clean/kpi-dashboard");
    for (const n of collect(inline.root))
      expect(detectMissingResolver(inline, n.block, none, none, none)).toBeUndefined();
  });
  test("a paging: cursor dataset is judged by cursorResolvers, a page dataset by resolvers", () => {
    // The store reads `cursorResolvers[sourceKey]` for a cursor dataset and never falls back to
    // `resolvers`, so a key in the wrong set is a missing resolver.
    const raw = JSON.parse(readFileSync(join(SAMPLES, "clean/ref-table.json"), "utf8"));
    const copy = structuredClone(raw);
    for (const entry of Object.values(copy.datasets) as { type: string; paging?: string }[])
      if (entry.type === "ref") entry.paging = "cursor";
    const r = safeParseDocument(copy, { rendererVersion: VERSION });
    if (!r.success) throw new Error("fixture");
    const cursorDoc = r.document;
    const cursorTable = [...collect(cursorDoc.root)].find((n) => n.block.type === "table")!.block;
    const orders = new Set(["orders"]);
    expect(detectMissingResolver(cursorDoc, cursorTable, none, none, none)?.sourceKey).toBe(
      "orders",
    );
    expect(detectMissingResolver(cursorDoc, cursorTable, orders, none, orders)?.sourceKey).toBe(
      "orders",
    );
    expect(detectMissingResolver(cursorDoc, cursorTable, none, orders, none)).toBeUndefined();
    // the page dataset is the other way round
    expect(detectMissingResolver(doc, table.block, none, orders, orders)?.sourceKey).toBe("orders");
    expect(detectMissingResolver(doc, table.block, orders, none, none)).toBeUndefined();
  });
  test("a cursor dataset is served by cursorResolvers only; a page resolver of its key is missing", () => {
    const document = {
      version: "1",
      meta: { title: "t" },
      datasets: {
        d: {
          type: "ref",
          sourceKey: "orders",
          paging: "cursor",
          columns: [{ key: "a", type: "string" }],
        },
      },
      root: { id: "root", type: "grid", children: [{ id: "t", type: "table", dataset: "d" }] },
    };
    const cursorResolvers = { orders: async () => ({ rows: [], nextCursor: null }) };
    const resolvers = { orders: async () => ({ rows: [], total: 0 }) };
    // a page resolver for the key does not serve a cursor dataset ...
    const wrong = renderToStaticMarkup(createElement(DistillRenderer, { document, resolvers }));
    expect(wrong).toContain("No resolver is registered for this data");
    // ... and the cursor resolver does (this needs the cursor key set at the call site in block-frame)
    const served = renderToStaticMarkup(
      createElement(DistillRenderer, { document, cursorResolvers }),
    );
    expect(served).not.toContain("No resolver is registered for this data");
  });
  test("the diagnostic is a resolver_missing warning at the dataset path with the block id", () => {
    const d = missingResolverDiagnostic(table.block, "ds", "orders");
    // the data layer's path: same code + path, so report() collapses both reports into one
    expect(d).toMatchObject({
      code: "resolver_missing",
      severity: "error",
      path: ["datasets", "ds", "sourceKey"],
      blockId: table.block.id,
    });
  });
  test("the renderer's report and the data layer's report dedupe to one event", () => {
    const out: RendererDiagnostic[] = [];
    const reporter = createReporter((x) => out.push(x));
    reporter.report(missingResolverDiagnostic(table.block, "ds", "orders")); // the frame
    reporter.report({
      code: "resolver_missing",
      severity: "warning",
      category: "semantic",
      path: ["datasets", "ds", "sourceKey"],
      message: "data layer",
    });
    expect(out).toHaveLength(1);
  });
});

describe("filters in the frame builders (v0.2)", () => {
  const doc = load("clean/monthly-report");
  const table = find(doc.root, "orders-table");
  const base = {
    block: table.block,
    datasetKey: "ds",
    sort: [],
    filters: undefined,
    data: undefined,
    width: { kind: "grid", span: 12 },
    mode: "dashboard",
    target: "screen",
    tier: "wide",
  } as const;

  test("a caller cannot leave the filters out", () => {
    const { filters: _filters, ...rest } = base;
    // @ts-expect-error `filters` is required, so a caller that forgets it fails the type check
    expect(settleInputs(rest)).toHaveLength(settleInputs(base).length);
  });

  test("the frame gives the filters of its data request to settleInputs", () => {
    const filters: ResolvedFilter[] = [
      { id: "q", type: "search", conditions: [{ field: "a", op: "contains", value: "x" }] },
    ];
    const resolve = spyOn(filtered, "blockFilters").mockReturnValue(filters);
    const settle = spyOn(requests, "settleInputs");
    try {
      const document = {
        version: "1",
        meta: { title: "t" },
        datasets: {
          d: { type: "inline", columns: [{ key: "a", type: "string" }], rows: [{ a: "x" }] },
        },
        root: { id: "root", type: "grid", children: [{ id: "t", type: "table", dataset: "d" }] },
      };
      renderToStaticMarkup(createElement(DistillRenderer, { document }));
      const call = settle.mock.calls.find(([input]) => input.datasetKey === "d");
      expect(call?.[0].filters).toEqual(filters);
    } finally {
      resolve.mockRestore();
      settle.mockRestore();
    }
  });

  test("a data request carries filters (none until the data task resolves them)", () => {
    const request = buildDataRequest({
      node: table,
      document: doc,
      purpose: "screen",
      state: { switch: {}, sort: {}, filters: { q: "x" } },
      setSort: () => {},
    });
    expect(request?.filters).toEqual([]);
  });

  test("settleInputs changes with the filters and keeps a fixed length", () => {
    const none = settleInputs({ ...base, sort: [] });
    const empty = settleInputs({ ...base, sort: [], filters: [] });
    const some = settleInputs({
      ...base,
      sort: [],
      filters: [
        { id: "q", type: "search", conditions: [{ field: "a", op: "contains", value: "x" }] },
      ],
    });
    expect(sameInputs(none, empty)).toBe(true);
    expect(sameInputs(none, some)).toBe(false);
    expect(some).toHaveLength(none.length);
  });
});

describe("settleInputs (seam decision 2)", () => {
  const doc = load("clean/monthly-report");
  const table = find(doc.root, "orders-table");
  const columns: never[] = [];
  const mk = (
    data: DatasetState | undefined,
    over: Partial<Parameters<typeof settleInputs>[0]> = {},
  ) =>
    settleInputs({
      block: table.block,
      datasetKey: "ds",
      sort: [],
      filters: undefined,
      data,
      width: { kind: "grid", span: 12 },
      mode: "dashboard",
      target: "screen",
      tier: "wide",
      ...over,
    });
  const ref = (over: Record<string, unknown> = {}) =>
    ({
      kind: "ref",
      status: "loading",
      columns,
      total: undefined,
      sort: [],
      setSort: () => {},
      getRow: () => ({ state: "pending" }),
      ensureRange() {},
      retry() {},
      ...over,
    }) as unknown as DatasetState;

  test("a fresh width object with the same values is the same input", () => {
    expect(
      sameInputs(
        mk(undefined, { width: { kind: "grid", span: 6 } }),
        mk(undefined, { width: { kind: "grid", span: 6 } }),
      ),
    ).toBe(true);
    expect(
      sameInputs(
        mk(undefined, { width: { kind: "flow", width: "half" } }),
        mk(undefined, { width: { kind: "flow", width: "full" } }),
      ),
    ).toBe(false);
    expect(
      sameInputs(
        mk(undefined, { width: { kind: "grid", span: 6 } }),
        mk(undefined, { width: { kind: "grid", span: 12 } }),
      ),
    ).toBe(false);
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
    const p = (status: string) =>
      ({
        kind: "print",
        status,
        columns,
        rows: [],
        total: 5,
        omitted: 0,
        complete: true,
      }) as unknown as DatasetState;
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

describe("status mirror writes the attribute through the element (no React state)", () => {
  const fakeEl = () => {
    const attrs = new Map<string, string>([["data-s", "pending"]]);
    let writes = 0;
    return {
      el: {
        getAttribute: (n: string) => attrs.get(n) ?? null,
        setAttribute: (n: string, v: string) => {
          writes++;
          attrs.set(n, v);
        },
      },
      attr: () => attrs.get("data-s"),
      writes: () => writes,
    };
  };
  test("pending → success / empty / error, written on the element", () => {
    for (const status of ["success", "empty", "error"] as const) {
      const f = fakeEl();
      const m = createStatusMirror("data-s");
      m.attach(f.el);
      expect(f.attr()).toBe("pending");
      m.report(status, ["a"]);
      expect(f.attr()).toBe(status);
    }
  });
  test("the frame's automatic success never overwrites an explicit report for the same inputs", () => {
    const f = fakeEl();
    const m = createStatusMirror("data-s");
    m.attach(f.el);
    m.track(["a"]);
    m.report("error", ["a"]); // the block, in its mount effect
    m.settleAuto(["a"]); // the frame, after the block's effects
    expect(f.attr()).toBe("error");
    m.sync(["a"]);
    expect(f.attr()).toBe("error");
  });
  test("the automatic success settles a block that reported nothing, and only once per inputs", () => {
    const f = fakeEl();
    const m = createStatusMirror("data-s");
    m.attach(f.el);
    m.track(["a"]);
    m.settleAuto(["a"]);
    expect(f.attr()).toBe("success");
    m.report("empty", ["a"]); // an explicit report may still replace the automatic one
    expect(f.attr()).toBe("empty");
    m.settleAuto(["a"]);
    expect(f.attr()).toBe("empty");
  });
  test("the LAST explicit report wins (a ref table that recovers on retry leaves 'error')", () => {
    const f = fakeEl();
    const m = createStatusMirror("data-s");
    m.attach(f.el);
    m.track(["a"]);
    m.report("error", ["a"]);
    expect(f.attr()).toBe("error");
    m.report("success", ["a"]); // the retry succeeded
    expect(f.attr()).toBe("success");
    m.report("empty", ["a"]);
    expect(f.attr()).toBe("empty");
  });
  test("a stale automatic success is dropped like a stale report", () => {
    const f = fakeEl();
    const m = createStatusMirror("data-s");
    m.attach(f.el);
    m.track(["a", 2]);
    m.settleAuto(["a", 1]);
    expect(f.attr()).toBe("pending");
  });
  test("a late report from an old render is not recorded under newer inputs", () => {
    const f = fakeEl();
    const m = createStatusMirror("data-s");
    m.attach(f.el);
    m.track(["a", 1]);
    m.track(["a", 2]); // newer render
    m.report("success", ["a", 1]); // a stale wrapper reports
    m.sync(["a", 2]);
    expect(f.attr()).toBe("pending");
    m.report("empty", ["a", 2]);
    expect(f.attr()).toBe("empty");
    m.report("success", ["a", 1]); // still stale: must not clobber the current status
    expect(f.attr()).toBe("empty");
  });
  test("changed inputs reset it to pending on sync; the same inputs keep it", () => {
    const f = fakeEl();
    const m = createStatusMirror("data-s");
    m.attach(f.el);
    m.report("success", ["a", 1]);
    m.sync(["a", 1]);
    expect(f.attr()).toBe("success");
    m.sync(["a", 2]);
    expect(f.attr()).toBe("pending");
    m.report("success", ["a", 2]); // the block settled for the new inputs
    m.sync(["a", 2]);
    expect(f.attr()).toBe("success");
  });
  test("a repeated report with the same status and inputs writes nothing", () => {
    const f = fakeEl();
    const m = createStatusMirror("data-s");
    m.attach(f.el);
    m.report("success", ["a"]);
    const w = f.writes();
    m.report("success", ["a"]);
    m.sync(["a"]);
    expect(f.writes()).toBe(w);
  });
  test("before the element exists (or after it unmounted) nothing throws, and attach does not rewrite", () => {
    const m = createStatusMirror("data-s");
    m.report("success", ["a"]);
    const f = fakeEl();
    m.attach(f.el);
    m.attach(null);
    m.sync(["a"]);
    expect(f.attr()).toBe("pending"); // JSX renders "pending"; the effect after commit syncs
  });
  test("a report that arrives before attach is applied by the next sync", () => {
    const m = createStatusMirror("data-s");
    const f = fakeEl();
    m.report("empty", ["a"]);
    m.attach(f.el);
    m.sync(["a"]);
    expect(f.attr()).toBe("empty");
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
  test("a retry clears the failure and keeps the key; without a failure it changes nothing", () => {
    const failed = { ...deriveFromError(new Error("x")), resetKey: 1 };
    expect(retried(failed)).toEqual({ ...INITIAL_BOUNDARY, resetKey: 1 });
    const fine = { ...INITIAL_BOUNDARY, resetKey: 1 };
    expect(retried(fine)).toBe(fine);
  });
  test("the render event is claimed once per (document version, node path), at renderer level", () => {
    const g = createRenderEventGuard();
    expect(g.claim(1, "root.children[0]")).toBe(true);
    // StrictMode / a re-render / a remount of the boundary / the print copy: same version + path
    expect(g.claim(1, "root.children[0]")).toBe(false);
    expect(g.claim(1, "root.children[1]")).toBe(true); // another block
    expect(g.claim(2, "root.children[0]")).toBe(true); // a new document starts again
    expect(g.claim(2, "root.children[0]")).toBe(false);
  });
  test("one guard shared by the screen tree and the print copy collapses their events", () => {
    const shared = createRenderEventGuard();
    const emitted: string[] = [];
    const boundary = (tree: string) => {
      if (shared.claim(7, "root.children[3]")) emitted.push(tree);
    };
    boundary("screen");
    boundary("print-copy");
    expect(emitted).toEqual(["screen"]);
  });
});

describe("custom blocks get only the public props", () => {
  test("buildBlockProps keys", () => {
    const doc = load("clean/monthly-report");
    const node = find(doc.root, "orders-table");
    const props = buildBlockProps(node, {
      data: undefined,
      mode: "dashboard",
      target: "screen",
      tier: "wide",
      format: {} as never,
      reportSettled: () => {},
    });
    expect(Object.keys(props).sort()).toEqual([
      "block",
      "data",
      "format",
      "mode",
      "reportSettled",
      "target",
      "tier",
    ]);
    expect(Object.keys(props.block).sort()).toEqual([
      "dataset",
      "description",
      "id",
      "props",
      "title",
      "type",
    ]);
    expect(props.block.id).toBe("orders-table");
  });
});

describe("root element", () => {
  test("container-type inline-size on screen only (print root has none)", () => {
    expect(rootStyle("screen")).toEqual({ containerType: "inline-size" });
    expect(rootStyle("print")).toBeUndefined();
  });
  test("the root node always gets the full-width span, never its own colSpan", () => {
    // resolveSpan(undefined, ...): a grid root with layout.colSpan 4 is still the whole row
    expect(rootWidth("dashboard", "wide")).toEqual({ kind: "grid", span: 12 });
    expect(rootWidth("dashboard", "narrow")).toEqual({ kind: "grid", span: 12 });
    expect(rootWidth("report", "wide")).toEqual({ kind: "flow", width: "full" });
    expect(rootWidth("report", "print")).toEqual({ kind: "flow", width: "full" });
  });
  test("the width is a stable value: equal calls give equal objects", () => {
    expect(rootWidth("dashboard", "wide")).toEqual(rootWidth("dashboard", "wide"));
  });
});
