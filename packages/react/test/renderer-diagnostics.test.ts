import { describe, expect, test } from "bun:test";
import { withoutScatter } from "./helpers/undrawn-scatter.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument, type ParsedDocument } from "@8sk-tty/distill-schema";
import {
  analyzeCapabilities,
  createReporter,
  diagnosticKey,
  nodeFallback,
  nodePathToDiagnosticPath,
  planStaticEmit,
  reporterForVersion,
  timeoutDiagnostics,
} from "../src/renderer/diagnostics.ts";
import { RECHARTS_CHART_TYPES } from "../src/blocks/chart/registry.ts";
import { EMPTY_STATE, sanitizeStateExtras } from "../src/renderer/state.ts";
import type { DistillState, Mode, RendererDiagnostic } from "../src/types.ts";
import { VERSION } from "../src/version.ts";
import { withoutPending } from "../../../samples/pending.ts";

const SAMPLES = join(import.meta.dirname, "../../../samples");
const all = JSON.parse(readFileSync(join(SAMPLES, "manifest.json"), "utf8")) as {
  clean: Record<string, { resolvers?: string[] }>;
  compat: Record<
    string,
    { parser: string[]; rendererVersion?: string; parserWithVersion?: string[] }
  >;
  reserved: Record<string, { renderer: string[]; parser?: string[] }>;
  props: Record<
    string,
    { sample: string; mode: string; renderer: string[]; state?: Record<string, unknown> }
  >;
};
const manifest = withoutPending(all);

function load(name: string, rendererVersion = VERSION) {
  const input = JSON.parse(readFileSync(join(SAMPLES, `${name}.json`), "utf8"));
  const r = safeParseDocument(input, { rendererVersion });
  if (!r.success) throw new Error(`${name} did not parse`);
  return r;
}
/**
 * A document whose only chart has a reserved type. pie / donut are drawn since M3, so the
 * `clean/pie-chart` document is read with its chartType changed to scatter (the block id stays "pie"). Read it under
 * `withoutScatter`: the built-in adapter draws scatter.
 */
function loadReservedChart() {
  const input = JSON.parse(readFileSync(join(SAMPLES, "clean/pie-chart.json"), "utf8"));
  input.root.children[0].props.chartType = "scatter";
  // a scatter chart reads number columns (since M4 the parser checks it)
  input.root.children[0].props.x = "sales";
  input.root.children[0].props.series = [{ field: "new" }];
  const r = safeParseDocument(input, { rendererVersion: VERSION });
  if (!r.success) throw new Error("the reserved chart document did not parse");
  return r;
}
/**
 * `reserved/url-dataset` keeps the old shape, without `columns`, so the parser rejects it. This is
 * the same document with columns: a url dataset that this Renderer reads and does not draw yet.
 */
function loadUrlDataset() {
  const input = JSON.parse(readFileSync(join(SAMPLES, "reserved/url-dataset.json"), "utf8"));
  input.datasets.remote.columns = [{ key: "name", type: "string" }];
  const r = safeParseDocument(input, { rendererVersion: VERSION });
  if (!r.success) throw new Error("the url dataset document did not parse");
  return r;
}
const codes = (ds: { code: string }[]) => [...new Set(ds.map((d) => d.code))].sort();
type OkRoot = Extract<ParsedDocument["root"], { status: "ok" }>;

/** The capability fallback of the node at `path` (the frame reads this: there is no second source). */
function fallbackAt(doc: ParsedDocument, path: string, custom: string[] = []) {
  const find = (n: ParsedDocument["root"]): ParsedDocument["root"] | undefined => {
    if (n.path === path) return n;
    if (n.status !== "ok") return undefined;
    for (const c of n.children) {
      const hit = find(c);
      if (hit) return hit;
    }
    return undefined;
  };
  const node = find(doc.root);
  return node ? nodeFallback(doc, node, new Set(custom)) : undefined;
}

