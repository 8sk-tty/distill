// Section numbering (ADR 0002 D-4): a pure function of the parsed tree and the effective mode.
import { describe, expect, test } from "bun:test";
import { safeParseDocument, type BlockNode } from "@8sk-tty/distill-schema";
import narrowOverrides from "../../../samples/clean/narrow-overrides.json";
import nestedLayout from "../../../samples/clean/nested-layout.json";
import { numberSections, sectionNumbers } from "../src/containers/section-numbering.ts";
import type { EffectiveMode } from "../src/internal/contracts.ts";
import { VERSION } from "../src/version.ts";

type Raw = Record<string, unknown>;

const md = (id: string, extra: Raw = {}) => ({
  id,
  type: "markdown",
  props: { content: id },
  ...extra,
});
const section = (id: string, children: Raw[] = [md(`${id}-md`)], extra: Raw = {}) => ({
  id,
  type: "section",
  title: id,
  children,
  ...extra,
});
const container = (type: string, id: string, children: Raw[], extra: Raw = {}) => ({
  id,
  type,
  children,
  ...extra,
});
const pageBreak = (id: string) => ({ id, type: "page_break" });

function parseRoot(input: unknown): BlockNode {
  const result = safeParseDocument(input, { rendererVersion: VERSION });
  if (!result.success) throw new Error(JSON.stringify(result.diagnostics));
  return result.document.root;
}

const rootOf = (children: Raw[]) =>
  parseRoot({ version: "1", meta: { title: "t" }, root: container("grid", "root", children) });

/** block id → "1.2", for the sections that have a number. */
function numbersOf(
  root: BlockNode,
  mode: EffectiveMode = "dashboard",
  rawNumbered?: Parameters<typeof numberSections>[2],
): Record<string, string> {
  const byPath = numberSections(root, mode, rawNumbered);
  const out: Record<string, string> = {};
  const visit = (node: BlockNode) => {
    const number = byPath.get(node.path);
    if (number)
      out[(node.status === "ok" ? node.block.id : node.id) ?? node.path] = number.join(".");
    if (node.status === "ok") node.children.forEach(visit);
  };
  visit(root);
  return out;
}

const numbers = (children: Raw[], mode?: EffectiveMode) => numbersOf(rootOf(children), mode);

describe("numbers", () => {
  test("only sections are counted: 1, 1.1, 1.1.1", () => {
    expect(
      numbers([
        md("intro"),
        section("a", [md("x"), section("a1", [section("a11")]), section("a2")]),
        section("b"),
      ]),
    ).toEqual({ a: "1", a1: "1.1", a11: "1.1.1", a2: "1.2", b: "2" });
  });

  test("grids and stacks are transparent", () => {
    expect(
      numbers([
        container("grid", "g", [section("a")]),
        container("stack", "s", [section("b", [container("stack", "s2", [section("b1")])])]),
        section("c"),
      ]),
    ).toEqual({ a: "1", b: "2", b1: "2.1", c: "3" });
  });

  test("a section excluded by the mode's visibility is not counted, nor is anything in it", () => {
    const children = [
      section("a"),
      section("hidden", [section("inside")], { visibility: ["report"] }),
      section("b"),
    ];
    expect(numbers(children, "dashboard")).toEqual({ a: "1", b: "2" });
    expect(numbers(children, "report")).toEqual({
      a: "1",
      hidden: "2",
      inside: "2.1",
      b: "3",
    });
  });

  test("sections inside a hidden container are not counted", () => {
    const children = [
      container("grid", "g", [section("hidden")], { visibility: ["report"] }),
      section("a"),
    ];
    expect(numbers(children, "dashboard")).toEqual({ a: "1" });
  });

  test("the tier's hidden override does not change the numbers", () => {
    const hidden = { layout: { narrow: { hidden: true } } };
    expect(
      numbers([section("a", [md("x", hidden)]), section("b", [md("y")], hidden), section("c")]),
    ).toEqual({ a: "1", b: "2", c: "3" });
  });

  test.each([
    ["numbered: false", { props: { numbered: false } }],
    ["no title", { title: undefined }],
    ["a blank title", { title: "  " }],
  ])("%s: no number, not counted, children count under the numbered ancestor", (_, extra) => {
    expect(
      numbers([
        section("a", [section("a1"), section("skip", [section("a2")], extra), section("a3")]),
        section("b"),
      ]),
    ).toEqual({ a: "1", a1: "1.1", a2: "1.2", a3: "1.3", b: "2" });
  });

  test("an unnumbered section at the top: its children count at the top", () => {
    expect(
      numbers([section("skip", [section("a")], { props: { numbered: false } }), section("b")]),
    ).toEqual({ a: "1", b: "2" });
  });

  test("switch candidates start at the same position; the next sibling follows the largest", () => {
    const sw = {
      id: "sw",
      type: "switch",
      props: { control: "tabs" },
      children: [
        section("one"),
        container("grid", "three", [section("x"), section("y"), section("z")], { title: "g" }),
        container("grid", "two", [section("p", [section("p1")]), section("q")], { title: "g2" }),
      ],
    };
    expect(numbers([section("a"), sw, section("after")])).toEqual({
      a: "1",
      one: "2",
      x: "2",
      y: "3",
      z: "4",
      p: "2",
      p1: "2.1",
      q: "3",
      after: "5",
    });
  });

  test("the selected switch candidate does not matter (nor does printAs)", () => {
    const sw = (props: Raw) => ({
      id: "sw",
      type: "switch",
      props: { control: "tabs", ...props },
      children: [section("one"), container("grid", "g", [section("x"), section("y")])],
    });
    const first = numbers([sw({ defaultValue: "one" }), section("after")]);
    expect(numbers([sw({ defaultValue: "g", printAs: "hide" }), section("after")])).toEqual(first);
    expect(first.after).toBe("3");
  });
});

