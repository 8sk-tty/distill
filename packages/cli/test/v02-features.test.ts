import { describe, expect, test } from "bun:test";
import manifest from "../../../samples/manifest.json";
import { findV02Features, V02_MIN_RENDERER } from "../src/v02-features.ts";

const doc = (extra: Record<string, unknown> = {}, children: unknown[] = []) => ({
  version: "1",
  meta: { title: "t" },
  root: { id: "root", type: "grid", children },
  ...extra,
});

/** `block` wrapped in `depth` grids, to check that the search goes all the way down. */
const nested = (block: unknown, depth: number): unknown =>
  depth === 0 ? block : { id: `g${depth}`, type: "grid", children: [nested(block, depth - 1)] };

const table = (props: Record<string, unknown>) => ({ id: "t", type: "table", props });

test("the recommended minRenderer is 0.2.0", () => {
  expect(V02_MIN_RENDERER).toBe("0.2.0");
});

test.each([
  ["report", doc({ report: {} })],
  ["meta.period", doc({ meta: { title: "t", period: { from: "2026-01-01", to: "2026-01-31" } } })],
  ["meta.author", doc({ meta: { title: "t", author: "a" } })],
  ["meta.confidentiality", doc({ meta: { title: "t", confidentiality: "社外秘" } })],
  ["filters", doc({ filters: [{ id: "f", type: "search", bindings: [] }] })],
  ["stack", doc({}, [nested({ id: "s", type: "stack", children: [] }, 4)])],
  ["section", doc({}, [nested({ id: "s", type: "section", children: [] }, 4)])],
  ["page_break", doc({}, [nested({ id: "p", type: "page_break" }, 4)])],
  ["table.props.totalRow", doc({}, [table({ totalRow: { values: {} } })])],
  ["table.props.frozenColumns", doc({}, [table({ frozenColumns: 0 })])],
  ["table.props.mobile", doc({}, [nested(table({ mobile: "scroll" }), 2)])],
  ["table.props.csv", doc({}, [table({ csv: true })])],
])("finds %s", (feature, document) => {
  expect<string[]>(findV02Features(document)).toEqual([feature]);
});

test("a section at the root is found too", () => {
  expect(findV02Features(doc({ root: { id: "r", type: "section", children: [] } }))).toEqual([
    "section",
  ]);
});

test("each feature is listed once", () => {
  const sections = [
    { id: "a", type: "section", children: [] },
    { id: "b", type: "section", children: [] },
  ];
  expect(findV02Features(doc({}, sections))).toEqual(["section"]);
});

describe("not a v0.2 feature", () => {
  test.each([
    ["a v0.1 document", doc({}, [table({ pageSize: 10 })])],
    ["empty filters", doc({ filters: [] })],
    // The tolerant parser drops a `report` that is not an object.
    ["report: null", doc({ report: null })],
    ["report that is an array", doc({ report: [] })],
    ["report that is a string", doc({ report: "x" })],
    [
      "a table prop name on another block",
      doc({}, [{ id: "c", type: "custom", props: { csv: 1 } }]),
    ],
    [
      "blocks inside custom props",
      doc({}, [{ id: "c", type: "custom", props: [{ type: "stack" }] }]),
    ],
  ])("%s", (_name, document) => {
    expect(findV02Features(document)).toEqual([]);
  });

  // Each row is wrapped: a bare `[]` row would be spread into no arguments at all.
  test.each([[null], [1], ["x"], [[]], [{}], [{ meta: null, root: { children: "no" } }]])(
    "malformed input %p",
    (input) => {
      expect(findV02Features(input)).toEqual([]);
    },
  );
});

// Listed by name, not by `pending`: v0.2 samples drop that flag once they are implemented.
const V01_SAMPLES = ["kpi-dashboard", "monthly-report", "ref-table"];

// Samples that use no v0.2 feature but are not v0.1 samples either: pie / donut are a renderer capability of v0.3
// (the document is plain v1 JSON), so `validate` has nothing to recommend for them. The same holds for the M4 samples
// that only use new chart types or plain tables and layout (the M4 chart props are not v0.2 features), and for
// the M6 samples (`repeat` and insight `claims` came in v0.6) and the M7 samples (palette presets and chart
// decorations came in v0.7).
const OTHER_SAMPLES_WITHOUT_V02_FEATURES = [
  "pie-chart",
  "m4-charts",
  "m4-page-long-table",
  "m4-page-half-width",
  "m6-repeat",
  "m6-repeat-ref",
  "m6-claims",
  "m7-colorblind",
  "m7-grayscale",
  "m7-decorations",
];

const sampleFeatures = async (name: string) =>
  findV02Features(
    await Bun.file(`${import.meta.dirname}/../../../samples/clean/${name}.json`).json(),
  );

test.each(V01_SAMPLES)("the v0.1 sample %s uses none of them", async (name) => {
  expect(Object.keys(manifest.clean)).toContain(name);
  expect(await sampleFeatures(name)).toEqual([]);
});

test("every sample that uses none of them is listed as a v0.1 sample (or as another sample without v0.2 features)", async () => {
  const unlisted: string[] = [];
  for (const name of Object.keys(manifest.clean)) {
    if (
      !V01_SAMPLES.includes(name) &&
      !OTHER_SAMPLES_WITHOUT_V02_FEATURES.includes(name) &&
      (await sampleFeatures(name)).length === 0
    )
      unlisted.push(name);
  }
  expect(unlisted).toEqual([]);
});