describe("capability diagnostics (every manifest entry)", () => {
  for (const [name, expected] of Object.entries(manifest.reserved)) {
    test(`reserved/${name}`, () => {
      const r = load(`reserved/${name}`);
      expect(codes(r.diagnostics)).toEqual([...(expected.parser ?? [])].sort());
      const { diagnostics } = analyzeCapabilities(r.document, "dashboard", new Set());
      expect(codes(diagnostics)).toEqual([...expected.renderer].sort());
      for (const d of diagnostics) expect(d.severity).toBe("warning");
    });
  }
  for (const [name, entry] of Object.entries(manifest.props)) {
    test(`props/${name}`, () => {
      const r = load(entry.sample);
      const { diagnostics } = analyzeCapabilities(r.document, entry.mode as Mode, new Set());
      // the entry's start state goes through the same check the Renderer runs on `state`
      const stateCheck = sanitizeStateExtras(
        { ...EMPTY_STATE, ...entry.state } as DistillState,
        r.document.root,
      );
      expect(codes([...diagnostics, ...stateCheck.diagnostics])).toEqual(
        [...entry.renderer].sort(),
      );
    });
  }
  for (const [name, entry] of Object.entries(manifest.compat)) {
    test(`compat/${name}: no renderer codes, parser codes as listed`, () => {
      const r = load(`compat/${name}`, entry.rendererVersion ?? VERSION);
      expect(analyzeCapabilities(r.document, "dashboard", new Set()).diagnostics).toEqual([]);
      const expectedParser = [
        ...entry.parser,
        ...(entry.rendererVersion ? (entry.parserWithVersion ?? []) : []),
      ].sort();
      expect(codes(r.diagnostics)).toEqual(expectedParser);
    });
  }
  for (const name of Object.keys(manifest.clean)) {
    test(`clean/${name}: nothing`, () => {
      const r = load(`clean/${name}`);
      expect(r.diagnostics).toEqual([]);
      for (const mode of ["dashboard", "report"] as const)
        expect(analyzeCapabilities(r.document, mode, new Set()).diagnostics).toEqual([]);
    });
  }
});

