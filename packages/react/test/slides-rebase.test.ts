// A plan carried over to another document: the same slides over the new blocks, or nothing.
import { describe, expect, test } from "bun:test";
import type { BlockNode, ParsedDocument } from "@8sk-tty/distill-schema";
import { planSlides } from "../src/slides/plan/index.ts";
import { rebase } from "../src/slides/plan/rebase.ts";
import { box, md, parse, section, switchOf, type Raw } from "./slides-plan-helpers.ts";

const planOf = (document: ParsedDocument) => planSlides({ document });

const nodesOf = (node: BlockNode): BlockNode[] =>
  node.status === "ok" ? [node, ...node.children.flatMap(nodesOf)] : [node];

/** Sections, nested headings, notes and switches, above a section and on an item. */
const doc = (text: string, extra: Raw[] = []) =>
  parse([
    section("s", [
      section("inner", [md("a", {}, text), md("b")], { props: {}, source: "S" }),
      switchOf("sw", [md("x"), md("y")]),
    ]),
    switchOf("top", [section("t", [md("c")]), section("u", [md("d")])]),
    ...extra,
  ]);

describe("rebase", () => {
  test("every block of the plan is the one at its path in the new document", () => {
    const before = doc("old");
    const after = doc("new");
    const plan = planOf(before);
    const moved = rebase(plan, after.root)!;
    const known = new Set(nodesOf(after.root));
    const used = moved.slides.flatMap((slide) => [
      ...(slide.section ? [slide.section] : []),
      ...(slide.switches ?? []),
      ...slide.items.flatMap((item) => [
        item.node,
        ...item.headings,
        ...item.footers,
        ...(item.switches ?? []),
        ...(item.frames?.keys() ?? []),
      ]),
    ]);
    expect(used.length).toBeGreaterThan(8);
    expect(used.every((node) => known.has(node))).toBe(true);
    // The layout is that of the old plan, which is left as it was.
    expect(moved).toEqual(planOf(after));
    expect(plan).toEqual(planOf(before));
  });

  test("blocks the plan does not draw may come and go", () => {
    expect(rebase(planOf(doc("old")), doc("new", [md("z")]).root)).toBeDefined();
  });

  test.each<[string, Raw[]]>([
    ["is gone", [md("a")]],
    ["has another id", [md("a"), md("c")]],
    ["has another type", [md("a"), box("stack", "b", [md("c")])]],
    ["is no longer valid", [md("a"), { id: "b", type: "markdown", props: {} }]],
  ])("no plan when a drawn block %s", (_, children) => {
    expect(rebase(planOf(parse([md("a"), md("b")])), parse(children).root)).toBeUndefined();
  });
});
