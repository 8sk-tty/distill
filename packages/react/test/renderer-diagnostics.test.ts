import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument, type ParsedDocument } from "@8sk-tty/distill-schema";
import {
  analyzeCapabilities,
  createReporter,
  diagnosticKey,
  nodePathToDiagnosticPath,
  planStaticEmit,
  SUPPORTED_CHART_TYPES,
  timeoutDiagnostics,
} from "../src/renderer/diagnostics.ts";
import type { Mode, RendererDiagnostic } from "../src/types.ts";
import { VERSION } from "../src/version.ts";

const SAMPLES = join(import.meta.dirname, "../../../samples");
const manifest = JSON.parse(readFileSync(join(SAMPLES, "manifest.json"), "utf8")) as {
  clean: Record<string, { resolvers?: string[] }>;
  compat: Record<string, { parser: string[]; rendererVersion?: string; parserWithVersion?: string[] }>;
  reserved: Record<string, { renderer: string[] }>;
  props: Record<string, { sample: string; mode: string; renderer: string[] }>;
};

function load(name: string, rendererVersion = VERSION) {
  const input = JSON.parse(readFileSync(join(SAMPLES, `${name}.json`), "utf8"));
  const r = safeParseDocument(input, { rendererVersion });
  if (!r.success) throw new Error(`${name} did not parse`);
  return r;
}
const codes = (ds: { code: string }[]) => [...new Set(ds.map((d) => d.code))].sort();
type OkRoot = Extract<ParsedDocument["root"], { status: "ok" }>;

describe("capability diagnostics (every manifest entry)", () => {
  for (const [name, expected] of Object.entries(manifest.reserved)) {
    test(`reserved/${name}`, () => {
      const r = load(`reserved/${name}`);
      expect(codes(r.diagnostics)).toEqual([]);
      const { diagnostics } = analyzeCapabilities(r.document, "dashboard", new Set());
      expect(codes(diagnostics)).toEqual([...expected.renderer].sort());
      for (const d of diagnostics) expect(d.severity).toBe("warning");
    });
  }
  for (const [name, entry] of Object.entries(manifest.props)) {
    test(`props/${name}`, () => {
      const r = load(entry.sample);
      const { diagnostics } = analyzeCapabilities(r.document, entry.mode as Mode, new Set());
      expect(codes(diagnostics)).toEqual([...entry.renderer].sort());
    });
  }
  for (const [name, entry] of Object.entries(manifest.compat)) {
    test(`compat/${name}: no renderer codes, parser codes as listed`, () => {
      const r = load(`compat/${name}`, entry.rendererVersion ?? VERSION);
      expect(analyzeCapabilities(r.document, "dashboard", new Set()).diagnostics).toEqual([]);
      const expectedParser = [...entry.parser, ...(entry.rendererVersion ? (entry.parserWithVersion ?? []) : [])].sort();
      expect(codes(r.diagnostics)).toEqual(expectedParser);
    });
  }
  for (const name of Object.keys(manifest.clean)) {
    test(`clean/${name}: nothing`, () => {
      const r = load(`clean/${name}`);
      expect(r.diagnostics).toEqual([]);
      for (const mode of ["dashboard", "report"] as const) expect(analyzeCapabilities(r.document, mode, new Set()).diagnostics).toEqual([]);
    });
  }
});