describe("capability fallbacks (per node path)", () => {
  test("a reserved chart type (scatter) and a url dataset fall back as unsupported; siblings do not", () =>
    withoutScatter(() => {
      const pie = loadReservedChart().document;
      expect(fallbackAt(pie, "root.children[0]")).toEqual({ kind: "unsupported" });
      expect(fallbackAt(pie, "root.children[1]")).toBeUndefined();
      const url = loadUrlDataset().document;
      expect(fallbackAt(url, "root.children[0]")).toEqual({ kind: "unsupported" });
      expect(fallbackAt(url, "root.children[1]")).toBeUndefined();
    }));
  test("filters and segmented do not make a block fall back", () => {
    expect(fallbackAt(load("clean/filters").document, "root.children[0]")).toBeUndefined();
    expect(
      fallbackAt(load("reserved/segmented-switch").document, "root.children[0]"),
    ).toBeUndefined();
  });
  test("the supported chart types are every type of the schema (the chart registry)", () => {
    expect([...RECHARTS_CHART_TYPES].sort()).toEqual([
      "area",
      "bar",
      "donut",
      "funnel",
      "heatmap",
      "line",
      "pie",
      "scatter",
      "waterfall",
    ]);
  });
  test("diagnostic paths point into the input document", () =>
    withoutScatter(() => {
      const d = analyzeCapabilities(loadReservedChart().document, "dashboard", new Set())
        .diagnostics[0]!;
      expect(d.path).toEqual(["root", "children", 0, "props", "chartType"]);
      expect(d.blockId).toBe("pie");
      const s = analyzeCapabilities(
        load("reserved/segmented-switch").document,
        "dashboard",
        new Set(),
      ).diagnostics[0]!;
      expect(s.path).toEqual(["root", "children", 0, "props", "control"]);
      const u = analyzeCapabilities(loadUrlDataset().document, "dashboard", new Set())
        .diagnostics[0]!;
      expect(u.path).toEqual(["datasets", "remote"]);
    }));
  test("each filter binding to a url dataset is reported at the binding", () => {
    const parsed = load("clean/filters").document;
    const month = { dataset: "m", field: "month" };
    const remote = { dataset: "remote", field: "x" };
    const doc = {
      ...parsed,
      datasets: {
        ...parsed.datasets,
        remote: { status: "ok", dataset: { type: "url", url: "https://example.com/x.json" } },
      },
      filters: [
        { id: "a", type: "search", bindings: [month] },
        { id: "b", type: "search", bindings: [remote, month, remote] },
      ],
    } as unknown as ParsedDocument;
    const { diagnostics } = analyzeCapabilities(doc, "dashboard", new Set());
    expect(diagnostics.filter((d) => d.path[0] === "filters").map((d) => [d.code, d.path])).toEqual(
      [
        ["unsupported_dataset", ["filters", 1, "bindings", 0]],
        ["unsupported_dataset", ["filters", 1, "bindings", 2]],
      ],
    );
    expect(diagnostics.map((d) => d.code)).not.toContain("filters_ignored");
  });
  test("an unregistered custom block falls back as unsupported; a registered one does not", () => {
    const parsed = load("clean/filters");
    const fake: ParsedDocument = {
      ...parsed.document,
      root: {
        status: "ok",
        path: "root",
        block: { id: "root", type: "grid" },
        children: [
          {
            status: "ok",
            path: "root.children[0]",
            block: { id: "c", type: "custom", name: "funnel" },
            children: [],
          },
        ],
      },
    };
    expect(fallbackAt(fake, "root.children[0]")).toEqual({ kind: "unsupported" });
    expect(fallbackAt(fake, "root.children[0]", ["funnel"])).toBeUndefined();
  });
  test("an ok block whose dataset entry is missing or invalid falls back as data-error", () => {
    const parsed = load("clean/filters");
    const fake: ParsedDocument = {
      ...parsed.document,
      datasets: { bad: { status: "invalid", reason: "dataset_invalid", message: "x" } },
      root: {
        status: "ok",
        path: "root",
        block: { id: "root", type: "grid" },
        children: [
          {
            status: "ok",
            path: "root.children[0]",
            block: { id: "a", type: "table", dataset: "bad" },
            children: [],
          },
          {
            status: "ok",
            path: "root.children[1]",
            block: { id: "b", type: "table", dataset: "nope" },
            children: [],
          },
        ],
      },
    };
    expect(fallbackAt(fake, "root.children[0]")).toEqual({ kind: "data-error" });
    expect(fallbackAt(fake, "root.children[1]")).toEqual({ kind: "data-error" });
    expect(
      analyzeCapabilities(fake, "dashboard", new Set()).diagnostics.map((d) => d.code),
    ).not.toContain("unsupported_dataset");
  });
  test("hidden blocks (R3) produce no diagnostics for the effective mode", () =>
    withoutScatter(() => {
      const doc = loadReservedChart().document;
      const root = doc.root as OkRoot;
      const hidden: ParsedDocument = {
        ...doc,
        root: {
          ...root,
          children: root.children.map((c) =>
            c.status === "ok" && c.block.type === "chart"
              ? { ...c, block: { ...c.block, visibility: ["report" as const] } }
              : c,
          ),
        },
      };
      expect(analyzeCapabilities(hidden, "dashboard", new Set()).diagnostics).toEqual([]);
      expect(codes(analyzeCapabilities(hidden, "report", new Set()).diagnostics)).toEqual([
        "unsupported_chart_type",
      ]);
    }));
  test("mode slides raises no unsupported_mode", () => {
    const doc = load("clean/monthly-report").document;
    const { diagnostics } = analyzeCapabilities(doc, "slides", new Set());
    expect(diagnostics).toEqual([]);
  });
});

describe("paths and dedupe keys", () => {
  test("nodePathToDiagnosticPath", () => {
    expect(nodePathToDiagnosticPath("root")).toEqual(["root"]);
    expect(nodePathToDiagnosticPath("root.children[2]")).toEqual(["root", "children", 2]);
    expect(nodePathToDiagnosticPath("root.children[0].children[10]")).toEqual([
      "root",
      "children",
      0,
      "children",
      10,
    ]);
  });
  test("diagnosticKey is code + path", () => {
    expect(diagnosticKey({ code: "unsupported_mode", path: ["a", 1] })).toBe(
      diagnosticKey({ code: "unsupported_mode", path: ["a", 1] }),
    );
    expect(diagnosticKey({ code: "unsupported_mode", path: ["a", 1] })).not.toBe(
      diagnosticKey({ code: "unsupported_mode", path: ["a", "1"] }),
    );
    expect(diagnosticKey({ code: "resolver_missing", path: ["a"] })).not.toBe(
      diagnosticKey({ code: "cell_type_mismatch", path: ["a"] }),
    );
  });
});

