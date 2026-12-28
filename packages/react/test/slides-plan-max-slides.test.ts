// `limits.maxSlides` in the planner (m10-rc3.md 2.3): it stops inside planning, at the first slides.
import { describe, expect, test } from "bun:test";
import { planSlides } from "../src/slides/plan/index.ts";
import {
  codes,
  ids,
  md,
  pageBreak,
  parse,
  parts,
  plan,
  section,
  table,
} from "./slides-plan-helpers.ts";

const sections = (count: number) =>
  Array.from({ length: count }, (_, i) => section(`s${i}`, [md(`m${i}`)]));

const facts = (rows: number) => () => ({ rows, omitted: 0, filtered: false });

describe("maxSlides", () => {
  test("a deck exactly at the limit is whole and says nothing", () => {
    const result = plan(sections(3), { maxSlides: 3 });
    expect(ids(result)).toEqual([["m0"], ["m1"], ["m2"]]);
    expect(result.truncated).toBeUndefined();
    expect(codes(result)).toEqual([]);
  });

  test("one slide over: the first slides only, reported once", () => {
    const result = plan(sections(6), { maxSlides: 2 });
    expect(ids(result)).toEqual([["m0"], ["m1"]]);
    expect(result.truncated).toBe(true);
    expect(codes(result)).toEqual(["slides_limit_exceeded:root"]);
  });

  test("a table cut midway counts only the parts that are shown", () => {
    const result = plan([section("s", [table("t")]), section("after", [md("a")])], {
      tables: facts(400),
      maxSlides: 3,
    });
    expect(parts(result)).toEqual(["1/3", "2/3", "3/3"]);
    expect(result.slides.at(-1)!.items[0]!.table!.last).toBe(false);
    expect(codes(result)).toEqual(["slides_limit_exceeded:root"]);
  });

  test("a section that is not reached reports no ignored template", () => {
    const ignored = { layout: { slides: { template: "kpi-chart" } } };
    const result = plan(
      [section("a", [md("x")], ignored), section("b", [md("y")]), section("c", [md("z")], ignored)],
      { maxSlides: 2 },
    );
    expect(codes(result)).toEqual(["slide_template_ignored:a", "slides_limit_exceeded:root"]);
  });

  test("blocks past the limit are not laid out", () => {
    const measured = new Set<string>();
    const measure = {
      block: (node: { status: string; block?: { id: string } }) => {
        measured.add(node.block!.id);
        return undefined;
      },
    };
    const broken = Array.from({ length: 50 }, (_, i) => [md(`p${i}`), pageBreak(`b${i}`)]).flat();
    planSlides({
      document: parse([section("first", broken), ...sections(50)]),
      measure,
      maxSlides: 2,
    });
    expect([...measured]).toEqual(["p0", "p1", "p2"]);
  });
});
