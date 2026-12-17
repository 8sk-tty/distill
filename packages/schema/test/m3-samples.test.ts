import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument } from "../src/index.ts";
import { isPending, withoutPending } from "../../../samples/pending.ts";

// The M3 samples (m3.md §3, task C3) are the inputs of the later M3 specs. They are written ahead of the
// renderer, so only the schema package can check them now: strict parse, no diagnostics, and a coverage
// list that fails when a §3 feature has no sample.
const ROOT = join(import.meta.dir, "../../../samples");
const M3 = [
  "m3-parts",
  "m3-charts",
  "m3-tables",
  "m3-collapse-report",
  "m3-rtl-ar",
  "m3-insight-edit",
];

type Entry = { pending?: boolean; resolvers?: string[] };
type PropsEntry = {
  sample: string;
  mode: string;
  renderer: string[];
  state?: Record<string, unknown>;
  pending?: boolean;
};
const all = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8")) as {
  clean: Record<string, Entry>;
  props: Record<string, PropsEntry>;
};

type Node = {
  id: string;
  type: string;
  props?: Record<string, unknown>;
  children?: Node[];
  layout?: Record<string, unknown>;
  print?: Record<string, unknown>;
  transform?: unknown;
  source?: string;
  footnote?: string;
};
type Doc = {
  minRenderer?: string;
  meta: { locale?: string };
  theme?: { palette?: unknown; colorScheme?: string };
  datasets?: Record<string, { type: string; paging?: string; sourceKey?: string }>;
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

describe("M3 samples", () => {
  // The flags were cleared when the packages went to 0.3.0, so the manifest loops now cover these samples.
  test("every M3 sample is listed in the manifest and no longer pending", () => {
    for (const name of M3) {
      expect(Object.keys(all.clean)).toContain(name);
      expect(all.clean[name]?.pending).toBeUndefined();
      expect(isPending(all, `clean/${name}`)).toBe(false);
      expect(Object.keys(withoutPending(all).clean)).toContain(name);
    }
  });

  for (const name of M3) {
    test(`clean/${name}: minRenderer 0.3.0, strict and tolerant parse with no diagnostics`, () => {
      expect(doc(name).minRenderer).toBe("0.3.0");
      for (const strict of [false, true])
        expect(safeParseDocument(JSON.parse(text(name)), { strict }).diagnostics).toEqual([]);
    });

    test(`clean/${name}: images are data URIs, nothing reaches the network`, () => {
      for (const b of blocksOf(doc(name)).filter((n) => n.type === "image"))
        expect(String(b.props?.src)).toMatch(/^data:image\/(png|jpeg|webp|gif);base64,/);
      expect(text(name)).not.toMatch(/https?:\/\//);
    });

    test(`clean/${name}: block ids are unique`, () => {
      const ids = blocksOf(doc(name)).map((n) => n.id);
      expect(new Set(ids).size).toBe(ids.length);
    });
  }

  test("only m3-rtl-ar has non-ASCII text (a PDF text assertion reads the others)", () => {
    for (const name of M3.filter((n) => n !== "m3-rtl-ar")) expect(isAscii(text(name))).toBe(true);
  });

  test("m3-rtl-ar: an Arabic page and a Japanese page, each with an ASCII marker", () => {
    const body = text("m3-rtl-ar");
    expect(doc("m3-rtl-ar").meta.locale).toMatch(/^ar/);
    expect(body).toMatch(/[؀-ۿ]/);
    expect(body).toMatch(/[぀-ヿ一-鿿]/);
    for (const marker of ["PAGE-AR", "PAGE-JA"]) expect(body).toContain(marker);
    const pageJa = blocksOf(doc("m3-rtl-ar")).find((n) => n.id === "page-ja");
    expect(pageJa?.print?.breakBefore).toBe(true);
  });

  test("the samples carry the markers the print specs search for in closed sections", () => {
    const body = text("m3-collapse-report");
    for (const marker of ["CLOSED-A-MARKER", "CLOSED-B-MARKER", "SOLO-MARKER"])
      expect(body).toContain(marker);
  });

  test("together the samples cover every M3 feature of m3.md §3", () => {
    const used = new Set<string>();
    // `kpi.comparisons4` is carried by edge/kpi-comparisons-truncated: m3-parts stays event-free (a clean
    // sample), and a fourth comparison makes the renderer report `kpi_comparisons_truncated`.
    const edge = JSON.parse(
      readFileSync(join(ROOT, "edge", "kpi-comparisons-truncated.json"), "utf8"),
    ) as Doc;
    for (const d of [...M3.map(doc), edge]) {
      if (d.theme?.palette !== undefined) used.add("theme.palette");
      if (d.theme?.colorScheme !== undefined) used.add("theme.colorScheme");
      for (const ds of Object.values(d.datasets ?? {}))
        if (ds.type === "ref" && ds.paging === "cursor") used.add("dataset.cursor");
      for (const b of blocksOf(d)) {
        const p = b.props ?? {};
        if (["callout", "image", "divider"].includes(b.type)) used.add(b.type);
        if (b.source !== undefined) used.add("source");
        if (b.footnote !== undefined) used.add("footnote");
        if (b.children && b.source !== undefined) used.add("container.source");
        if (b.transform !== undefined) used.add(`transform.${b.type}`);
        if (b.layout?.rowSpan !== undefined) used.add("layout.rowSpan");
        if (b.layout?.minHeight !== undefined) used.add("layout.minHeight");
        if (b.type === "callout") {
          used.add(`callout.${String(p.tone ?? "info")}`);
          if (p.format === "markdown") used.add("callout.markdown");
          if (p.reviewStatus !== undefined) used.add(`callout.review.${String(p.reviewStatus)}`);
          if (p.original !== undefined) used.add("callout.original");
        }
        if (b.type === "image" && p.alt === "") used.add("image.decorative");
        if (b.type === "kpi_grid") {
          for (const item of (p.items ?? []) as Record<string, unknown>[]) {
            const target = item.target as { achievement?: number } | undefined;
            if (target)
              used.add(target.achievement === undefined ? "kpi.target" : "kpi.achievement");
            if (item.sparkline) used.add("kpi.sparkline");
            if (((item.comparisons ?? []) as unknown[]).length > 3) used.add("kpi.comparisons4");
          }
        }
        if (b.type === "chart") {
          used.add(`chart.${String(p.chartType)}`);
          for (const s of (p.series ?? []) as { type?: string; axis?: string }[]) {
            if (s.type !== undefined) used.add("chart.combo");
            if (s.axis === "secondary") used.add("chart.dualAxis");
          }
          for (const key of [
            "referenceLines",
            "annotations",
            "alt",
            "percentField",
            "centerValue",
            "axes",
          ])
            if (p[key] !== undefined) used.add(`chart.${key}`);
        }
        if (b.type === "table") {
          const groupBy = p.groupBy as { subtotals?: unknown[] } | undefined;
          if (groupBy) used.add("table.groupBy");
          if (groupBy?.subtotals?.length) used.add("table.subtotals");
          for (const f of (p.conditionalFormats ?? []) as { style?: string; target?: string }[])
            used.add(`table.format.${f.style ?? "tone"}.${f.target ?? "cell"}`);
          const detail = p.rowDetail as { print?: string } | undefined;
          if (detail) used.add(`table.rowDetail.${detail.print ?? "hide"}`);
        }
        if (b.type === "section") {
          if (p.collapsible) used.add("section.collapsible");
          if (p.collapsible && p.defaultOpen === false) used.add("section.closed");
          if (p.accordionGroup !== undefined) used.add("section.accordionGroup");
        }
        if (b.type === "insight") {
          if (p.format === "markdown") used.add("insight.markdown");
          if (Array.isArray(p.refs) && p.refs.length > 0) used.add("insight.refs");
          if (p.reviewStatus !== undefined) used.add(`insight.review.${String(p.reviewStatus)}`);
          if (p.original !== undefined) used.add("insight.original");
        }
      }
    }
    const required = [
      "theme.palette",
      "theme.colorScheme",
      "dataset.cursor",
      "callout",
      "image",
      "image.decorative",
      "divider",
      "source",
      "footnote",
      "container.source",
      "callout.info",
      "callout.warning",
      "callout.success",
      "callout.markdown",
      "callout.review.ai",
      "callout.review.reviewed",
      "callout.review.edited",
      "callout.original",
      "kpi.achievement",
      "kpi.target",
      "kpi.sparkline",
      "kpi.comparisons4",
      "chart.pie",
      "chart.donut",
      "chart.combo",
      "chart.dualAxis",
      "chart.referenceLines",
      "chart.annotations",
      "chart.alt",
      "chart.percentField",
      "chart.centerValue",
      "chart.axes",
      "table.groupBy",
      "table.subtotals",
      "table.format.tone.cell",
      "table.format.tone.row",
      "table.format.bar.cell",
      "table.rowDetail.expanded",
      "section.collapsible",
      "section.closed",
      "section.accordionGroup",
      "insight.markdown",
      "insight.refs",
      "insight.review.ai",
      "insight.review.reviewed",
      "insight.review.edited",
      "insight.original",
      "layout.rowSpan",
      "layout.minHeight",
      "transform.table",
      "transform.chart",
    ];
    expect(required.filter((feature) => !used.has(feature))).toEqual([]);
  });

  test("an insight ref names a block of the same document", () => {
    for (const name of M3) {
      const blocks = blocksOf(doc(name));
      const ids = new Set(blocks.map((n) => n.id));
      for (const b of blocks.filter((n) => n.type === "insight"))
        for (const ref of (b.props?.refs ?? []) as { blockId: string }[])
          expect(ids.has(ref.blockId)).toBe(true);
    }
  });

  test("the cursor dataset names the sourceKey the manifest hands to the e2e resolver", () => {
    const keys = Object.values(doc("m3-tables").datasets ?? {}).flatMap((ds) =>
      ds.type === "ref" && ds.sourceKey !== undefined ? [ds.sourceKey] : [],
    );
    expect(all.clean["m3-tables"]?.resolvers).toEqual(keys);
  });
});

describe("M3 manifest props entries", () => {
  const names = ["m3-charts-hidden-series", "m3-tables-row-detail"];

  test("one props entry per M3 sample the print specs need, no longer pending and with no renderer codes", () => {
    for (const name of names) {
      const entry = all.props[name];
      expect(entry).toBeDefined();
      expect(entry?.pending).toBeUndefined();
      expect(entry?.renderer).toEqual([]);
      expect(isPending(all, `props/${name}`)).toBe(false);
      expect(Object.keys(withoutPending(all).props)).toContain(name);
    }
  });

  test("m3-charts-hidden-series hides a series that the chart really has", () => {
    const entry = all.props["m3-charts-hidden-series"];
    expect(entry?.sample).toBe("clean/m3-charts");
    const hidden = entry?.state?.hiddenSeries as Record<string, string[]>;
    expect(Object.keys(entry?.state ?? {})).toEqual(["hiddenSeries"]);
    const blocks = blocksOf(doc("m3-charts"));
    for (const [blockId, fields] of Object.entries(hidden)) {
      const series = (
        (blocks.find((b) => b.id === blockId)?.props?.series ?? []) as {
          field: string;
        }[]
      ).map((s) => s.field);
      expect(fields.length).toBeGreaterThan(0);
      for (const f of fields) expect(series).toContain(f);
    }
  });

  // The open row of a table is the table's own state, not a DistillState key (m3.md §3.11, §4), so this
  // entry carries no `state`: the print spec expands the row with rowDetail.print "expanded".
  test("m3-tables-row-detail points at the table whose rowDetail prints expanded", () => {
    const entry = all.props["m3-tables-row-detail"];
    expect(entry?.sample).toBe("clean/m3-tables");
    expect(entry?.state).toBeUndefined();
    const detailed = blocksOf(doc("m3-tables")).filter(
      (b) =>
        b.type === "table" &&
        (b.props?.rowDetail as { print?: string } | undefined)?.print === "expanded",
    );
    expect(detailed).toHaveLength(1);
  });

  test("every props entry keeps the sample, mode and renderer fields the e2e Manifest reads", () => {
    for (const [name, entry] of Object.entries(all.props)) {
      expect(typeof entry.sample, name).toBe("string");
      expect(typeof entry.mode, name).toBe("string");
      expect(Array.isArray(entry.renderer), name).toBe(true);
    }
  });
});