describe("report() dedupe (R2)", () => {
  const d = (code: RendererDiagnostic["code"], path: (string | number)[]): RendererDiagnostic => ({
    code,
    severity: "warning",
    category: "semantic",
    path,
    message: "m",
  });
  test("forwards each (code, path) once", () => {
    const out: RendererDiagnostic[] = [];
    const r = createReporter((x) => out.push(x));
    r.report(d("resolver_missing", ["datasets", "a"]));
    r.report(d("resolver_missing", ["datasets", "a"]));
    r.report(d("resolver_missing", ["datasets", "b"]));
    r.report(d("cell_type_mismatch", ["datasets", "a"]));
    expect(out.map((x) => `${x.code}:${x.path.join("/")}`)).toEqual([
      "resolver_missing:datasets/a",
      "resolver_missing:datasets/b",
      "cell_type_mismatch:datasets/a",
    ]);
  });
  test("a diagnostic already sent in the static event is marked, so report() drops its repeat", () => {
    const out: RendererDiagnostic[] = [];
    const r = createReporter((x) => out.push(x));
    r.mark(d("unsupported_chart_type", ["root", "children", 0, "props", "chartType"]));
    r.report(d("unsupported_chart_type", ["root", "children", 0, "props", "chartType"]));
    r.report(d("unsupported_chart_type", ["root", "children", 1, "props", "chartType"]));
    expect(out.map((x) => x.path.join("/"))).toEqual(["root/children/1/props/chartType"]);
  });
  test("one reporter per document version: deduped within a version, emitted again for the next", () => {
    const out: string[] = [];
    const forward = (x: RendererDiagnostic) => out.push(`${x.code}:${x.path.join("/")}`);
    const missing = d("resolver_missing", ["datasets", "ds", "sourceKey"]);
    let holder = reporterForVersion(undefined, 1, forward);
    holder.reporter.report(missing);
    // a re-render and a StrictMode effect run in the same version: same holder, nothing new
    holder = reporterForVersion(holder, 1, forward);
    holder.reporter.report(missing);
    expect(out).toEqual(["resolver_missing:datasets/ds/sourceKey"]);
    // a new document version: a fresh reporter, so a fallback that stays mounted reports it again
    holder = reporterForVersion(holder, 2, forward);
    holder.reporter.report(missing);
    holder.reporter.report(missing);
    expect(out).toEqual([
      "resolver_missing:datasets/ds/sourceKey",
      "resolver_missing:datasets/ds/sourceKey",
    ]);
  });
  test("a new reporter (new document) starts empty", () => {
    const out: RendererDiagnostic[] = [];
    createReporter((x) => out.push(x)).report(d("resolver_missing", ["x"]));
    createReporter((x) => out.push(x)).report(d("resolver_missing", ["x"]));
    expect(out).toHaveLength(2);
  });
});

