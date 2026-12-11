// Section numbers follow the `order` of the mode, so they ascend in the order the sections are shown.
import { describe, expect, test } from "bun:test";
import { safeParseDocument, type BlockNode } from "@8sk-tty/distill-schema";
import { renderToStaticMarkup } from "react-dom/server";
import { numberSections } from "../src/containers/section-numbering.ts";
import type { EffectiveMode } from "../src/internal/contracts.ts";
import { DistillRenderer } from "../src/index.ts";
import type { Target } from "../src/types.ts";
import { VERSION } from "../src/version.ts";

type Raw = Record<string, unknown>;

const md = (id: string) => ({ id, type: "markdown", props: { content: id } });
const section = (id: string, layout?: Raw, extra: Raw = {}) => ({
  id,
  type: "section",
  title: id,
  children: [md(`${id}-md`)],
  ...(layout ? { layout } : {}),
  ...extra,
});
const doc = (...children: Raw[]) => ({
  version: "1",
  meta: { title: "t" },
  root: { id: "root", type: "grid", children },
});

/** block id → "1.2", for the sections that have a number. */
function numbers(mode: EffectiveMode, ...children: Raw[]): Record<string, string> {
  const result = safeParseDocument(doc(...children), { rendererVersion: VERSION });
  if (!result.success) throw new Error(JSON.stringify(result.diagnostics));
  const byPath = numberSections(result.document.root, mode);
  const out: Record<string, string> = {};
  const visit = (node: BlockNode) => {
    if (node.status !== "ok") return;
    const number = byPath.get(node.path);
    if (number) out[node.block.id] = number.join(".");
    node.children.forEach(visit);
  };
  visit(result.document.root);
  return out;
}

/** The section headings in DOM order. */
const headings = (document: unknown, mode: EffectiveMode, target: Target = "screen"): string[] =>
  [
    ...renderToStaticMarkup(
      <DistillRenderer document={document} mode={mode} target={target} />,
    ).matchAll(/<h[2-6][^>]*>([^<]*)</g),
  ].map((m) => m[1] ?? "");

describe("section numbers follow the mode's `order`", () => {
  test.each([
    ["report", "dashboard"],
    ["dashboard", "report"],
  ] as const)("`%s.order` renumbers that mode only", (mode, other) => {
    const children = [
      section("a", { [mode]: { order: 2 } }),
      section("b", { [mode]: { order: 1 } }),
    ];
    expect(numbers(mode, ...children)).toEqual({ b: "1", a: "2" });
    expect(numbers(other, ...children)).toEqual({ a: "1", b: "2" });
  });

  test.each(["narrow", "medium"] as const)("`%s.order` renumbers nothing", (tier) => {
    const children = [
      section("a", { [tier]: { order: 2 } }),
      section("b", { [tier]: { order: 1 } }),
    ];
    expect(numbers("dashboard", ...children)).toEqual({ a: "1", b: "2" });
    expect(numbers("report", ...children)).toEqual({ a: "1", b: "2" });
  });

  test("a pair of half sections inside a section body follows `order`", () => {
    const parent = section("p", undefined, {
      children: [
        section("left", { colSpan: 6, report: { order: 2 } }),
        section("right", { colSpan: 6, report: { order: 1 } }),
      ],
    });
    expect(numbers("report", parent)).toEqual({ p: "1", right: "1.1", left: "1.2" });
  });

  // `holder` draws nothing and only breaks the page. Sorting it with the sections would put `x` first.
  test("a container that holds only a page break takes no `order` slot", () => {
    const holder = {
      id: "holder",
      type: "stack",
      layout: { report: { order: 1 } },
      children: [{ id: "pb", type: "page_break" }],
    };
    const children = [section("a", { report: { order: 5 } }), section("x"), holder];
    expect(numbers("report", ...children)).toEqual({ a: "1", x: "2" });
    expect(headings(doc(...children), "report")).toEqual(["1 a", "2 x"]);
    expect(headings(doc(...children), "report", "print")).toEqual(["1 a", "2 x"]);
    expect(headings(doc(...children), "dashboard", "print")).toEqual(["1 a", "2 x"]);
  });

  test("stack children keep document order", () => {
    const stack = {
      id: "s",
      type: "stack",
      children: [section("a", { report: { order: 2 } }), section("b", { report: { order: 1 } })],
    };
    expect(numbers("report", stack)).toEqual({ a: "1", b: "2" });
  });

  // `hidden` sits between the ordered sections and is not shown. Sorting it along with them would put
  // `a` before the unordered `plain`.
  test.each([
    ["report", "dashboard"],
    ["dashboard", "report"],
  ] as const)("on a %s screen the numbers ascend in DOM order", (mode, other) => {
    const document = doc(
      section("a", { [mode]: { order: 2 } }),
      section("hidden", { [mode]: { order: 9 } }, { visibility: [other] }),
      section("plain"),
      section("b", { [mode]: { order: 1 } }),
    );
    expect(headings(document, mode)).toEqual(["1 b", "2 plain", "3 a"]);
  });

  // Print lays out with `report.order` whatever the mode is, and the numbers go with the layout.
  test("a dashboard in print: report layout, numbered in that order", () => {
    const document = doc(
      section("a", { report: { order: 1 }, dashboard: { order: 2 } }),
      section("b", { report: { order: 2 }, dashboard: { order: 1 } }),
    );
    expect(headings(document, "dashboard", "print")).toEqual(["1 a", "2 b"]);
  });
});

