import { describe, expect, test } from "bun:test";
import { parseDocument, type OkBlockNode } from "@8sk-tty/distill-schema";
import { followSlide, followTarget, holdsSwitch } from "../src/slides/follow-slide.ts";
import { planSlides, type PlannedSlide, type SlidePlan } from "../src/slides/plan/index.ts";
import type { FilterState } from "../src/types.ts";
import {
  grid,
  ids,
  md,
  pageBreak,
  section,
  stack,
  switchOf,
  type Raw,
} from "./slides-plan-helpers.ts";

const node = (path: string) => ({ path }) as OkBlockNode;

/** A slide with controls above its heading and on its items. */
const slide = (own: string[] = [], items: string[][] = []) =>
  ({
    switches: own.map(node),
    items: items.map((switches) => ({ switches: switches.map(node) })),
  }) as unknown as PlannedSlide;

describe("followSlide", () => {
  test("keeps the drawn slide when it has the control, even if an earlier one does too", () => {
    const slides = [slide(["sw"]), slide([], [["sw"]])];
    expect(followSlide(slides, 1, holdsSwitch("sw"))).toBe(1);
  });

  test("goes to the first slide with the control, on the slide or on an item", () => {
    expect(followSlide([slide(), slide(["sw"])], 0, holdsSwitch("sw"))).toBe(1);
    expect(followSlide([slide([], [[], ["sw"]]), slide()], 1, holdsSwitch("sw"))).toBe(0);
  });

  test("is undefined when no slide has it", () => {
    expect(followSlide([slide(["other"]), slide()], 0, holdsSwitch("sw"))).toBeUndefined();
  });

  test("follows the inner switch that was used, not the outer one", () => {
    const slides = [slide(["outer"]), slide([], [["inner", "outer"]])];
    expect(followSlide(slides, 0, holdsSwitch("inner"))).toBe(1);
  });

  test("a slide without switches is passed over", () => {
    const bare = { items: [{}] } as unknown as PlannedSlide;
    expect(followSlide([bare, slide(["sw"])], 0, holdsSwitch("sw"))).toBe(1);
  });
});

describe("followTarget", () => {
  const item = (path: string, table?: { start: number; end: number }, switches: string[] = []) => ({
    node: node(path),
    table,
    switches: switches.map(node),
  });
  const of = (...items: ReturnType<typeof item>[]) => ({ items }) as unknown as PlannedSlide;
  const slides = [of(item("intro", undefined, ["sw"])), of(item("text"))];
  const used = { path: "sw", asked: 1 };
  const late = { path: "text", asked: 1 };

  test("a used switch wins over a late settle that comes with it", () => {
    expect(followTarget(slides, 1, 1, used, late)).toBe(0);
  });

  test("the late settle applies when no switch was used", () => {
    expect(followTarget(slides, 0, 1, undefined, late)).toBe(1);
  });

  test("neither moves a reader whose asked slide changed since", () => {
    expect(followTarget(slides, 1, 0, used, late)).toBeUndefined();
  });

  test("a used switch that no longer counts leaves the late settle", () => {
    expect(followTarget(slides, 0, 1, { path: "sw", asked: 0 }, late)).toBe(1);
  });

  // The late block made its row too high: the plan now has the container's children, or the reverse.
  test("a late settle that opened or closed the anchored container goes to its slide", () => {
    const opened = [of(item("root.children[0]")), of(item("root.children[1].children[0]"))];
    const inner = { path: "root.children[1]", asked: 0 };
    expect(followTarget(opened, 0, 0, undefined, inner)).toBe(1);
    const closed = [of(item("root.children[0]")), of(item("root.children[1]"))];
    const outer = { path: "root.children[1].children[0]", asked: 0 };
    expect(followTarget(closed, 0, 0, undefined, outer)).toBe(1);
    expect(followTarget(opened, 0, 1, undefined, inner)).toBeUndefined();
  });

  test("the late block's own path wins over a related one", () => {
    const parts = [of(item("root.children[1].children[0]")), of(item("root.children[1]"))];
    expect(followTarget(parts, 0, 0, undefined, { path: "root.children[1]", asked: 0 })).toBe(1);
  });

  test("finds the part of a split table that has the row being read", () => {
    const parts = [of(item("t", { start: 0, end: 5 })), of(item("t", { start: 5, end: 9 }))];
    expect(followTarget(parts, 0, 1, undefined, { path: "t", start: 6, asked: 1 })).toBe(1);
    expect(followTarget(parts, 1, 1, undefined, { path: "t", start: 40, asked: 1 })).toBe(1);
  });
});

