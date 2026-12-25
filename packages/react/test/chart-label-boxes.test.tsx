// Every box the layout holds belongs to a text that is really drawn, at that place, and every drawn text has its box
// (label-layout.ts, label-placement.ts): real Recharts SVG in the fake DOM, over data that makes Recharts or the
// layout leave something out.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { shownWidth } from "../src/blocks/chart/adapters/heatmap-logic.ts";
import * as placement from "../src/blocks/chart/label-placement.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import { tick } from "./data-helpers.ts";
import { FakeElement, installFakeDom, type FakeDom } from "./fake-dom.ts";

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;
let spy: ReturnType<typeof spyOn<typeof placement, "placeTexts">>;
const roots: Root[] = [];
const STUBS = ["offsetWidth", "getClientRects", "getElementsByClassName", "getRootNode"];

beforeAll(async () => {
  dom = installFakeDom();
  Object.defineProperties(FakeElement.prototype, {
    offsetWidth: {
      configurable: true,
      get(this: FakeElement) {
        return this.box.width;
      },
    },
    getClientRects: { configurable: true, value: () => [] },
    getElementsByClassName: { configurable: true, value: () => [] },
    getRootNode: {
      configurable: true,
      value(this: FakeElement) {
        return this.ownerDocument;
      },
    },
  });
  Object.assign(globalThis.ResizeObserver.prototype, { unobserve() {} });
  createRoot = (await import("react-dom/client")).createRoot;
  spy = spyOn(placement, "placeTexts");
});
afterAll(() => {
  spy.mockRestore();
  for (const key of STUBS) Reflect.deleteProperty(FakeElement.prototype, key);
  dom.restore();
});
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  spy.mockClear();
});

type Row = Record<string, string | number | null>;

async function draw(
  chartType: string,
  rows: Row[],
  props: Record<string, unknown>,
  width = 900,
  hidden: string[] = [],
) {
  const columns = Object.keys(rows[0]!).map((key) => ({
    key,
    label: key,
    type: rows.some((r) => typeof r[key] === "string") ? "string" : "number",
  }));
  const document = {
    version: "1",
    meta: { title: "Boxes", locale: "en-US" },
    datasets: { d: { type: "inline", columns, rows } },
    root: {
      id: "root",
      type: "grid",
      children: [{ id: "c", type: "chart", dataset: "d", props: { chartType, x: "x", ...props } }],
    },
  };
  dom.resize(width, 300);
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  await act(async () => {
    root.render(
      <DistillRenderer document={document} defaultState={{ hiddenSeries: { c: hidden } }} />,
    );
    await tick(32);
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    await tick(32);
  });
  return element;
}

const num = (e: FakeElement, name: string) => Number(e.getAttribute(name));
const tag = (e: FakeElement) => e.tagName.toLowerCase();
const written = (box: placement.TextBox) =>
  [box.left, box.top, box.right, box.bottom].map((n) => Math.round(n)).join(" ");

/** The box of a drawn `<text>`, worked out from its attributes as the layout works out its own. */
function boxOf(e: FakeElement, size: number, hang = 0) {
  return placement.textBox(
    num(e, "x"),
    num(e, "y") + hang,
    shownWidth(e.textContent, size),
    (e.getAttribute("text-anchor") ?? "start") as "start" | "middle" | "end",
    size,
  );
}

function drawn(el: FakeElement) {
  const values = el.find(
    (e) =>
      e.hasAttribute("data-distill-data-label") ||
      e.hasAttribute("data-distill-waterfall-value") ||
      e.hasAttribute("data-distill-waterfall-cumulative"),
  );
  const notes = el
    .find((e) => e.hasAttribute("data-distill-chart-annotation"))
    .map((g) => {
      // numbered: the badge is what takes the room, not the digit in it
      const badge = g.find((e) => tag(e) === "circle" && num(e, "r") === 8)[0]; // 4 is the point
      if (badge === undefined) return boxOf(g.find((e) => tag(e) === "text")[0]!, 12);
      const [cx, cy, r] = [num(badge, "cx"), num(badge, "cy"), num(badge, "r")];
      return { left: cx - r, right: cx + r, top: cy - r, bottom: cy + r };
    });
  const references = el
    .find((e) => tag(e) === "text" && (e.getAttribute("class") ?? "").includes("recharts-label"))
    // Recharts puts the baseline `dy` under `y`: 0.71em, or 0 for a text flipped to stand on it
    .map((e) =>
      boxOf(e, 12, parseFloat(e.find((t) => tag(t) === "tspan")[0]!.getAttribute("dy")!) * 12),
    );
  return [...values.map((e) => boxOf(e, 11)), ...notes, ...references].map(written).sort();
}

