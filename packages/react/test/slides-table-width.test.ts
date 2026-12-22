// The width of a table on a slide, in columns of the 12-column grid, from the document tree: the screen, the
// measuring stage and print all ask this, so they draw the same column widths.
import { describe, expect, test } from "bun:test";
import { parseDocument } from "@8sk-tty/distill-schema";
import { slideSpanOf } from "../src/slides/table-width.ts";

const half = { layout: { colSpan: 6 } };
const table = (extra: object = {}) => ({ id: "t", type: "table", dataset: "ds", ...extra });
let ids = 0;
const note = () => ({ id: `n${ids++}`, type: "markdown", props: { content: "x" } });
const box = (type: string, children: object[], extra: object = {}) => ({
  id: `b${ids++}`,
  type,
  children,
  ...extra,
});
const row = (children: object[]) => box("stack", children, { props: { direction: "horizontal" } });

function spanIn(root: object) {
  const document = parseDocument({
    version: "1",
    meta: { title: "t" },
    datasets: {
      ds: { type: "inline", columns: [{ key: "n", label: "N", type: "number" }], rows: [{ n: 1 }] },
    },
    root,
  });
  return slideSpanOf(document.root, "t", {});
}

describe("slideSpanOf", () => {
  test("a table in a grid takes its share of the grid", () => {
    expect(spanIn(box("grid", [table(half), note()]))).toBe(6);
  });

  test("a nested grid takes a share of a share", () => {
    expect(spanIn(box("grid", [box("grid", [table(half)], half), note()]))).toBe(3);
  });

  test("the columns of a horizontal stack are equal, not rounded; hidden blocks take none", () => {
    const hidden = { ...note(), visibility: ["dashboard"] };
    const others = [note(), note(), note(), note()];
    expect(spanIn(box("grid", [row([table(), ...others, hidden])]))).toBe(2.4);
  });

  test("a vertical stack passes its width on", () => {
    expect(spanIn(box("grid", [box("stack", [table(half)], half), note()]))).toBe(6);
  });

  test("a top-level section is opened across the slide, a nested one is not", () => {
    const section = () => box("section", [table(half)], half);
    expect(spanIn(box("grid", [section()]))).toBe(6);
    expect(spanIn(box("grid", [row([section(), note()])]))).toBe(3);
  });

  test("a table under a root switch", () => {
    expect(spanIn(box("switch", [table()]))).toBe(12);
  });

  test("a switch and its candidate that ask for different spans are left to the planner", () => {
    expect(spanIn(box("grid", [box("switch", [table(), note()], half)]))).toBeUndefined();
    expect(spanIn(box("grid", [box("switch", [table(half), note()], half)]))).toBe(6);
  });

  test("a template that sets widths itself leaves it to the planner", () => {
    for (const template of ["hero", "two-column"]) {
      const layout = { slides: { template } };
      const section = box("section", [table(), note()], { layout });
      expect(spanIn(box("grid", [section]))).toBeUndefined();
    }
  });

  test("a table that is not in the document", () => {
    expect(spanIn(box("grid", [note()]))).toBeUndefined();
  });
});
