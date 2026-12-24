// `--distill-row-height` (design v1/m8.md 3.7): how a computed value becomes a row height, what follows it,
// and what print keeps. The measured behaviour in a browser is e2e/tests/m8-row-height.spec.ts.
import { describe, expect, test } from "bun:test";
import { scrollerMaxHeightPx, skeletonHeightPx } from "../src/blocks/table/constants.ts";
import { visibleRowCount, windowRows } from "../src/blocks/table/logic.ts";
import { parseRowHeight } from "../src/blocks/table/row-height.tsx";
import { ROW_HEIGHT_PX } from "../src/internal/constants.ts";
import { print, ref, render } from "./table-harness.tsx";

const columns = [{ key: "region", label: "Region", type: "string" as const }];
const PROBE = "height:var(--distill-row-height)";

describe("the computed value of --distill-row-height", () => {
  test("a length in px is rounded to a whole pixel", () => {
    expect(parseRowHeight("44px")).toBe(44);
    expect(parseRowHeight("44.4px")).toBe(44);
    expect(parseRowHeight("44.5px")).toBe(45);
  });

  test("it is kept between 28 and 80", () => {
    expect(parseRowHeight("28px")).toBe(28);
    expect(parseRowHeight("27px")).toBe(28);
    expect(parseRowHeight("80px")).toBe(80);
    expect(parseRowHeight("200px")).toBe(80);
  });

  test("what cannot be read counts as not set", () => {
    for (const value of ["", "auto", "50%", "calc(50% + 20px)", "0px", "-10px", "abc", "44"])
      expect(parseRowHeight(value)).toBeUndefined();
  });
});

describe("the sizes follow the row height", () => {
  test("visibleRowCount counts rows of the given height", () => {
    expect(visibleRowCount(360, 60)).toBe(6);
    expect(visibleRowCount(360)).toBe(360 / ROW_HEIGHT_PX);
  });

  test("windowRows sizes its spacers from the given height", () => {
    const w = windowRows({ scrollTop: 600, viewportHeight: 600, total: 1000, rowHeight: 60 });
    expect(w.paddingTop).toBe(w.start * 60);
    expect(w.paddingBottom).toBe((1000 - w.end) * 60);
    expect(w.start).toBeLessThanOrEqual(10);
    expect(w.end).toBeGreaterThanOrEqual(20);
  });

  test("the scroll region is the header and 10 rows, the skeleton the header and 5", () => {
    expect(scrollerMaxHeightPx(60)).toBe(44 + 600);
    expect(skeletonHeightPx(60)).toBe(44 + 300);
  });
});

describe("where the value is read", () => {
  test("a screen table holds one probe, hidden from assistive technology, while loading and after", () => {
    for (const data of [
      ref(columns, { status: "loading", total: undefined }),
      ref(columns, { total: 100 }),
    ]) {
      const html = render(data);
      expect(html.split(PROBE).length).toBe(2);
      expect(html).toMatch(/aria-hidden="true" style="display:block;position:relative;height:0/);
    }
  });

  test("print holds no probe and keeps the fixed row height", () => {
    const html = render(print(), undefined, { target: "print" });
    expect(html).not.toContain("--distill-row-height");
    expect(html).toContain(`height:${ROW_HEIGHT_PX}px`);
  });
});