/** The boxes that hold a place after the last layout: the authored texts and the value labels that are written. */
function held() {
  const last = spy.mock.calls.length - 1;
  if (last < 0) return [];
  const [input] = spy.mock.calls[last]!;
  const { flipped, kept } = spy.mock.results[last]!.value as ReturnType<
    typeof placement.placeTexts
  >;
  return [
    ...input.fixed,
    ...input.references.map((r, i) => (flipped[i] ? r.other! : r.box)),
    ...input.values.filter((_, i) => kept[i]),
  ]
    .map(written)
    .sort();
}

async function same(
  chartType: string,
  rows: Row[],
  props: Record<string, unknown>,
  width?: number,
  hidden?: string[],
) {
  const texts = drawn(await draw(chartType, rows, props, width, hidden));
  expect(texts.length).toBeGreaterThan(0);
  expect(held()).toEqual(texts);
}

const two = { series: [{ field: "a" }, { field: "b" }], dataLabels: true };
const one = { series: [{ field: "a" }], dataLabels: true };
const marked = (x: string | number) => ({
  annotations: [{ x, series: "a", text: "Note" }],
  referenceLines: [{ axis: "primary", value: 30, label: "Goal" }],
});

const repeated: Row[] = [
  { x: "P", a: 20, b: 60 },
  { x: "Q", a: 40, b: 10 },
  { x: "P", a: 30, b: 50 },
];
const repeatedNumbers: Row[] = repeated.map((r) => ({ ...r, x: r["x"] === "P" ? 2024 : 2025 }));
const holes: Row[] = [
  { x: "P", a: 20, b: null },
  { x: null, a: 40, b: 10 },
  { x: "R", a: null, b: 50 },
  { x: "S", a: 25, b: 35 },
];
const spread: Row[] = [
  { x: "P", a: 5, b: 60 },
  { x: "Q", a: 45, b: 200 },
  { x: "R", a: 90, b: 30 },
];
const clip = { axes: { primary: { min: 20, max: 80 } } };

const CARTESIAN = [
  ["bar", "bar", {}],
  ["line", "line", {}],
  ["area", "area", {}],
  ["stacked bar", "bar", { stacked: true }],
  ["stacked area", "area", { stacked: true }],
  ["stacked line", "line", { stacked: true }],
  [
    "combo",
    "bar",
    {
      series: [
        { field: "a", type: "bar" },
        { field: "b", type: "line" },
      ],
    },
  ],
] as const;