describe("capability fallbacks (per node path)", () => {
  test("a reserved chart type and a url dataset fall back as unsupported; siblings do not", () => {
    const pie = analyzeCapabilities(load("reserved/pie-chart").document, "dashboard", new Set());
    expect(pie.fallbacks.get("root.children[0]")).toEqual({ kind: "unsupported" });
    expect(pie.fallbacks.has("root.children[1]")).toBe(false);
    const url = analyzeCapabilities(load("reserved/url-dataset").document, "dashboard", new Set());
    expect(url.fallbacks.get("root.children[0]")).toEqual({ kind: "unsupported" });
    expect(url.fallbacks.has("root.children[1]")).toBe(false);
  });
  test("filters and segmented do not make a block fall back", () => {
    expect(analyzeCapabilities(load("reserved/filters").document, "dashboard", new Set()).fallbacks.size).toBe(0);
    expect(analyzeCapabilities(load("reserved/segmented-switch").document, "dashboard", new Set()).fallbacks.size).toBe(0);
  });
  test("the supported chart types are exactly bar / line / area", () => {
    expect([...SUPPORTED_CHART_TYPES].sort()).toEqual(["area", "bar", "line"]);
  });
  test("diagnostic paths point into the input document", () => {
    const d = analyzeCapabilities(load("reserved/pie-chart").document, "dashboard", new Set()).diagnostics[0]!;
    expect(d.path).toEqual(["root", "children", 0, "props", "chartType"]);
    expect(d.blockId).toBe("pie");
    const s = analyzeCapabilities(load("reserved/segmented-switch").document, "dashboard", new Set()).diagnostics[0]!;
    expect(s.path).toEqual(["root", "children", 0, "props", "control"]);
    const u = analyzeCapabilities(load("reserved/url-dataset").document, "dashboard", new Set()).diagnostics[0]!;
    expect(u.path).toEqual(["datasets", "remote"]);
  });
  test("an unregistered custom block falls back as unsupported; a registered one does not", () => {
    const parsed = load("reserved/filters");
    const fake: ParsedDocument = {
      ...parsed.document,
      root: {
        status: "ok",
        path: "root",
        block: { id: "root", type: "grid" },
        children: [{ status: "ok", path: "root.children[0]", block: { id: "c", type: "custom", name: "funnel" }, children: [] }],
      },
    };
    expect(analyzeCapabilities(fake, "dashboard", new Set()).fallbacks.get("root.children[0]")).toEqual({ kind: "unsupported" });
    expect(analyzeCapabilities(fake, "dashboard", new Set(["funnel"])).fallbacks.has("root.children[0]")).toBe(false);
  });
  test("an ok block whose dataset entry is missing or invalid falls back as data-error", () => {
    const parsed = load("reserved/filters");
    const fake: ParsedDocument = {
      ...parsed.document,
      datasets: { bad: { status: "invalid", reason: "dataset_invalid", message: "x" } },
      root: {
        status: "ok",
        path: "root",
        block: { id: "root", type: "grid" },
        children: [
          { status: "ok", path: "root.children[0]", block: { id: "a", type: "table", dataset: "bad" }, children: [] },
          { status: "ok", path: "root.children[1]", block: { id: "b", type: "table", dataset: "nope" }, children: [] },
        ],
      },
    };
    const { fallbacks, diagnostics } = analyzeCapabilities(fake, "dashboard", new Set());
    expect(fallbacks.get("root.children[0]")).toEqual({ kind: "data-error" });
    expect(fallbacks.get("root.children[1]")).toEqual({ kind: "data-error" });
    expect(diagnostics.map((d) => d.code)).not.toContain("unsupported_dataset");
  });
  test("hidden blocks (R3) produce neither fallbacks nor diagnostics for the effective mode", () => {
    const doc = load("reserved/pie-chart").document;
    const root = doc.root as OkRoot;
    const hidden: ParsedDocument = {
      ...doc,
      root: {
        ...root,
        children: root.children.map((c) =>
          c.status === "ok" && c.block.type === "chart" ? { ...c, block: { ...c.block, visibility: ["report" as const] } } : c,
        ),
      },
    };
    expect(analyzeCapabilities(hidden, "dashboard", new Set()).diagnostics).toEqual([]);
    expect(analyzeCapabilities(hidden, "dashboard", new Set()).fallbacks.size).toBe(0);
    expect(codes(analyzeCapabilities(hidden, "report", new Set()).diagnostics)).toEqual(["unsupported_chart_type"]);
  });
  test("mode slides is rendered as report and warns once", () => {
    const doc = load("clean/monthly-report").document;
    const { diagnostics } = analyzeCapabilities(doc, "slides", new Set());
    expect(diagnostics.map((d) => d.code)).toEqual(["unsupported_mode"]);
    expect(analyzeCapabilities(doc, "report", new Set()).diagnostics).toEqual([]);
  });
});

