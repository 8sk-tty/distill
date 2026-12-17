// Density and direction (design m3.md 3.3 / 3.4; T1). What the logic tests can see without a browser:
//   - the root's data-ds-density / dir attributes, and print ignoring density;
//   - the row height numbers (compact = 0.8 x, whole px) the virtual scroller reads;
//   - the shared UI keeps its 44px targets in every density, uses `dir="auto"` for text that is data, and
//     flips the tab arrow keys in a right-to-left list.
// The pictures (a 29px row, 44px boxes at 390px, a mirrored layout) are in e2e/tests/{rtl,mobile/targets}.spec.ts.
import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  MIN_TOUCH_TARGET_PX,
  ROW_HEIGHT_COMPACT_PX,
  ROW_HEIGHT_PX,
  rowHeightPx,
} from "../src/internal/constants.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import { resolveDir } from "../src/renderer/root.ts";
import { nextChoiceIndex } from "../src/ui/choice-keys.ts";
import { Fallback, Select, Tabs } from "../src/ui/index.tsx";

const html = (node: React.ReactElement) => renderToStaticMarkup(node);
const noop = () => {};
const document = {
  version: "1",
  meta: { title: "t" },
  datasets: {},
  root: { id: "root", type: "grid", children: [] },
};

describe("density: root attribute and row height", () => {
  test("comfortable is the default; compact is written as it is", () => {
    expect(html(createElement(DistillRenderer, { document }))).toContain(
      'data-ds-density="comfortable"',
    );
    expect(html(createElement(DistillRenderer, { document, density: "compact" }))).toContain(
      'data-ds-density="compact"',
    );
  });

  test("print ignores density: the print tree is always comfortable", () => {
    const out = html(
      createElement(DistillRenderer, { document, density: "compact", target: "print" }),
    );
    expect(out).toContain('data-ds-density="comfortable"');
    expect(out).not.toContain('data-ds-density="compact"');
  });

  test("compact row height is 0.8 x the comfortable one, rounded to a whole px (36 -> 29)", () => {
    expect(ROW_HEIGHT_PX).toBe(36);
    expect(ROW_HEIGHT_COMPACT_PX).toBe(29);
    expect(ROW_HEIGHT_COMPACT_PX).toBe(Math.round(ROW_HEIGHT_PX * 0.8));
    expect(Number.isInteger(ROW_HEIGHT_COMPACT_PX)).toBe(true);
    expect(rowHeightPx("comfortable")).toBe(36);
    expect(rowHeightPx("compact")).toBe(29);
  });
});

describe("direction: the root", () => {
  test("dir is written on the root; the default is ltr", () => {
    expect(html(createElement(DistillRenderer, { document }))).toContain('dir="ltr"');
    expect(html(createElement(DistillRenderer, { document, dir: "rtl" }))).toContain('dir="rtl"');
  });

  test("auto follows the locale; the print tree keeps the same dir", () => {
    expect(resolveDir("auto", "ar")).toBe("rtl");
    expect(resolveDir("auto", "he-IL")).toBe("rtl");
    expect(resolveDir("auto", "ja")).toBe("ltr");
    const out = html(
      createElement(DistillRenderer, { document, dir: "auto", locale: "fa", target: "print" }),
    );
    expect(out).toContain('dir="rtl"');
  });
});

describe("shared UI: text that is data carries dir=auto", () => {
  // Card (title, description) is not here on purpose: its markup is pinned by inline snapshots in
  // blocks-table-total.test.tsx (T4's file). Adding dir="auto" to it is a request to the parent (report).

  test("Fallback title and message (block title, resolver error text) isolate their own direction", () => {
    const out = html(<Fallback kind="data-error" title="جدول" message="Failed: 500" />);
    expect(out).toMatch(/<strong [^>]*dir="auto"[^>]*>جدول/);
    expect(out).toMatch(/<span [^>]*dir="auto"[^>]*>Failed: 500/);
  });

  test("a tab label (block title) isolates its own direction", () => {
    const out = html(
      <Tabs
        label="views"
        items={[
          { id: "a", label: "نظرة عامة" },
          { id: "b", label: "Detail" },
        ]}
        value="a"
        onChange={noop}
      />,
    );
    expect(out.match(/<button [^>]*role="tab"[^>]*dir="auto"/g)?.length).toBe(2);
  });
});

describe("shared UI: 44px targets in every density", () => {
  test("tabs, select and the retry button have a 44px minimum box that no density class changes", () => {
    const px = `min-h-[${MIN_TOUCH_TARGET_PX}px]`;
    const tabs = html(
      <Tabs label="v" items={[{ id: "a", label: "A" }]} value="a" onChange={noop} />,
    );
    const select = html(
      <Select label="v" items={[{ id: "a", label: "A" }]} value="a" onChange={noop} />,
    );
    const retry = html(<Fallback kind="data-error" message="x" onRetry={noop} />);
    for (const out of [tabs, select, retry]) {
      expect(out).toContain(px);
      expect(out).toContain(`min-w-[${MIN_TOUCH_TARGET_PX}px]`);
      // the box is fixed by a utility class, not by a density variable
      expect(out).not.toContain("--ds-row-height");
      expect(out).not.toContain("--ds-space-unit");
    }
  });
});

describe("tab keys in a right-to-left list", () => {
  test("ltr (the default): ArrowRight is next, ArrowLeft is previous", () => {
    expect(nextChoiceIndex("ArrowRight", 0, 3)).toBe(1);
    expect(nextChoiceIndex("ArrowLeft", 1, 3)).toBe(0);
    expect(nextChoiceIndex("ArrowRight", 0, 3, "ltr")).toBe(1);
  });

  test("rtl: the first tab is on the right, so ArrowLeft is next and ArrowRight is previous (both wrap)", () => {
    expect(nextChoiceIndex("ArrowLeft", 0, 3, "rtl")).toBe(1);
    expect(nextChoiceIndex("ArrowLeft", 2, 3, "rtl")).toBe(0);
    expect(nextChoiceIndex("ArrowRight", 1, 3, "rtl")).toBe(0);
    expect(nextChoiceIndex("ArrowRight", 0, 3, "rtl")).toBe(2);
  });

  test("rtl: Home / End and the other keys are unchanged", () => {
    expect(nextChoiceIndex("Home", 2, 3, "rtl")).toBe(0);
    expect(nextChoiceIndex("End", 0, 3, "rtl")).toBe(2);
    expect(nextChoiceIndex("ArrowDown", 0, 3, "rtl")).toBeNull();
  });
});
