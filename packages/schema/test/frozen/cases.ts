// Small documents that make the parser report the codes no sample or fixture reports, with the parse options
// they need. `freeze:capture` stores them in the documents baseline; the test reads the stored copies.
import { RECOMMENDED } from "../../src/document-size.ts";
import type { ParseOptions } from "../../src/index.ts";

export type Case = {
  document: unknown;
  options?: Pick<ParseOptions, "limits" | "rendererVersion">;
};

const DATASET = {
  type: "inline",
  columns: [
    { key: "name", type: "string" },
    { key: "note", type: "string" },
    { key: "a", type: "number" },
  ],
  rows: ["north", "south", "east"].map((name, a) => ({ name, note: "note", a })),
};

const doc = (children: object[], extra: object = {}) => ({
  version: "1",
  meta: { title: "t" },
  datasets: { d: DATASET },
  ...extra,
  root: { id: "root", type: "grid", children },
});

const chart = (id: string, props: object = {}) => ({
  id,
  type: "chart",
  dataset: "d",
  props: { chartType: "bar", x: "name", series: [{ field: "a" }], ...props },
});
const table = (props: object = {}) => ({ id: "t", type: "table", dataset: "d", props });
const note = (id: string, extra: object = {}) => ({
  id,
  type: "markdown",
  props: { content: "ok" },
  ...extra,
});
const filter = (id: string, type: string, field: string) => ({
  id,
  type,
  bindings: [{ dataset: "d", field }],
});
const claim = (name: string, value: number) => ({
  text: "c",
  dataset: "d",
  field: "a",
  where: { name },
  value,
});

/** One past every recommended size, and inside every limit. */
const pastRecommended = () => {
  const charts = RECOMMENDED.charts + 1;
  const rows = Math.ceil((RECOMMENDED.chartPoints + 1) / charts);
  const tables = Math.ceil((RECOMMENDED.tableCells + 1) / (rows * DATASET.columns.length));
  const notes = RECOMMENDED.blocks + 1 - charts - tables;
  const wide = Array.from({ length: 500 }, (_, i) => ({ key: `c${i}`, type: "number" }));
  return doc(
    [
      ...Array.from({ length: charts }, (_, i) => chart(`c${i}`)),
      ...Array.from({ length: tables }, (_, i) => ({ ...table(), id: `t${i}` })),
      ...Array.from({ length: notes }, (_, i) => note(`n${i}`)),
    ],
    {
      datasets: {
        d: {
          ...DATASET,
          rows: Array.from({ length: rows }, (_, a) => ({ name: `n${a}`, note: "note", a })),
        },
        // Empty rows count as their columns, and keep the baseline small.
        wide: {
          type: "inline",
          columns: wide,
          rows: Array.from({ length: RECOMMENDED.dataCells / wide.length + 1 }, () => ({})),
        },
      },
    },
  );
};

export const CASES: Record<string, Case> = {
  "not an object": { document: "text" },
  "renderer too old": {
    document: doc([note("a")], { minRenderer: "99.0.0" }),
    options: { rendererVersion: "1.0.0" },
  },
  "too many blocks": {
    document: doc([note("a"), note("b")]),
    options: { limits: { maxBlocks: 2 } },
  },
  "too many charts": {
    document: doc([chart("a"), chart("b")]),
    options: { limits: { maxCharts: 1 } },
  },
  "past every recommended size": { document: pastRecommended() },
  "too many claims": {
    document: doc([
      {
        id: "i",
        type: "insight",
        props: { summary: "s", claims: [claim("north", 0), claim("south", 1)] },
      },
    ]),
    options: { limits: { maxClaimsPerInsight: 1 } },
  },
  "too many insight items": {
    document: doc([
      {
        id: "i",
        type: "insight",
        props: { summary: "s", highlights: [{ text: "a" }, { text: "b" }] },
      },
    ]),
    options: { limits: { maxInsightItems: 1 } },
  },
  "too many rows": { document: doc([table()]), options: { limits: { maxRowsPerDataset: 2 } } },
  "too many columns": {
    document: doc([table()]),
    options: { limits: { maxColumnsPerDataset: 2 } },
  },
  "too many filters": {
    document: doc([note("a")], {
      filters: [filter("f", "select", "name"), filter("g", "search", "note")],
    }),
    options: { limits: { maxFilters: 1 } },
  },
  "too many filter choices": {
    document: doc([note("a")], { filters: [filter("f", "select", "name")] }),
    options: { limits: { maxOptionsPerFilter: 2 } },
  },
  "too many replicas": {
    document: doc([
      { id: "r", type: "repeat", dataset: "d", props: { by: "name", template: chart("c") } },
    ]),
    options: { limits: { maxRepeatInstances: 2 } },
  },
  "too many replicas in the document": {
    document: doc([
      { id: "r", type: "repeat", dataset: "d", props: { by: "name", template: chart("c") } },
      { id: "s", type: "repeat", dataset: "d", props: { by: "name", template: chart("c") } },
    ]),
    options: { limits: { maxTotalReplicas: 2 } },
  },
  "too many series": {
    document: doc([chart("c", { series: [{ field: "a" }, { field: "a" }] })]),
    options: { limits: { maxSeriesPerChart: 1 } },
  },
  "too many table cells": {
    document: doc([table()]),
    options: { limits: { maxTableCells: 1 } },
  },
  "too many markdown table cells": {
    document: doc([{ id: "m", type: "markdown", props: { content: "|a|b|\n|-|-|\n|1|2|" } }]),
    options: { limits: { maxMarkdownTableCells: 1 } },
  },
  "text too long": { document: doc([table()]), options: { limits: { maxStringLength: 4 } } },
  "nested too deep": {
    document: doc([
      { id: "g", type: "grid", children: [{ id: "h", type: "grid", children: [note("a")] }] },
    ]),
    options: { limits: { maxDepth: 2 } },
  },
  "chart options that do not fit the chart": {
    document: doc([chart("c", { chartType: "heatmap" })]),
  },
  "sparkline of one column": {
    document: doc([table({ sparklines: [{ key: "s", columns: ["a"] }] })]),
  },
  "condition on a filter that does not exist": {
    document: doc([note("a", { when: [{ filter: "gone", op: "set" }] })]),
  },
  "cross filter on a filter that does not exist": {
    document: doc([chart("c", { crossFilter: { filter: "gone" } })]),
  },
  "custom block nobody registered": {
    document: doc([{ id: "x", type: "custom", name: "gauge", props: {} }]),
  },
  // More than 100 of one code in one unit, so that the rest is only counted.
  "many of one kind left out": {
    document: doc([table()], {
      datasets: { d: { ...DATASET, rows: Array.from({ length: 60 }, () => DATASET.rows[0]) } },
    }),
    options: { limits: { maxStringLength: 3 } },
  },
  // Left out of errors in both modes: the summary is an error too.
  "one id used many times": { document: doc(Array.from({ length: 120 }, () => note("a"))) },
  "many warnings of a filter left out": {
    document: doc([note("a")], {
      filters: [
        {
          id: "f",
          type: "select",
          bindings: Array.from({ length: 120 }, (_, i) => ({ dataset: `gone${i}`, field: "name" })),
        },
      ],
    }),
  },
};
