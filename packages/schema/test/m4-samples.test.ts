import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument } from "../src/index.ts";
import { isPending, withoutPending } from "../../../samples/pending.ts";

// The M4 samples (m4.md §6, task C1) are the inputs of the later M4 specs. They are written ahead of the
// renderer, so only the schema package can check them now: strict parse, no diagnostics, and a coverage
// list that fails when a §3 feature has no sample.
const ROOT = join(import.meta.dir, "../../../samples");
const SLIDES = ["m4-slides", "m4-slides-templates"];
const PAGE_PREVIEW = [
  "m4-page-cover",
  "m4-page-filters",
  "m4-page-long-table",
  "m4-page-half-width",
  "m4-page-nested",
];
const M4 = [...SLIDES, "m4-toc", "m4-charts", "m4-sparklines", ...PAGE_PREVIEW];

const all = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8")) as {
  clean: Record<string, { pending?: boolean }>;
};

type Node = {
  id: string;
  type: string;
  props?: Record<string, unknown>;
  children?: Node[];
  layout?: { slides?: { template?: string } };
  dataset?: string;
};
type Doc = {
  minRenderer?: string;
  meta: { subtitle?: string };
  report?: { cover?: boolean; toc?: boolean; tocDepth?: number };
  filters?: unknown[];
  datasets?: Record<string, { type: string; rows?: unknown[] }>;
  root: Node;
};

const text = (name: string) => readFileSync(join(ROOT, "clean", `${name}.json`), "utf8");
const doc = (name: string) => JSON.parse(text(name)) as Doc;
const blocksOf = (d: Doc): Node[] => {
  const out: Node[] = [];
  const walk = (n: Node) => {
    out.push(n);
    for (const c of n.children ?? []) walk(c);
  };
  walk(d.root);
  return out;
};
const isAscii = (s: string) => [...s].every((ch) => ch.charCodeAt(0) < 128);
const rowsOf = (d: Doc, id: string) => {
  const b = blocksOf(d).find((n) => n.id === id);
  return d.datasets?.[b?.dataset ?? ""]?.rows?.length ?? 0;
};

describe("M4 samples", () => {
  // The flags were cleared when the packages went to 0.4.0, so the manifest loops now cover these samples.
  test("every M4 sample is listed in the manifest and no longer pending", () => {
    for (const name of M4) {
      expect(Object.keys(all.clean)).toContain(name);
      expect(all.clean[name]?.pending).toBeUndefined();
      expect(isPending(all, `clean/${name}`)).toBe(false);
      expect(Object.keys(withoutPending(all).clean)).toContain(name);
    }
  });

  for (const name of M4) {
    test(`clean/${name}: minRenderer 0.4.0, strict and tolerant parse with no diagnostics`, () => {
      expect(doc(name).minRenderer).toBe("0.4.0");
      for (const strict of [false, true])
        expect(safeParseDocument(JSON.parse(text(name)), { strict }).diagnostics).toEqual([]);
    });

    test(`clean/${name}: block ids are unique, ASCII only, nothing reaches the network`, () => {
      const ids = blocksOf(doc(name)).map((n) => n.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(isAscii(text(name))).toBe(true);
      expect(text(name)).not.toMatch(/https?:\/\//);
    });
  }

  test("slides: 3 top-level sections, a long table, a long markdown and a page_break", () => {
    const d = doc("m4-slides");
    const sections = (d.root.children ?? []).filter((n) => n.type === "section");
    expect(sections).toHaveLength(3);
    expect(sections.every((s) => typeof s.props?.notes === "string")).toBe(true);
    expect(rowsOf(d, "sl-orders")).toBeGreaterThanOrEqual(50);
    const long = blocksOf(d).find((n) => n.id === "sl-long");
    expect(String(long?.props?.content).length).toBeGreaterThan(2000);
    expect(blocksOf(d).some((n) => n.type === "page_break")).toBe(true);
  });

  test("slides: the four templates each have a top-level section", () => {
    const templates = (doc("m4-slides-templates").root.children ?? []).map(
      (n) => n.layout?.slides?.template,
    );
    expect(templates).toEqual(["cover", "hero", "two-column", "kpi-chart"]);
  });

  test("toc: the report asks for a table of contents three levels deep", () => {
    const d = doc("m4-toc");
    expect(d.report).toMatchObject({ toc: true, tocDepth: 3 });
    const sections = blocksOf(d).filter((n) => n.type === "section");
    expect(sections.some((s) => s.props?.numbered === false)).toBe(true);
    expect(
      sections.some((s) => s.props?.collapsible === true && s.props.defaultOpen === false),
    ).toBe(true);
    expect(sections.some((s) => (s.children ?? []).length === 0)).toBe(true);
    expect(sections.some((s) => (s.children ?? []).some((c) => c.type === "section"))).toBe(true);
  });

  test("charts: scatter, heatmap, funnel and waterfall, each with its column props", () => {
    const charts = blocksOf(doc("m4-charts")).filter((n) => n.type === "chart");
    const byType = Object.fromEntries(charts.map((c) => [String(c.props?.chartType), c.props]));
    expect(Object.keys(byType).sort()).toEqual(["funnel", "heatmap", "scatter", "waterfall"]);
    expect(byType.scatter).toMatchObject({ size: "margin", pointLabel: "product" });
    expect(byType.heatmap).toMatchObject({ y: "day" });
    expect(byType.funnel).toMatchObject({ conversion: "rate" });
    expect(byType.waterfall).toMatchObject({ cumulative: "running", totalFlag: "total" });
  });

  test("sparklines: 200 rows, a line and a bar sparkline", () => {
    const d = doc("m4-sparklines");
    expect(rowsOf(d, "sp-table")).toBe(200);
    const table = blocksOf(d).find((n) => n.id === "sp-table");
    const sparklines = table?.props?.sparklines as { kind?: string }[];
    expect(sparklines.map((s) => s.kind).sort()).toEqual(["bar", "line"]);
  });

  test("pagePreview: the set holds a cover, a filter list, a long table, a half-width pair and nested sections", () => {
    expect(PAGE_PREVIEW.length).toBeGreaterThanOrEqual(5);
    expect(doc("m4-page-cover").report?.cover).toBe(true);
    expect(doc("m4-page-cover").meta.subtitle).toBeDefined();
    expect(doc("m4-page-filters").filters?.length).toBeGreaterThan(0);
    expect(rowsOf(doc("m4-page-long-table"), "pl-table")).toBeGreaterThanOrEqual(100);
    const half = blocksOf(doc("m4-page-half-width")).filter((n) => n.layout !== undefined);
    expect(
      half.filter((n) => (n.layout as { colSpan?: number }).colSpan === 6).length,
    ).toBeGreaterThanOrEqual(2);
    const nested = blocksOf(doc("m4-page-nested")).filter((n) => n.type === "section");
    expect(nested.some((s) => (s.children ?? []).some((c) => c.type === "section"))).toBe(true);
  });
});
