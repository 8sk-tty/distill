// Every string of one fully filled block of every type made over-long in turn (m9.md 3.1, 3.2): only
// the smallest optional part or list entry that holds it goes. The strings that cost the whole block,
// filter or dataset are the ones listed here, each with its reason.
import { describe, expect, test } from "bun:test";
import { defineSchemaBlock, type ParseOptions, safeParseDocument } from "../src/index.ts";
import { BLOCK_TYPES } from "../src/blocks/schemas.ts";
import { z } from "zod";

type Json = any; // oxlint-disable-line typescript/no-explicit-any -- documents are edited freely here
type Path = (string | number)[];

// Just over the lowered limit, and under every `maxLength` of a field: those are not the limit's.
const LONG = "z".repeat(31);
const options: ParseOptions = {
  limits: { maxStringLength: 30 },
  blocks: [defineSchemaBlock({ name: "note", props: z.object({ text: z.string() }) })],
};

const columns = [
  { key: "region", label: "Region", type: "string", unit: "u", align: "left" },
  { key: "day", type: "date", format: { dateStyle: "short" } },
  { key: "sales", type: "number", format: { style: "decimal" } },
  { key: "cost", type: "number" },
  { key: "flag", type: "boolean" },
  { key: "name", type: "string" },
];
const rows = [{ region: "East", day: "2026-01-01", sales: 1, cost: 2, flag: true, name: "Ann" }];
const format = { style: "currency", currency: "USD", notation: "standard", signDisplay: "auto" };

const envelope = {
  title: "Title",
  description: "Description",
  source: "Source",
  footnote: "Footnote",
  emptyMessage: "Empty",
  layout: { colSpan: 6, slides: { template: "hero" } },
  visibility: ["dashboard", "report"],
  print: { breakBefore: true },
  when: [{ filter: "r", op: "eq", value: "East" }],
};
const transform = {
  filter: [{ field: "region", op: "eq", value: "East" }],
  sort: [{ field: "sales", dir: "asc" }],
  limit: 5,
};
const chartProps = {
  chartType: "bar",
  x: "region",
  series: [
    { field: "sales", label: "Sales", format, type: "bar", axis: "primary" },
    { field: "cost", label: "Cost" },
  ],
  crossFilter: { filter: "r", field: "region" },
  axes: { primary: { label: "Axis", format } },
  referenceLines: [
    { axis: "x", value: "East", label: "Line", tone: "neutral" },
    { axis: "primary", value: 1 },
  ],
  annotations: [
    { x: "East", series: "sales", text: "Note" },
    { x: "East", text: "Other" },
  ],
  alt: "Alt",
  legend: "top",
  grid: "both",
};

const block = (type: string, props: unknown, extra: Record<string, unknown> = {}) => ({
  id: "b",
  type,
  ...envelope,
  ...(props === undefined ? {} : { props }),
  ...extra,
});
const data = { dataset: "sales", transform };
const leaf = { id: "leaf", type: "markdown", props: { content: "ok" } };