/** `when` hides or shows a block: the deck is planned again and the reader's content has moved. */
describe("followTarget: content that `when` moved under another path", () => {
  const when = { when: [{ filter: "f", op: "set" }] };
  const shownValues = { f: "x" };
  const tall = { a: 500, c1: 200, c2: 200, x: 500, y: 500, z: 500 };
  const heights = { ...tall, n: 100, only: 500 };

  /** The slide the deck moves to from `from` of the plan before, or `from` when it stays. */
  const follow = (before: SlidePlan, from: number, after: SlidePlan) =>
    followTarget(after.slides, from, from, undefined, undefined, {
      before: before.slides,
      at: from,
    }) ?? from;
  /** The plan of what the deck draws under these filter values: hidden blocks are left out first. */
  const planAs = (children: Raw[], values: FilterState) => {
    const document = parseDocument(
      {
        version: "1",
        meta: { title: "Deck" },
        filters: [{ id: "f", type: "search", bindings: [] }],
        root: { id: "root", type: "grid", children },
      },
      {},
    );
    return planSlides({
      document,
      values,
      measure: {
        block: (node) =>
          node.status === "ok" ? (heights as Record<string, number>)[node.block.id] : undefined,
      },
    });
  };
  const both = (children: Raw[]) => ({
    shown: planAs(children, shownValues),
    hidden: planAs(children, {}),
  });
  /** The index of the slide with the block. */
  const at = (result: SlidePlan, id: string) => ids(result).findIndex((s) => s.includes(id));

  test("a container beside a block: hiding the neighbour opens it, showing it closes it", () => {
    const { shown, hidden } = both([
      md("a"),
      grid("row", [
        stack("c", "vertical", [md("c1"), pageBreak("p"), md("c2")], { layout: { colSpan: 6 } }),
        md("n", { layout: { colSpan: 6 }, ...when }),
      ]),
      md("z"),
    ]);
    expect(ids(shown)).toEqual([["a"], ["c", "n"], ["z"]]);
    expect(ids(hidden)).toEqual([["a"], ["c1"], ["c2"], ["z"]]);
    expect(follow(shown, at(shown, "c"), hidden)).toBe(at(hidden, "c1"));
    expect(follow(hidden, at(hidden, "c1"), shown)).toBe(at(shown, "c"));
    expect(follow(hidden, at(hidden, "c2"), shown)).toBe(at(shown, "c"));
  });

  for (const [name, wrap] of [
    ["a block", (child: Raw) => child],
    ["a section", (child: Raw) => section(`s-${child.id as string}`, [child])],
  ] as const) {
    test(`a switch whose selected candidate (${name}) is hidden goes to the other one, and back`, () => {
      const { shown, hidden } = both([
        md("a"),
        switchOf("w", [{ ...wrap(md("x")), ...when }, wrap(md("y"))]),
        md("z"),
      ]);
      expect(at(shown, "x")).toBe(1);
      expect(at(hidden, "y")).toBe(1);
      expect(follow(shown, 1, hidden)).toBe(1);
      expect(follow(hidden, 1, shown)).toBe(1);
    });
  }

  const item = (path: string) => ({ node: { path } as OkBlockNode });
  const slideOf = (...paths: string[]) => ({ items: paths.map(item) }) as unknown as PlannedSlide;
  const moved = (after: PlannedSlide[], before: PlannedSlide[], drawn = 0) =>
    followTarget(after, drawn, drawn, undefined, undefined, { before, at: 0 });

  test("children 1 and 10 are not related", () => {
    const after = [slideOf("root.children[0]"), slideOf("root.children[10].children[0]")];
    expect(moved(after, [slideOf("root.children[1]")])).toBeUndefined();
  });

  test("an exact match wins over a related one", () => {
    const after = [slideOf("root.children[1].children[0]"), slideOf("root.children[2]")];
    const before = [slideOf("root.children[1]", "root.children[2]")];
    expect(moved(after, before)).toBe(1);
  });

  test("a related block of the reader's slide wins over an exact one of a later slide", () => {
    const after = [slideOf("root.children[2]"), slideOf("root.children[1].children[0]")];
    const before = [slideOf("root.children[1]"), slideOf("root.children[2]")];
    expect(moved(after, before)).toBe(1);
  });

  test("of several related slides, the one the reader is on stays", () => {
    const after = [
      slideOf("root.children[1].children[0]"),
      slideOf("root.children[1].children[1]"),
    ];
    expect(moved(after, [slideOf("root.children[1]")], 1)).toBe(1);
  });
});
