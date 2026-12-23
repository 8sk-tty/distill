// m5.md 3.2: the slide plan is built without the blocks `when` hides. What the deck fetches is compared
// with `getInitialQueries` in initial-queries-parity.test.tsx.
import { parseDocument } from "@8sk-tty/distill-schema";
import { describe, expect, test } from "bun:test";
import { resolveRefs } from "../src/blocks/insight/refs.ts";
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