const BLOCKS: Record<string, unknown> = {
  grid: block("grid", { columns: 12 }, { children: [leaf], dataset: "sales" }),
  stack: block("stack", { direction: "vertical", gap: "sm", align: "start" }, { children: [leaf] }),
  section: block(
    "section",
    { numbered: true, collapsible: true, accordionGroup: "group", notes: "Notes" },
    { children: [leaf] },
  ),
  switch: block(
    "switch",
    { control: "tabs", label: "Label", printAs: "all", defaultValue: "leaf" },
    { children: [{ ...leaf, title: "Leaf" }] },
  ),
  page_break: block("page_break", undefined),
  markdown: block("markdown", { content: "Content" }),
  callout: block("callout", {
    tone: "info",
    body: "Body",
    format: "text",
    reviewStatus: "edited",
    original: { body: "Before", format: "markdown" },
  }),
  image: block("image", { src: "https://example.com/a.png", alt: "Alt", caption: "Caption" }),
  divider: block("divider", { label: "Label" }),
  insight: block("insight", {
    summary: "Summary",
    highlights: [{ text: "Up" }, { text: "Flat" }],
    concerns: [{ text: "Down" }, { text: "Low" }],
    format: "text",
    refs: [{ blockId: "other", label: "Ref" }, { blockId: "root" }],
    reviewStatus: "edited",
    original: {
      summary: "Before",
      highlights: [{ text: "Was up" }, { text: "Was flat" }],
      concerns: [{ text: "Was down" }, { text: "Was low" }],
      format: "text",
    },
    claims: [
      { text: "one", dataset: "sales", where: { region: "East" }, field: "sales", value: 1 },
    ],
  }),
  kpi_grid: block("kpi_grid", {
    items: [
      {
        label: "KPI",
        value: 1,
        format,
        sentiment: "positive",
        comparisons: [{ label: "vs", value: 1, kind: "relative", format, sentiment: "negative" }],
        target: { value: 1, label: "Target", format },
        sparkline: { values: [1, 2] },
      },
      {
        label: "Other",
        value: 2,
        comparisons: [
          { label: "a", value: 1, kind: "absolute" },
          { label: "b", value: 2, kind: "relative" },
        ],
      },
    ],
  }),
  chart: block("chart", chartProps, data),
  table: block(
    "table",
    {
      columns: ["region", "sales", "spark", "second"],
      defaultSort: [
        { field: "sales", dir: "asc" },
        { field: "region", dir: "desc" },
      ],
      totalRow: { label: "Total", values: { sales: "1" } },
      mobile: "cards",
      groupBy: {
        field: "region",
        dir: "asc",
        subtotals: [
          { group: "East", values: { sales: "1" } },
          { group: "West", values: { sales: "1" } },
        ],
      },
      conditionalFormats: [
        {
          column: "sales",
          when: { op: "eq", value: 1 },
          style: "tone",
          tone: "positive",
          target: "cell",
        },
        { column: "sales", when: { op: "between", value: [1, 2] }, style: "bar", max: 2, min: 0 },
      ],
      rowDetail: { columns: ["cost", "day"], print: "hide" },
      sparklines: [
        { key: "spark", label: "Spark", columns: ["sales", "cost"], kind: "line" },
        { key: "second", columns: ["sales", "cost"] },
      ],
    },
    data,
  ),
  repeat: block(
    "repeat",
    {
      by: "region",
      values: ["East", "West"],
      template: {
        id: "t",
        type: "table",
        title: "Template",
        footnote: "Footnote",
        props: {
          columns: ["region", "sales"],
          defaultSort: [
            { field: "region", dir: "asc" },
            { field: "sales", dir: "desc" },
          ],
        },
      },
    },
    { dataset: "sales" },
  ),
  "chart:heatmap": block(
    "chart",
    { chartType: "heatmap", x: "region", y: "day", series: [{ field: "sales" }] },
    data,
  ),
  "chart:scatter": block(
    "chart",
    {
      chartType: "scatter",
      x: "cost",
      series: [{ field: "sales" }],
      size: "cost",
      pointLabel: "name",
    },
    data,
  ),
  "chart:donut": block(
    "chart",
    {
      chartType: "donut",
      x: "region",
      series: [{ field: "sales" }],
      percentField: "cost",
      centerValue: { value: 1, label: "Center", format: { style: "unit", unit: "meter" } },
    },
    data,
  ),
  "chart:funnel": block(
    "chart",
    { chartType: "funnel", x: "region", series: [{ field: "sales" }], conversion: "cost" },
    data,
  ),
  "chart:waterfall": block(
    "chart",
    {
      chartType: "waterfall",
      x: "region",
      series: [{ field: "sales" }],
      cumulative: "cost",
      totalFlag: "flag",
    },
    data,
  ),
  custom: {
    ...block("custom", { text: "Text" }),
    name: "note",
  },
};

