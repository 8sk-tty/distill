// m5.md 3.2: the slide plan is built without the blocks `when` hides. What the deck fetches is compared
// with `getInitialQueries` in initial-queries-parity.test.tsx.
import { parseDocument } from "@8sk-tty/distill-schema";
import { describe, expect, test } from "bun:test";
import { planSlides } from "../src/slides/plan/index.ts";
import { grid, ids, md, section, table, type Raw } from "./slides-plan-helpers.ts";

const WHEN = [{ filter: "f", op: "set" }];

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