describe("the boxes held are the boxes of the texts drawn", () => {
  for (const [name, type, extra] of CARTESIAN)
    for (const [data, rows, more] of [
      ["repeated categories", repeated, marked("Q")],
      ["repeated numeric categories", repeatedNumbers, marked(2025)],
      ["null categories and values", holes, marked("S")],
      ["points outside min and max", spread, { ...clip, ...marked("Q") }],
    ] as const)
      test(`${name} with ${data}`, () => same(type, rows, { ...two, ...more, ...extra }));

  const points: Row[] = [
    { x: 5, a: 500, b: 100, s: 1 },
    { x: 5, a: 100, b: 40, s: 100 },
    { x: 8, a: null, b: 104, s: 100 },
    { x: 2, a: 20, b: null, s: 4 },
  ];
  const upTo = { axes: { primary: { max: 100 } } };
  for (const [name, props] of [
    ["points outside max", upTo],
    ["bubbles outside and on the edges", { size: "s", axes: { primary: { min: 30, max: 100 } } }],
    ["a note and a line", { ...upTo, ...marked(2) }],
  ] as const)
    test(`scatter with ${name}`, () => same("scatter", points, { ...two, ...props }));

  const steps = (x: (string | number | null)[]): Row[] =>
    [50, null, 30, -20].map((a, i) => ({ x: x[i]!, a, c: [50, 50, 80, 60][i]! }));
  for (const [name, rows, at] of [
    ["a row without a value but with a cumulative value", steps(["P", "Q", "R", "S"]), "S"],
    ["repeated categories", steps(["P", "Q", "P", "Q"]), "P"],
    ["repeated number-like categories", steps(["2024", "2025", "2024", "2025"]), "2024"],
    ["a null category", steps(["P", "Q", null, "S"]), "S"],
    ["an annotation on the row without a value", steps(["P", "Q", "R", "S"]), "Q"],
  ] as const)
    test(`waterfall with ${name}`, () =>
      same("waterfall", rows, { ...one, cumulative: "c", ...marked(at) }));

  test("waterfall: a row without a value shows no cumulative value either", async () => {
    const rows = steps(["P", "Q", "R", "S"]);
    const el = await draw("waterfall", rows, { ...one, cumulative: "c" });
    expect(el.find((e) => e.hasAttribute("data-distill-waterfall-cumulative")).length).toBe(3);
  });

  // notes on points that min or max clips, on a category alone, and lines on every axis, some outside the bounds
  const notes = {
    annotations: [
      { x: "P", series: "a", text: "Low" },
      { x: "R", series: "a", text: "High" },
      { x: "Q", text: "Here" },
    ],
    referenceLines: [
      { axis: "x", value: "Q", label: "Then" },
      { axis: "primary", value: 80, label: "Ceiling" },
      { axis: "primary", value: 500, label: "Gone" },
    ],
  };
  const thin: Row[] = [
    { x: "P", a: 100, b: 2 },
    { x: "Q", a: 2, b: 100 },
    { x: "R", a: -40, b: 60 },
  ];
  const sides = {
    series: [{ field: "a" }, { field: "b", axis: "secondary" }],
    axes: { primary: { max: 50 }, secondary: { min: 50, max: 100 } },
  };
  for (const [name, type, extra] of CARTESIAN) {
    test(`${name} with notes and lines, some clipped`, () =>
      same(type, spread, { ...two, ...clip, ...notes, ...extra }));
    test(`${name} with numbered notes in a narrow chart`, () =>
      same(type, spread, { ...two, ...notes, ...extra }, 360));
    test(`${name} with thin and negative segments`, () => same(type, thin, { ...two, ...extra }));
  }
  for (const type of ["bar", "line", "area"])
    test(`${type} with a clipped secondary axis`, () => same(type, spread, { ...two, ...sides }));

  for (const [name, type, extra] of CARTESIAN)
    test(`${name} with a series switched off in the legend`, () =>
      same(type, spread, { ...two, ...clip, ...notes, ...extra }, 900, ["a"]));

  const xy: Row[] = [
    { x: 1, a: 10, b: 60 },
    { x: 2, a: 50, b: 500 },
    { x: 3, a: 95, b: null },
  ];
  const xyNotes = {
    annotations: [
      { x: 1, series: "a", text: "Low" },
      { x: 2, series: "b", text: "Out" },
      { x: 3, text: "Here" },
    ],
    referenceLines: [
      { axis: "x", value: 2, label: "Then" },
      { axis: "primary", value: 500, label: "Gone" },
    ],
  };
  for (const [name, width] of [
    ["a wide", 900],
    ["a narrow", 360],
  ] as const)
    test(`scatter with notes and lines, some clipped, in ${name} chart`, () =>
      same("scatter", xy, { ...two, ...clip, ...xyNotes }, width));

  test("scatter with a series switched off in the legend", () =>
    same("scatter", xy, { ...two, ...clip, ...xyNotes }, 900, ["a"]));

  test("pie with a slice switched off in the legend", async () => {
    const rows = [50, 40, 30].map((a, i) => ({ x: `S${i}`, a }));
    await same("pie", rows, one, 900, ["S0"]);
    expect(held().length).toBe(2); // the switched-off slice has no percentage
  });

  const bridge: Row[] = [50, null, 3000000, -20].map((a, i) => ({
    x: ["P", "Q", "R", "S"][i]!,
    a,
    c: [50, 50, 3000050, 3000030][i]!,
  }));
  for (const [name, more, width] of [
    ["a max that cuts a bar", { axes: { primary: { max: 100 } } }, 900],
    ["a min above a whole bar", { axes: { primary: { min: 60 } } }, 900],
    ["numbers wider than their bar", {}, 200],
  ] as const)
    test(`waterfall with ${name}`, () =>
      same("waterfall", bridge, { ...one, cumulative: "c", ...marked("P"), ...more }, width));

  for (const type of ["pie", "donut"])
    test(`${type} with a zero slice, a null one and a tiny one`, () => {
      const rows = [50, 0, null, 0.1, 30].map((a, i) => ({ x: `S${i}`, a }));
      return same(type, rows, one);
    });
});