const filters = [
  { id: "r", type: "select", label: "Region", bindings: [{ dataset: "sales", field: "region" }] },
  {
    id: "m",
    type: "multi_select",
    options: ["East"],
    defaultValue: ["East"],
    bindings: [{ dataset: "sales", field: "region" }],
  },
  {
    id: "d",
    type: "date_range",
    defaultValue: { from: "2026-01-01", to: "2026-01-31" },
    bindings: [{ dataset: "sales", field: "day" }],
  },
];
const datasets = {
  sales: { type: "inline", columns, rows },
  remote: { type: "ref", sourceKey: "orders", paging: "page", columns },
  later: { type: "url", url: "https://example.com/d", format: "json", columns },
};
const meta = {
  title: "Report",
  subtitle: "Sub",
  generatedAt: "2026-01-01T00:00:00Z",
  locale: "en",
  currency: "USD",
  timezone: "UTC",
  period: { from: "2026-01-01", to: "2026-01-31" },
  author: "Author",
  confidentiality: "Internal",
};

const documentWith = (child: unknown): Json => ({
  version: "1",
  meta,
  datasets,
  filters,
  root: {
    id: "root",
    type: "grid",
    children: [child, { id: "other", type: "markdown", props: { content: "ok" } }],
  },
});

/** The path of every string under `value`. */
function strings(value: unknown, path: Path = [], out: Path[] = []): Path[] {
  if (typeof value === "string") out.push(path);
  else if (Array.isArray(value)) value.forEach((v, i) => strings(v, [...path, i], out));
  else if (typeof value === "object" && value !== null)
    for (const [k, v] of Object.entries(value)) strings(v, [...path, k], out);
  return out;
}

function withLong(input: Json, path: Path): Json {
  const copy = JSON.parse(JSON.stringify(input));
  let at = copy;
  for (const key of path.slice(0, -1)) at = at[key];
  at[path.at(-1)!] = LONG;
  return copy;
}

const star = (path: Path): string => path.map((k) => (typeof k === "number" ? "*" : k)).join(".");

/**
 * The outermost part of `path` that `after` no longer has: a key that is gone, or one entry of a
 * list (`list.*`). "" when nothing is gone.
 */
function goneAt(before: Json, after: Json, path: Path): string {
  for (let i = 0; i < path.length; i++) {
    const key = path[i]!;
    if (Array.isArray(before) && Array.isArray(after) && after.length < before.length)
      return `${star(path.slice(0, i))}.*`;
    before = before?.[key];
    after = after?.[key];
    if (after === undefined) return star(path.slice(0, i + 1));
  }
  return "";
}

function parse(input: unknown) {
  const r = safeParseDocument(input, options);
  if (!r.success) throw new Error(JSON.stringify(r.diagnostics.slice(0, 3)));
  return r;
}

const childOf = (r: ReturnType<typeof parse>): Json =>
  r.document.root.status === "ok" ? r.document.root.children[0] : undefined;

/** What went, for each string of the block that did not simply go by itself. */
function sweep(written: Json): Record<string, string> {
  const input = documentWith(written);
  const clean = parse(input);
  expect(clean.diagnostics.map((d) => `${d.code} ${d.path.join(".")}`)).toEqual([]);
  const before = childOf(clean).block;
  const out: Record<string, string> = {};
  // Child blocks are rows of this table themselves.
  for (const path of strings(written).filter((p) => p[0] !== "children")) {
    const r = parse(withLong(input, ["root", "children", 0, ...path]));
    // The container goes on whatever happens to the block.
    expect(r.document.root.status).toBe("ok");
    const node = childOf(r);
    const gone = node.status === "ok" ? goneAt(before, node.block, path) : "BLOCK";
    if (gone !== star(path)) out[star(path)] = gone;
  }
  return out;
}

/**
 * Every string that does not simply go by itself, and what goes with it ("BLOCK": the block, "":
 * nothing). Anything not named here costs only itself.
 */
type Expected = Record<string, string>;

/** `paths` under `at`, all costing `gone`. */
const costs = (gone: string, ...paths: string[]): Expected =>
  Object.fromEntries(paths.map((path) => [path, gone]));

const EVERY: Expected = {
  // The block's own identity: nothing can stand for it.
  ...costs("BLOCK", "id", "type"),
  // A `maxLength` of their own in the JSON Schema, which alone decides (m9.md 3.1).
  ...costs("", "source", "footnote", "emptyMessage"),
  // A condition is never narrowed or widened: it goes as a whole.
  ...costs("when", "when.*.filter", "when.*.op", "when.*.value"),
};

