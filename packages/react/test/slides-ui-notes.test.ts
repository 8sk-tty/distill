import { describe, expect, test } from "bun:test";
import { planSlides } from "../src/slides/plan/index.ts";
import { slideNotes } from "../src/slides/ui/notes.ts";
import { grid, idOf, md, parse, section, switchOf } from "./slides-plan-helpers.ts";

const insight = (id: string, extra: object = {}) => ({
  id,
  type: "insight",
  props: { summary: id, highlights: [{ text: "good" }], concerns: null, ...extra },
});

function collect(children: Parameters<typeof parse>[0], selection = {}) {
  const document = parse(children);
  const plan = planSlides({ document, selection, measure: { block: () => undefined } });
  return plan.slides.map((slide) => {
    const found = slideNotes(document.root, slide, selection);
    return {
      paragraphs: found.paragraphs.map((p) => p.text),
      insights: found.insights.map(idOf),
    };
  });
}

describe("slideNotes", () => {
  test("reads the notes of a cover that has nothing under its title", () => {
    const [cover] = collect([
      section("c", [], {
        layout: { slides: { template: "cover" } },
        props: { notes: "Welcome everyone" },
      }),
      section("b", [md("m1")]),
    ]);
    expect(cover).toEqual({ paragraphs: ["Welcome everyone"], insights: [] });
  });

  test("takes the sections of the slide, outer first, and splits on a line feed", () => {
    const [first, second] = collect([
      section(
        "a",
        [
          md("m1"),
          section("nested", [insight("i1")], { props: { notes: "inner" } }),
          insight("i2"),
        ],
        { props: { notes: "one\ntwo still two\n\nthree" } },
      ),
      section("b", [md("m2")]),
    ]);
    expect(first).toEqual({
      paragraphs: ["one", "two still two", "three", "inner"],
      insights: ["i1", "i2"],
    });
    expect(second).toEqual({ paragraphs: [], insights: [] });
  });

  test("follows the selected candidate of a switch", () => {
    const children = [
      section("a", [
        switchOf("sw", [
          grid("g1", [section("x", [insight("i1")], { props: { notes: "first" } })]),
          grid("g2", [section("y", [insight("i2")], { props: { notes: "second" } })]),
        ]),
      ]),
    ];
    expect(collect(children)[0]).toEqual({ paragraphs: ["first"], insights: ["i1"] });
    expect(collect(children, { sw: "g2" })[0]).toEqual({
      paragraphs: ["second"],
      insights: ["i2"],
    });
  });
});
