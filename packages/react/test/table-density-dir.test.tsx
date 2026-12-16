// Density (row height), RTL (logical frozen offsets, <bdi> numbers) of the table block (m3.md 3.3, 3.4).
import { describe, expect, test } from "bun:test";
import { scrollerMaxHeightPx } from "../src/blocks/table/constants.ts";
import { ROW_HEIGHT_COMPACT_PX, ROW_HEIGHT_PX } from "../src/internal/constants.ts";
import { count, inline, ledger, print, ref, render } from "./table-harness.tsx";

describe("density: the row height", () => {
  test("compact is 0.8 × the comfortable height, rounded to a whole px", () => {
    expect(ROW_HEIGHT_PX).toBe(36);
    expect(ROW_HEIGHT_COMPACT_PX).toBe(29);
  });

  test("a plain table draws its rows at the density's height", () => {
    const comfortable = render(inline());
    const compact = render(inline(), undefined, { density: "compact" });
    expect(count(comfortable, new RegExp(`height:${ROW_HEIGHT_PX}px`, "g"))).toBe(ledger.length);
    expect(count(compact, new RegExp(`height:${ROW_HEIGHT_COMPACT_PX}px`, "g"))).toBe(
      ledger.length,
    );
    expect(compact).not.toContain(`height:${ROW_HEIGHT_PX}px`);
  });

  test("a virtual table's spacers, pending rows and scroller use the density's height", () => {
    const html = render(
      ref(ledger, { total: 100_000 }, () => ({ state: "pending" })),
      undefined,
      {
        density: "compact",
      },
    );
    expect(html).toContain(`height:${ROW_HEIGHT_COMPACT_PX}px`);
    expect(html).not.toContain(`height:${ROW_HEIGHT_PX}px`);
    // The bottom spacer covers every row that is not drawn: a multiple of the compact height.
    const spacer = /data-distill-spacer[^>]*><td[^>]*style="height:(\d+)px/.exec(html);
    expect(Number(spacer?.[1]) % ROW_HEIGHT_COMPACT_PX).toBe(0);
  });

  test("the loading skeleton is as tall as the scroller it stands in for, at the density's height", () => {
    const loading = ref([], { status: "loading", total: undefined });
    const comfortable = render(loading);
    const compact = render(loading, undefined, { density: "compact" });
    expect(comfortable).toContain(`height:${scrollerMaxHeightPx("comfortable")}px`);
    expect(compact).toContain(`height:${scrollerMaxHeightPx("compact")}px`);
    expect(compact).not.toContain(`height:${scrollerMaxHeightPx("comfortable")}px`);
  });

  test("print ignores the density", () => {
    const html = render(print(), undefined, { target: "print", density: "compact" });
    expect(html).toContain(`height:${ROW_HEIGHT_PX}px`);
    expect(html).not.toContain(`height:${ROW_HEIGHT_COMPACT_PX}px`);
  });
});

describe("RTL: numbers keep their direction, frozen columns follow the inline start", () => {
  test("a number cell is wrapped in a `dir=ltr` <bdi>; a text cell is not", () => {
    const html = render(inline(), undefined, { dir: "rtl" });
    expect(html).toContain('<bdi dir="ltr">$1,200</bdi>');
    expect(html).not.toContain('<bdi dir="ltr">North Plant');
  });

  test("frozen cells are offset with `inset-inline-start`, never `left`", () => {
    const html = render(inline(), { frozenColumns: 2 });
    expect(html).toContain("inset-inline-start:0");
    expect(html).toContain("inset-inline-start:120");
    expect(html).not.toMatch(/style="[^"]*(?<![-\w])left:/);
    expect(html).not.toContain("scroll-padding-left");
    expect(html).toContain("scroll-padding-inline-start:240px");
  });

  test("the focus class that cancels the padding is the logical one", () => {
    const html = render(inline(), { frozenColumns: 1 });
    expect(html).toContain("scroll-ps-0!");
    expect(html).not.toContain("scroll-pl-0!");
  });
});