describe("paths and dedupe keys", () => {
  test("nodePathToDiagnosticPath", () => {
    expect(nodePathToDiagnosticPath("root")).toEqual(["root"]);
    expect(nodePathToDiagnosticPath("root.children[2]")).toEqual(["root", "children", 2]);
    expect(nodePathToDiagnosticPath("root.children[0].children[10]")).toEqual(["root", "children", 0, "children", 10]);
  });
  test("diagnosticKey is code + path", () => {
    expect(diagnosticKey({ code: "unsupported_mode", path: ["a", 1] })).toBe(diagnosticKey({ code: "unsupported_mode", path: ["a", 1] }));
    expect(diagnosticKey({ code: "unsupported_mode", path: ["a", 1] })).not.toBe(diagnosticKey({ code: "unsupported_mode", path: ["a", "1"] }));
    expect(diagnosticKey({ code: "resolver_missing", path: ["a"] })).not.toBe(diagnosticKey({ code: "cell_type_mismatch", path: ["a"] }));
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
  test("emits once; the second effect run with the same key emits nothing", () => {
    const first = planStaticEmit(undefined, ok, cap, 1, "dashboard");
    expect(first.event).toEqual({ kind: "diagnostics", diagnostics: ok.diagnostics });
    const second = planStaticEmit(first.key, ok, cap, 1, "dashboard");
    expect(second.event).toBeUndefined();
    expect(second.key).toBe(first.key);
  });
  test("parser and capability diagnostics are ONE event", () => {
    const r = load("reserved/pie-chart");
    const { diagnostics } = analyzeCapabilities(r.document, "dashboard", new Set());
    const plan = planStaticEmit(undefined, r, diagnostics, 1, "dashboard");
    expect(plan.event?.kind).toBe("diagnostics");
    expect(plan.event && "diagnostics" in plan.event && codes(plan.event.diagnostics)).toEqual(["unsupported_chart_type"]);
  });
  test("no event when the combined list is empty", () => {
    expect(planStaticEmit(undefined, load("clean/kpi-dashboard"), [], 1, "dashboard").event).toBeUndefined();
  });
  test("a new document version or mode emits again", () => {
    const a = planStaticEmit(undefined, ok, cap, 1, "dashboard");
    expect(planStaticEmit(a.key, ok, cap, 2, "dashboard").event).toBeDefined();
    expect(planStaticEmit(a.key, ok, cap, 1, "report").event).toBeDefined();
  });
  test("a whole-document failure is one fatal event, once", () => {
    const bad = safeParseDocument("nope");
    const first = planStaticEmit(undefined, bad, [], 1, "dashboard");
    expect(first.event?.kind).toBe("fatal");
    expect(planStaticEmit(first.key, bad, [], 1, "dashboard").event).toBeUndefined();
  });
  test("the manifest's combined sets are what one event carries (compat incl. renderer version)", () => {
    for (const [name, entry] of Object.entries(manifest.compat)) {
      const r = load(`compat/${name}`, entry.rendererVersion ?? VERSION);
      const cap2 = analyzeCapabilities(r.document, "dashboard", new Set()).diagnostics;
      const plan = planStaticEmit(undefined, r, cap2, 1, "dashboard");
      const expected = [...entry.parser, ...(entry.rendererVersion ? (entry.parserWithVersion ?? []) : [])];
      if (expected.length === 0) expect(plan.event).toBeUndefined();
      else expect(plan.event && "diagnostics" in plan.event ? codes(plan.event.diagnostics) : null).toEqual([...expected].sort());
    }
  });
});

describe("ready_timeout diagnostics", () => {
  test("one per timed-out block path, mapped back to the block id", () => {
    const doc = load("reserved/pie-chart").document;
    const out = timeoutDiagnostics(doc, ["root.children[0]", "root.children[1]", "gone"]);
    expect(out.map((d) => [d.code, d.blockId, d.path])).toEqual([
      ["ready_timeout", "pie", ["root", "children", 0]],
      ["ready_timeout", "after", ["root", "children", 1]],
      ["ready_timeout", undefined, ["gone"]],
    ]);
    for (const d of out) expect(d.severity).toBe("error");
  });
});
