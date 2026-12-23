// m5.md 3.2: the slide plan is built without the blocks `when` hides. What the deck fetches is compared
// with `getInitialQueries` in initial-queries-parity.test.tsx.
import { parseDocument } from "@8sk-tty/distill-schema";
import { describe, expect, test } from "bun:test";
import { resolveRefs } from "../src/blocks/insight/refs.ts";
import { followTarget } from "../src/slides/follow-slide.ts";
import { planSlides, rebase } from "../src/slides/plan/index.ts";
import { hiddenPaths, shownTree } from "../src/slides/plan/shown.ts";
import { grid, ids, md, section, table, type Raw } from "./slides-plan-helpers.ts";

const WHEN = [{ filter: "f", op: "set" }];

const parseRoot = (root: Raw) =>
  parseDocument({
    version: "1",
    meta: { title: "Deck" },
    datasets: {
      d: { type: "inline", columns: [{ key: "n", type: "number", label: "N" }], rows: [{ n: 1 }] },
    },
    filters: [{ id: "f", type: "search", bindings: [] }],
    root,
  });

const parsed = (children: Raw[]) =>
  parseDocument({
    version: "1",
    meta: { title: "Deck" },
    datasets: {
      d: { type: "inline", columns: [{ key: "n", type: "number", label: "N" }], rows: [{ n: 1 }] },
    },
    filters: [{ id: "f", type: "search", bindings: [] }],
    root: { id: "root", type: "grid", children },
  });

describe("slides", () => {
  const document = parsed([
    section("a", [md("a1")]),
    section("t", [table("hidden-table", { when: WHEN })]),
    section("g", [grid("gg", [md("g1", { when: WHEN })])]),
    section("b", [md("b1")]),
  ]);

  test("no slide is planned for a hidden table or an emptied section", () => {
    expect(ids(planSlides({ document, values: {} }))).toEqual([["a1"], ["b1"]]);
    expect(ids(planSlides({ document, values: { f: "x" } }))).toEqual([
      ["a1"],
      ["hidden-table"],
      ["g1"],
      ["b1"],
    ]);
    expect(ids(planSlides({ document, values: {} }))).toEqual([["a1"], ["b1"]]);
  });
});

describe("a root `when` hides", () => {
  test.each([
    ["grid", { id: "root", type: "grid", when: WHEN, children: [md("a1"), table("t")] }],
    ["switch", { id: "root", type: "switch", when: WHEN, children: [md("a1"), md("a2")] }],
  ])("%s root: no slide", (_name, root) => {
    const document = parseRoot(root);
    expect(planSlides({ document, values: {} }).slides).toEqual([]);
    expect(planSlides({ document, values: { f: "x" } }).slides.length).toBeGreaterThan(0);
  });
});

test("a ref from the narrowed tree to a hidden block is named by its title", () => {
  const { root } = parsed([md("target", { title: "Target title", when: WHEN }), md("a1")]);
  const [view] = resolveRefs({
    root: shownTree(root, {})!,
    refs: [{ blockId: "target" }],
    mode: "slides",
    tier: "wide",
    target: "screen",
    switchState: undefined,
    filters: {},
  });
  expect(view).toEqual({ blockId: "target", name: "Target title" });
});

describe("a plan kept while the next one is made", () => {
  const document = parsed([
    section("a", [md("a1")], { when: WHEN }),
    section("b", [grid("gg", [md("g1")], { when: WHEN }), md("b1")]),
  ]);
  const plan = planSlides({ document, values: { f: "x" } });

  test("loses what is hidden now and keeps every slide in its place", () => {
    const kept = rebase(plan, shownTree(document.root, {})!, hiddenPaths(document.root, {}))!;
    expect(kept.slides.length).toBe(plan.slides.length);
    expect(ids(kept)).toEqual([[], ["b1"]]);
    expect(kept.slides[0]!.section).toBeUndefined();
    expect(kept.slides[1]!.section).toBeDefined();
  });
});

describe("a plan kept after `when` emptied a section", () => {
  const cover = { layout: { slides: { template: "cover" } } };
  const keptAfter = (document: ReturnType<typeof parsed>) =>
    rebase(
      planSlides({ document, values: { f: "x" } }),
      shownTree(document.root, {})!,
      hiddenPaths(document.root, {}),
    )!.slides;

  test("a hidden cover leaves an empty slide, not the document title", () => {
    const [slide] = keptAfter(parsed([section("c", [], { ...cover, when: WHEN }), md("a1")]));
    expect(slide).toMatchObject({ titleArea: true, items: [] });
    expect(slide!.section).toBeUndefined();
    expect(slide!.template).toBeUndefined();
  });

  test("a section with every child hidden loses its title; a cover without children keeps it", () => {
    const slides = keptAfter(
      parsed([
        section("c", [], cover),
        section("s", [md("s1", { when: WHEN })]),
        section("g", [grid("gg", [md("g1", { when: WHEN })])]),
      ]),
    );
    expect(slides.map((slide) => slide.section?.block.id)).toEqual(["c", undefined, undefined]);
    expect(slides[0]!.titleArea).toBe(false);
  });
});

describe("the reader's slide after `when` moved the slides", () => {
  const document = parsed([
    section("x", [md("x1")], { when: WHEN }),
    section("y", [md("y1")], { when: WHEN }),
    section("b", [md("b1")]),
    section("c", [md("c1")]),
  ]);
  const all = planSlides({ document, values: { f: "x" } }).slides;
  const some = planSlides({ document, values: {} }).slides;
  const follow = (to: typeof all, from: typeof all, at: number) =>
    followTarget(to, Math.min(at, to.length - 1), at, undefined, undefined, { before: from, at });

  test("goes to the slide with the same first block, hidden or shown before it", () => {
    expect(follow(some, all, 2)).toBe(0);
    expect(follow(all, some, 1)).toBe(3);
  });

  test("takes the next surviving block when its own is hidden, else keeps the number", () => {
    expect(follow(some, all, 1)).toBe(0);
    expect(follow(all.slice(0, 2), all.slice(2), 0)).toBeUndefined();
  });

  test("a used switch wins", () => {
    const used = { path: "gone", asked: 1 };
    expect(followTarget(all, 1, 1, used, undefined, { before: some, at: 1 })).toBeUndefined();
  });
});