describe("planStaticEmit (R2, StrictMode safe)", () => {
  const ok = load("compat/unknown-block");
  const cap: RendererDiagnostic[] = [];
  const pie = loadReservedChart();
  const capOf = (mode: Mode) =>
    withoutScatter(() => analyzeCapabilities(pie.document, mode, new Set()).diagnostics);
  const sent = (e: ReturnType<typeof planStaticEmit>["event"]) =>
    e && "diagnostics" in e ? codes(e.diagnostics) : null;

  test("emits once; the second effect run with the returned state emits nothing", () => {
    const first = planStaticEmit(undefined, ok, cap, 1, "dashboard");
    expect(first.event).toEqual({ kind: "diagnostics", diagnostics: ok.diagnostics });
    const second = planStaticEmit(first.state, ok, cap, 1, "dashboard");
    expect(second.event).toBeUndefined();
  });
  test("parser and capability diagnostics are ONE event", () => {
    const plan = planStaticEmit(undefined, pie, capOf("dashboard"), 1, "dashboard");
    expect(plan.event?.kind).toBe("diagnostics");
    expect(sent(plan.event)).toEqual(["unsupported_chart_type"]);
  });
  test("a switch default naming an unregistered custom block reaches the event (the renderer always parses with a registry)", () => {
    const r = safeParseDocument(
      {
        version: "1",
        meta: { title: "t" },
        root: {
          id: "root",
          type: "grid",
          children: [
            {
              id: "s",
              type: "switch",
              props: { control: "tabs", defaultValue: "c" },
              children: [
                { id: "a", type: "markdown", props: { content: "a" } },
                { id: "c", type: "custom", name: "unregistered", props: {} },
              ],
            },
          ],
        },
      },
      { rendererVersion: VERSION, blocks: [] },
    );
    if (!r.success) throw new Error("did not parse");
    expect(sent(planStaticEmit(undefined, r, [], 1, "dashboard").event)).toEqual([
      "switch_default_not_found",
      "unknown_custom_block",
    ]);
  });
  test("no event when the combined list is empty", () => {
    expect(
      planStaticEmit(undefined, load("clean/kpi-dashboard"), [], 1, "dashboard").event,
    ).toBeUndefined();
  });
  test("a new document version or a new EFFECTIVE mode starts a new batch: the full list again", () => {
    const a = planStaticEmit(undefined, ok, cap, 1, "dashboard");
    expect(planStaticEmit(a.state, ok, cap, 2, "dashboard").event).toBeDefined();
    expect(planStaticEmit(a.state, ok, cap, 1, "report").event).toBeDefined();
  });
  test("each code + path is emitted at most once within a document and effective mode", () => {
    const out: string[] = [];
    let state: ReturnType<typeof planStaticEmit>["state"] | undefined;
    for (let i = 0; i < 3; i++) {
      const plan = planStaticEmit(state, pie, capOf("report"), 1, "report");
      state = plan.state;
      if (plan.event && "diagnostics" in plan.event)
        out.push(...plan.event.diagnostics.map(diagnosticKey));
    }
    expect(out.length).toBeGreaterThan(0);
    expect(out.length).toBe(new Set(out).size);
  });
  test("a changed effective mode forgets what was emitted (dashboard → report → dashboard re-emits)", () => {
    const a = planStaticEmit(undefined, pie, capOf("dashboard"), 1, "dashboard");
    const b = planStaticEmit(a.state, pie, capOf("report"), 1, "report");
    expect(sent(b.event)).toEqual(["unsupported_chart_type"]);
    expect(sent(planStaticEmit(b.state, pie, capOf("dashboard"), 1, "dashboard").event)).toEqual([
      "unsupported_chart_type",
    ]);
  });
  test("a whole-document failure is one fatal event, once per document version", () => {
    const bad = safeParseDocument("nope");
    const first = planStaticEmit(undefined, bad, [], 1, "dashboard");
    expect(first.event?.kind).toBe("fatal");
    expect(planStaticEmit(first.state, bad, [], 1, "dashboard").event).toBeUndefined();
    expect(planStaticEmit(first.state, bad, [], 2, "dashboard").event?.kind).toBe("fatal");
  });
  test("the manifest's combined sets are what one event carries (compat incl. renderer version)", () => {
    for (const [name, entry] of Object.entries(manifest.compat)) {
      const r = load(`compat/${name}`, entry.rendererVersion ?? VERSION);
      const cap2 = analyzeCapabilities(r.document, "dashboard", new Set()).diagnostics;
      const plan = planStaticEmit(undefined, r, cap2, 1, "dashboard");
      const expected = [
        ...entry.parser,
        ...(entry.rendererVersion ? (entry.parserWithVersion ?? []) : []),
      ];
      if (expected.length === 0) expect(plan.event).toBeUndefined();
      else
        expect(
          plan.event && "diagnostics" in plan.event ? codes(plan.event.diagnostics) : null,
        ).toEqual([...expected].sort());
    }
  });
});

describe("ready_timeout diagnostics", () => {
  test("one per timed-out block path, mapped back to the block id", () =>
    withoutScatter(() => {
      const doc = loadReservedChart().document;
      const out = timeoutDiagnostics(doc, ["root.children[0]", "root.children[1]", "gone"]);
      expect(out.map((d) => [d.code, d.blockId, d.path])).toEqual([
        ["ready_timeout", "pie", ["root", "children", 0]],
        ["ready_timeout", "after", ["root", "children", 1]],
        ["ready_timeout", undefined, ["gone"]],
      ]);
      for (const d of out) expect(d.severity).toBe("error");
    }));
});