// Ctrl+P keeps the tree and the mode, changes only the tier, then changes it back.
test("the cached numbers of a tree are kept apart for screen and print", () => {
  const root = rootOf([
    section("a", undefined, { layout: { report: { order: 2 }, dashboard: { order: 1 } } }),
    section("b", undefined, { layout: { report: { order: 1 }, dashboard: { order: 2 } } }),
  ]);
  // The numbers of `a` and `b`, in document order.
  const of = (tier: "wide" | "print") => {
    const numbers = sectionNumbers(root, "dashboard", tier);
    return (root.status === "ok" ? root.children : []).map((n) => numbers.get(n.path)?.join("."));
  };
  expect(of("wide")).toEqual(["1", "2"]);
  expect(of("print")).toEqual(["2", "1"]);
  expect(of("wide")).toEqual(["1", "2"]);
});

describe("empty sections are not counted", () => {
  test("no children", () => {
    expect(numbers([section("empty", []), section("a")])).toEqual({ a: "1" });
  });

  test("all children excluded by the mode's visibility", () => {
    const children = [section("s", [md("x", { visibility: ["report"] })]), section("a")];
    expect(numbers(children, "dashboard")).toEqual({ a: "1" });
    expect(numbers(children, "report")).toEqual({ s: "1", a: "2" });
  });

  test("all children are page breaks or empty sections", () => {
    expect(
      numbers([
        section("breaks", [pageBreak("p1"), pageBreak("p2")]),
        section("nested", [pageBreak("p3"), section("inner", [section("innermost", [])])]),
        section("a"),
      ]),
    ).toEqual({ a: "1" });
  });

  test("a mix of hidden blocks, page breaks and empty sections", () => {
    expect(
      numbers([
        section("s", [md("x", { visibility: ["report"] }), pageBreak("p"), section("e", [])]),
        section("a"),
      ]),
    ).toEqual({ a: "1" });
  });

  test("a fallback child counts as content", () => {
    expect(numbers([section("s", [{ id: "bad", type: "nope" }]), section("a")])).toEqual({
      s: "1",
      a: "2",
    });
  });
});

describe("fallback sections", () => {
  // A duplicate id turns both sections into fallbacks that keep their title.
  const dup = (extra: Raw = {}) => section("dup", [md("dup-child")], extra);

  test("counted when the raw title is non-empty", () => {
    // Both fallbacks use up a number (the map keeps the second under the shared id).
    expect(numbers([dup(), dup(), section("a")])).toEqual({ dup: "2", a: "3" });
  });

  test("not counted without a title or with a blank one", () => {
    expect(numbers([dup({ title: undefined }), dup({ title: " " }), section("a")])).toEqual({
      a: "1",
    });
  });

  test("the empty-section rule does not apply to them", () => {
    expect(numbers([section("dup", []), section("dup", []), section("a")])).toEqual({
      dup: "2",
      a: "3",
    });
  });

  test("not counted when the raw props.numbered is false", () => {
    const raw = [dup({ props: { numbered: false } }), dup(), section("a")];
    // The parsed node does not keep props, so the caller supplies the raw value.
    const rawNumbered = (node: { path: string }) => {
      const index = Number(/\[(\d+)\]$/.exec(node.path)?.[1]);
      return (raw[index] as { props?: { numbered?: boolean } }).props?.numbered;
    };
    expect(numbersOf(rootOf(raw), "dashboard", rawNumbered)).toEqual({ dup: "1", a: "2" });
  });

  test("an invalid node of another type is not counted", () => {
    expect(numbers([{ id: "bad", type: "nope", title: "x" }, section("a")])).toEqual({ a: "1" });
  });
});

describe("samples", () => {
  test("nested-layout", () => {
    expect(numbersOf(parseRoot(nestedLayout))).toEqual({
      performance: "1",
      revenue: "1.1",
      regions: "1.1.1",
      operations: "1.2",
      details: "1.2.1",
      risks: "1.3",
      outlook: "1.4",
      appendix: "2",
    });
  });

  test("narrow-overrides: closing stays 2 although extras is hidden at narrow", () => {
    expect(numbersOf(parseRoot(narrowOverrides))).toEqual({ extras: "1", closing: "2" });
  });
});
