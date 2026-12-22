// The item list of the report's table of contents (m4.md 3.8).
import { safeParseDocument } from "@8sk-tty/distill-schema";
import { describe, expect, test } from "bun:test";
import { tocItems, type TocOptions } from "../src/toc/items.ts";

type Raw = Record<string, unknown>;

const md = (id: string): Raw => ({ id, type: "markdown", props: { content: id } });
const section = (id: string, title: string | undefined, children: Raw[], extra: Raw = {}): Raw => ({
  id,
  type: "section",
  ...(title === undefined ? {} : { title }),
  children,
  ...extra,
});

function items(children: Raw[], options: Partial<TocOptions> = {}, report?: Raw): string[] {
  const result = safeParseDocument({
    version: "1",
    meta: { title: "t", timezone: "UTC", generatedAt: "2026-12-01T00:00:00Z" },
    ...(report ? { report } : {}),
    root: { id: "root", type: "grid", children },
  });
  if (!result.success) throw new Error("document does not parse");
  return tocItems(result.document.root, {
    mode: "report",
    tier: "wide",
    tocDepth: 2,
    switchState: {},
    ...options,
  }).map((i) => `${i.depth}:${i.label}`);
}

const nested = [
  section("a", "A", [section("b", "B", [section("c", "C", [md("t")])])]),
  section("d", "D", [md("u")]),
];

describe("tocItems", () => {
  test("lists titled sections down to tocDepth, with their numbers", () => {
    expect(items(nested)).toEqual(["1:1 A", "2:1.1 B", "1:2 D"]);
    expect(items(nested, { tocDepth: 1 })).toEqual(["1:1 A", "1:2 D"]);
    expect(items(nested, { tocDepth: 3 })).toEqual(["1:1 A", "2:1.1 B", "3:1.1.1 C", "1:2 D"]);
  });

  test("gives the block id and path of each section", () => {
    const result = safeParseDocument({
      version: "1",
      meta: { title: "t", timezone: "UTC", generatedAt: "2026-12-01T00:00:00Z" },
      root: { id: "root", type: "grid", children: [section("a", "A", [md("t")])] },
    });
    if (!result.success) throw new Error("document does not parse");
    const [item] = tocItems(result.document.root, {
      mode: "report",
      tier: "wide",
      tocDepth: 2,
      switchState: {},
    });
    expect(item).toMatchObject({ id: "a", path: expect.any(String) });
  });

  test("a numbered: false section shows only its title and still counts as a depth", () => {
    const doc = [
      section("a", "A", [section("b", "B", [md("t")])], { props: { numbered: false } }),
      section("c", "C", [md("u")]),
    ];
    expect(items(doc)).toEqual(["1:A", "2:1 B", "1:2 C"]);
    expect(items(doc, { tocDepth: 1 })).toEqual(["1:A", "1:2 C"]);
  });

  test("a section with no title is not listed and adds no depth", () => {
    const doc = [section("a", "  ", [section("b", "B", [md("t")])])];
    expect(items(doc, { tocDepth: 1 })).toEqual(["1:1 B"]);
  });

  test("a section with nothing to show is left out", () => {
    const doc = [
      section("a", "A", []),
      section("b", "B", [{ id: "pb", type: "page_break" }]),
      section("c", "C", [md("t")]),
    ];
    expect(items(doc)).toEqual(["1:1 C"]);
  });

  test("sections hidden for the mode, or by the tier, are left out", () => {
    const doc = [
      section("a", "A", [md("t")], { visibility: ["dashboard"] }),
      section("b", "B", [md("u")], { layout: { narrow: { hidden: true } } }),
      section("c", "C", [md("v")]),
    ];
    expect(items(doc)).toEqual(["1:1 B", "1:2 C"]);
    // Numbers never depend on the tier (ADR 0002 D-4): C keeps the number its heading has.
    expect(items(doc, { tier: "narrow" })).toEqual(["1:2 C"]);
  });

  test("a fallback section draws no heading, so it is not listed; its number stays taken", () => {
    // A duplicate id turns both sections into fallbacks.
    const doc = [
      section("a", "A", [md("t")]),
      section("a", "A", [md("u")]),
      section("b", "B", [md("v")]),
    ];
    expect(items(doc)).toEqual(["1:3 B"]);
  });

  test("a closed collapsible section and what is inside it stay listed", () => {
    const doc = [
      section("a", "A", [section("b", "B", [md("t")])], {
        props: { collapsible: true, defaultOpen: false },
      }),
    ];
    expect(items(doc)).toEqual(["1:1 A", "2:1.1 B"]);
  });

  test("follows layout.report.order, as the page does", () => {
    const doc = [
      section("a", "A", [md("t")], { layout: { report: { order: 2 } } }),
      section("b", "B", [md("u")], { layout: { report: { order: 1 } } }),
    ];
    expect(items(doc)).toEqual(["1:1 B", "1:2 A"]);
  });

  test("lists only the switch candidates that are drawn", () => {
    const sw = (printAs: string) => ({
      id: "sw",
      type: "switch",
      props: { control: "tabs", printAs },
      children: [section("a", "A", [md("t")]), section("b", "B", [md("u")])],
    });
    expect(items([sw("current")]).map((s) => s.slice(-1))).toEqual(["A"]);
    expect(items([sw("current")], { switchState: { sw: "b" } }).map((s) => s.slice(-1))).toEqual([
      "B",
    ]);
    expect(items([sw("all")]).map((s) => s.slice(-1))).toEqual(["A", "B"]);
    expect(items([sw("hide")])).toEqual([]);
  });

  test("a missing switch state (untyped host) falls back to the default candidate", () => {
    const sw = {
      id: "sw",
      type: "switch",
      props: { control: "tabs", printAs: "current" },
      children: [section("a", "A", [md("t")])],
    };
    expect(items([sw], { switchState: undefined })).toEqual(["1:1 A"]);
  });

  test("sections inside a stack are listed", () => {
    const doc = [{ id: "st", type: "stack", children: [section("a", "A", [md("t")])] }];
    expect(items(doc)).toEqual(["1:1 A"]);
  });

  test("no sections, no items", () => {
    expect(items([md("t")])).toEqual([]);
  });
});