/** A block that draws a dataset. */
const DATA: Expected = {
  // Without its data the block has nothing to draw.
  dataset: "BLOCK",
  // A condition goes as a whole, one entry of the transform at a time.
  ...costs("transform.filter.*", "transform.filter.*.field", "transform.filter.*.op"),
  "transform.filter.*.value": "transform.filter.*",
  ...costs("transform.sort.*", "transform.sort.*.field", "transform.sort.*.dir"),
};

/** A chart of one series: with that series gone there is nothing to draw. */
const ONE_SERIES: Expected = {
  ...DATA,
  ...costs("BLOCK", "props.chartType", "props.x", "props.series.*.field"),
};

const EXPECTED: Record<string, Expected> = {
  // `y` is the rows of a heatmap: there is none without it.
  "chart:heatmap": { ...ONE_SERIES, "props.y": "BLOCK" },
  "chart:scatter": ONE_SERIES,
  "chart:donut": ONE_SERIES,
  "chart:funnel": ONE_SERIES,
  "chart:waterfall": ONE_SERIES,
  grid: {},
  stack: {},
  // `maxLength` of their own.
  section: costs("", "props.accordionGroup", "props.notes"),
  // Nothing is missing afterwards: `control` has a default.
  switch: { "props.control": "" },
  page_break: {},
  // The text is the block.
  markdown: { "props.content": "BLOCK" },
  callout: { "props.body": "", "props.original.body": "props.original" },
  // The picture is the block; `alt` and `caption` have a `maxLength` of their own.
  image: { "props.src": "BLOCK", ...costs("", "props.alt", "props.caption") },
  divider: { "props.label": "" },
  insight: {
    // The summary is the block.
    "props.summary": "BLOCK",
    "props.highlights.*.text": "props.highlights.*",
    "props.concerns.*.text": "props.concerns.*",
    "props.original.summary": "props.original",
    "props.original.highlights.*.text": "props.original.highlights.*",
    "props.original.concerns.*.text": "props.original.concerns.*",
    "props.refs.*.blockId": "props.refs.*",
    // `maxLength` of their own.
    ...costs("", "props.refs.*.label", "props.claims.*.text"),
    // A claim is a condition on the data: whole.
    ...costs("props.claims.*", "props.claims.*.dataset", "props.claims.*.field"),
    "props.claims.*.where.region": "props.claims.*",
  },
  kpi_grid: {
    "props.items.*.label": "props.items.*",
    "props.items.*.comparisons.*.kind": "props.items.*.comparisons.*",
    "props.items.*.target.label": "",
  },
  chart: {
    ...DATA,
    // What the chart is: its kind and its x axis.
    ...costs("BLOCK", "props.chartType", "props.x"),
    "props.series.*.field": "props.series.*",
    "props.annotations.*.x": "props.annotations.*",
    "props.referenceLines.*.value": "props.referenceLines.*",
    // A condition: whole.
    ...costs("props.crossFilter", "props.crossFilter.filter", "props.crossFilter.field"),
    // `maxLength` of their own.
    ...costs("", "props.alt", "props.annotations.*.text"),
    ...costs("", "props.axes.primary.label", "props.referenceLines.*.label"),
  },
  table: {
    ...DATA,
    "props.defaultSort.*.field": "props.defaultSort.*",
    "props.defaultSort.*.dir": "props.defaultSort.*",
    ...costs("props.conditionalFormats.*", "props.conditionalFormats.*.column"),
    ...costs("props.conditionalFormats.*", "props.conditionalFormats.*.tone"),
    ...costs("props.conditionalFormats.*", "props.conditionalFormats.*.style"),
    "props.conditionalFormats.*.when.op": "props.conditionalFormats.*",
    // Which column groups the rows: without it there is no grouping.
    "props.groupBy.field": "props.groupBy",
    "props.groupBy.subtotals.*.group": "props.groupBy.subtotals.*",
    ...costs("props.sparklines.*", "props.sparklines.*.key", "props.sparklines.*.columns.*"),
    "props.sparklines.*.label": "",
  },
  repeat: {
    // What is repeated, and over what.
    ...costs("BLOCK", "dataset", "props.by", "props.template.id", "props.template.type"),
    "props.template.props.defaultSort.*.field": "props.template.props.defaultSort.*",
    "props.template.props.defaultSort.*.dir": "props.template.props.defaultSort.*",
    "props.template.footnote": "",
  },
  // Which host block draws it, and props whose optional parts only the host's schema knows.
  custom: costs("BLOCK", "name", "props.text"),
};

