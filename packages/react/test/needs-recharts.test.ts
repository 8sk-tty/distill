// Which documents wait for Recharts (docs/design/v1/m10-rc7.md 2.2).
import { describe, expect, test } from "bun:test";
import { type FilterState, type Mode, safeParseDocument } from "@8sk-tty/distill-schema";
import type { ChartAdapter } from "../src/blocks/chart/adapter.ts";
import { needsRecharts } from "../src/blocks/chart/needs-recharts.ts";
import { rechartsAdapter } from "../src/blocks/chart/recharts-adapter.tsx";

type Json = Record<string, unknown>;

const chart = (id: string, more: Json = {}): Json => ({
  id,
  type: "chart",
  dataset: "d",
  props: { chartType: "bar", x: "a", series: [{ field: "b" }] },
  ...more,
});
const text: Json = { id: "text", type: "markdown", props: { content: "t" } };

function needs(
  children: Json[],
  {
    mode = "dashboard" as Mode,
    filters = {} as FilterState,
    adapters = [] as ChartAdapter[],
    more = {} as Json,
  } = {},
) {
  const result = safeParseDocument({
    version: "1",
    meta: { title: "t" },
    datasets: {
      d: {
        type: "inline",
        columns: [
          { key: "a", label: "A", type: "string" },
          { key: "b", label: "B", type: "number" },
        ],
        rows: [{ a: "x", b: 2 }],
      },
    },
    root: { id: "root", type: "grid", children },
    ...more,
  });
  // a block the schema refuses would be skipped by the scan and prove nothing
  if (!result.success) throw new Error("the document of this test is not readable");
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return needsRecharts(result.document.root, mode, filters, adapters);
}

const Host = () => null;
const host = (types?: string[]): ChartAdapter => ({
  name: "host",
  supports: (type) => types === undefined || types.includes(type),
  component: Host,
});

describe("needsRecharts", () => {
  test("no chart, no wait", () => {
    expect(needs([text])).toBe(false);
  });

  test("a chart that is not mounted counts: closed section, other tab, repeat, hidden by the width", () => {
    const section = {
      id: "s",
      type: "section",
      title: "S",
      props: { collapsible: true, defaultOpen: false },
    };
    const tabs = { id: "w", type: "switch", props: { control: "tabs" } };
    expect(needs([{ ...section, children: [chart("c")] }])).toBe(true);
    expect(needs([{ ...tabs, children: [text, chart("c", { title: "C" })] }])).toBe(true);
    expect(
      needs([{ id: "r", type: "repeat", dataset: "d", props: { by: "a", template: chart("c") } }]),
    ).toBe(true);
    expect(needs([chart("c", { layout: { narrow: { hidden: true } } })])).toBe(true);
  });

  test("a chart of another mode counts only where it can be drawn or printed", () => {
    const only = (mode: Mode) => [chart("c", { visibility: [mode] })];
    expect(needs(only("slides"))).toBe(false);
    expect(needs(only("slides"), { mode: "slides" })).toBe(true);
    // a dashboard is printed as a report
    expect(needs(only("report"))).toBe(true);
    expect(needs(only("dashboard"), { mode: "report" })).toBe(false);
    expect(needs(only("report"), { mode: "slides" })).toBe(false);
  });

  test("a container of another mode hides its charts, in the printed mode too", () => {
    const inside = (outer: Mode, inner: Mode) => [
      {
        id: "s",
        type: "stack",
        visibility: [outer],
        children: [chart("c", { visibility: [inner] })],
      },
    ];
    expect(needs(inside("dashboard", "report"))).toBe(false);
    expect(needs(inside("report", "report"))).toBe(true);
  });

  test("`when` follows the filter values", () => {
    const more = {
      filters: [{ id: "f", type: "search", bindings: [] }],
    };
    const children = [chart("c", { when: [{ filter: "f", op: "set" }] })];
    expect(needs(children, { more, filters: { f: "x" } })).toBe(true);
    expect(needs(children, { more, filters: {} })).toBe(false);
  });

  test("host adapters: none left for Recharts, some left, and one that draws with the built-in component", () => {
    expect(needs([chart("c")], { adapters: [host()] })).toBe(false);
    expect(needs([chart("c")], { adapters: [host(["pie"])] })).toBe(true);
    const wrapped = { ...host(), component: rechartsAdapter.component };
    expect(needs([chart("c")], { adapters: [wrapped] })).toBe(true);
  });
});
