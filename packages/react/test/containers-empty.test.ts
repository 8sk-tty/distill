// `rendersNothing` and `candidateShowsOwnTitle` for stack / section.
import { describe, expect, test } from "bun:test";
import type { BlockNode } from "@8sk-tty/distill-schema";
import { candidateShowsOwnTitle, rendersNothing } from "../src/containers/switch-logic.ts";
import { planGrid } from "../src/layout/plan.ts";
import { invalidNode, okNode } from "./layout-helpers.ts";

const stack = (id: string, children: BlockNode[], extra: Record<string, unknown> = {}) =>
  okNode(id, { type: "stack", ...extra }, children);
const section = (id: string, children: BlockNode[], extra: Record<string, unknown> = {}) =>
  okNode(id, { type: "section", title: id, ...extra }, children);
const pageBreak = (id: string) => okNode(id, { type: "page_break" });
const reportOnly = (id: string) => okNode(id, { visibility: ["report"] });

describe("rendersNothing: stack", () => {
  test("no children, or only children that render nothing", () => {
    expect(rendersNothing(stack("s", []), "dashboard", false)).toBe(true);
    expect(rendersNothing(stack("s", [reportOnly("a")]), "dashboard", false)).toBe(true);
    expect(rendersNothing(stack("s", [reportOnly("a")]), "report", true)).toBe(false);
    expect(rendersNothing(stack("s", [stack("t", []), section("e", [])]), "report", true)).toBe(
      true,
    );
  });
  test("anything with content", () => {
    expect(rendersNothing(stack("s", [okNode("m")]), "dashboard", false)).toBe(false);
    expect(rendersNothing(stack("s", [invalidNode("p")]), "dashboard", false)).toBe(false);
  });
});

describe("rendersNothing: stack with page breaks (ADR 0002 D-4)", () => {
  const horizontal = { props: { direction: "horizontal" } };

  test("horizontal: page breaks are not content", () => {
    const only = stack("s", [pageBreak("p"), pageBreak("q")], horizontal);
    expect(rendersNothing(only, "dashboard", false)).toBe(true);
    expect(rendersNothing(only, "report", true)).toBe(true);
    const mixed = stack("s", [pageBreak("p"), okNode("m")], horizontal);
    expect(rendersNothing(mixed, "report", true)).toBe(false);
  });
  test("vertical: page breaks are not content either", () => {
    expect(rendersNothing(stack("s", [pageBreak("p")]), "report", true)).toBe(true);
    const written = stack("s", [pageBreak("p")], { props: { direction: "vertical" } });
    expect(rendersNothing(written, "report", true)).toBe(true);
  });
  test("a section holding only such a stack is empty", () => {
    const outer = section("o", [stack("s", [pageBreak("p")], horizontal)]);
    expect(rendersNothing(outer, "report", true)).toBe(true);
  });
  test("it takes no grid cell", () => {
    const only = stack("s", [pageBreak("p")], { ...horizontal, layout: { colSpan: 6 } });
    const plan = planGrid([okNode("a"), only], "dashboard", "wide");
    expect(JSON.stringify(plan)).not.toContain(only.path);
  });
});

describe("rendersNothing: section", () => {
  test.each([
    ["no children", []],
    ["all hidden for the mode", [reportOnly("a"), reportOnly("b")]],
    ["only page breaks", [pageBreak("p"), pageBreak("q")]],
    ["only empty sections", [section("a", []), section("b", [pageBreak("p")])]],
    ["a mix of the three", [reportOnly("a"), pageBreak("p"), section("e", [])]],
    ["only an empty stack", [stack("t", [])]],
  ])("%s", (_, children) => {
    expect(rendersNothing(section("s", children), "dashboard", false)).toBe(true);
  });
  test("a fallback child counts as content", () => {
    expect(rendersNothing(section("s", [invalidNode("p")]), "dashboard", false)).toBe(false);
  });
  test("content at any depth", () => {
    const deep = section("a", [section("b", [stack("c", [section("d", [okNode("m")])])])]);
    expect(rendersNothing(deep, "dashboard", false)).toBe(false);
  });
});

describe("planGrid", () => {
  test("an empty stack or section leaves no cell and no half slot", () => {
    const half = { layout: { colSpan: 6 } };
    const nodes = [
      okNode("a", half),
      section("empty-section", [], half),
      stack("empty-stack", [], half),
      okNode("b", half),
    ];
    const flow = planGrid(nodes, "report", "wide");
    if (flow.kind !== "flow") throw new Error("not a flow");
    expect(flow.rows.map((row) => row.map((c) => c.node.path))).toEqual([
      [nodes[0]!.path, nodes[3]!.path],
    ]);
    expect(planGrid(nodes, "dashboard", "wide").cells).toHaveLength(2);
  });
});

describe("candidateShowsOwnTitle", () => {
  test("a titled section shows its own title", () => {
    expect(candidateShowsOwnTitle(section("s", [okNode("m")]))).toBe(true);
  });
  test("an untitled or blank-titled section does not", () => {
    expect(candidateShowsOwnTitle(section("s", [okNode("m")], { title: undefined }))).toBe(false);
    expect(candidateShowsOwnTitle(section("s", [okNode("m")], { title: " " }))).toBe(false);
  });
  test("a titled stack does not", () => {
    expect(candidateShowsOwnTitle(stack("s", [okNode("m")], { title: "x" }))).toBe(false);
  });
});