describe("an over-long string costs the smallest part that holds it", () => {
  test("every block type is here", () => {
    const types = new Set(Object.keys(BLOCKS).map((name) => name.split(":")[0]));
    expect([...types].sort()).toEqual([...BLOCK_TYPES].sort());
  });

  for (const [type, written] of Object.entries(BLOCKS)) {
    test(type, () => {
      expect(sweep(written)).toEqual({ ...EVERY, ...EXPECTED[type] });
    });
  }

  test("filters, datasets and meta", () => {
    const input = documentWith(leaf);
    const parts = (r: ReturnType<typeof parse>): Json => ({
      meta: r.document.meta,
      datasets: Object.fromEntries(
        Object.entries(r.document.datasets).map(([k, v]) => [k, (v as Json).dataset]),
      ),
      filters: Object.fromEntries(r.document.filters.map((f) => [f.id, f])),
    });
    const before = parts(parse(input));
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries({ meta, datasets, filters }))
      for (const path of strings(value, [key])) {
        const after = parts(parse(withLong(input, path)));
        const at =
          key === "filters" ? [key, filters[path[1] as number]!.id, ...path.slice(2)] : path;
        const gone = goneAt(before, after, at);
        if (gone !== star(at)) out[star(at)] = gone;
      }
    expect(out).toEqual({
      // `maxLength` of their own.
      ...costs("", "meta.title", "meta.author", "meta.confidentiality"),
      // `from` and `to` make one period.
      ...costs("meta.period", "meta.period.from", "meta.period.to"),
      // A cell is set to null (m9.md 3.1).
      ...costs("", "datasets.sales.rows.*.day", "datasets.sales.rows.*.region"),
      "datasets.sales.rows.*.name": "",
      // What the data is and where it comes from, and the columns it is read by: rows and every
      // reference are matched to a column by its key and type.
      ...costs("datasets.sales", "datasets.sales.type"),
      ...costs("datasets.sales", "datasets.sales.columns.*.key", "datasets.sales.columns.*.type"),
      ...costs("datasets.remote", "datasets.remote.type", "datasets.remote.sourceKey"),
      ...costs("datasets.remote", "datasets.remote.columns.*.key"),
      ...costs("datasets.remote", "datasets.remote.columns.*.type"),
      ...costs("datasets.later", "datasets.later.type", "datasets.later.url"),
      ...costs("datasets.later", "datasets.later.columns.*.key"),
      ...costs("datasets.later", "datasets.later.columns.*.type"),
      // A filter is its id, its kind and every dataset it reaches: dropping one binding would leave
      // that dataset unfiltered while the control shows a choice.
      ...costs("filters.r", "filters.r.id", "filters.r.type"),
      ...costs("filters.r", "filters.r.bindings.*.dataset", "filters.r.bindings.*.field"),
      ...costs("filters.m", "filters.m.id", "filters.m.type"),
      ...costs("filters.m", "filters.m.bindings.*.dataset", "filters.m.bindings.*.field"),
      ...costs("filters.d", "filters.d.id", "filters.d.type"),
      ...costs("filters.d", "filters.d.bindings.*.dataset", "filters.d.bindings.*.field"),
      // Its only written choice: without one the filter would offer the values of the data.
      "filters.m.options.*": "filters.m",
      // A default is a condition: whole.
      "filters.m.defaultValue.*": "filters.m.defaultValue",
      ...costs("filters.d.defaultValue", "filters.d.defaultValue.from"),
      ...costs("filters.d.defaultValue", "filters.d.defaultValue.to"),
    });
  });
});