/**
 * Fails unless every heading has a number and each number comes right after the one before it: the
 * first child of that section, or the next sibling of it or of one of its ancestors.
 */
function expectNumberedInSequence(list: string[]) {
  let previous: number[] = [];
  for (const heading of list) {
    const number = /^([\d.]+) /.exec(heading)?.[1] ?? "";
    const allowed = [[...previous, 1], ...previous.map((n, i) => [...previous.slice(0, i), n + 1])];
    expect(allowed.map((a) => a.join("."))).toContain(number);
    previous = number.split(".").map(Number);
  }
}

const ordered = (id: string, report: number, dashboard: number, extra: Raw = {}) =>
  section(id, { report: { order: report }, dashboard: { order: dashboard } }, extra);
const halfOrdered = (id: string, report: number, dashboard: number) =>
  section(id, { colSpan: 6, report: { order: report }, dashboard: { order: dashboard } });

describe("a printed document is numbered in the order it prints", () => {
  const differentOrders = doc(ordered("a", 2, 1), ordered("b", 1, 2));
  // Which sections print still follows the mode; only the order is the report's.
  const modeOnly = doc(
    ordered("a", 3, 1),
    ordered("dash", 2, 3, { visibility: ["dashboard"] }),
    ordered("rep", 1, 2, { visibility: ["report"] }),
  );
  const nestedPair = doc(
    section("p", undefined, {
      children: [halfOrdered("left", 2, 1), halfOrdered("right", 1, 2)],
    }),
  );
  const pairNumbers = ["1 p", "1.1 right", "1.2 left"];

  test.each([
    ["dashboard", "different orders", differentOrders, ["1 b", "2 a"]],
    ["report", "different orders", differentOrders, ["1 b", "2 a"]],
    ["dashboard", "a section for one mode only", modeOnly, ["1 dash", "2 a"]],
    ["report", "a section for one mode only", modeOnly, ["1 rep", "2 a"]],
    ["dashboard", "a pair of halves in a section body", nestedPair, pairNumbers],
    ["report", "a pair of halves in a section body", nestedPair, pairNumbers],
  ] as const)("mode %s, %s", (mode, _name, document, expected) => {
    const printed = headings(document, mode, "print");
    expectNumberedInSequence(printed);
    expect(printed).toEqual([...expected]);
  });

  // The switch prints nothing, so the sections in it must not use up numbers.
  test.each(["dashboard", "report"] as const)(
    "mode %s: a switch with printAs hide takes no number",
    (mode) => {
      const hidden = {
        id: "sw",
        type: "switch",
        props: { control: "tabs", printAs: "hide" },
        children: [section("x"), section("y")],
      };
      const printed = headings(doc(section("a"), hidden, section("b")), mode, "print");
      expect(printed).toEqual(["1 a", "2 b"]);
    },
  );
});
