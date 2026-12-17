// The PDF reader's width table (e2e/fixtures/pdf.ts parseCidWidths) is what the box check trusts for the right edge of
// a run, so its fallbacks are pinned here with hand-built font dictionaries (PDF 32000-1, 9.7.4.3). No page is
// opened: this is plain Node code (the Playwright runner is only the harness, as for the other fixture checks).
import { expect, test } from "@playwright/test";
import { parseCidWidths } from "../fixtures/pdf.ts";

test.describe("parseCidWidths", () => {
  test("a /W array: listed codes use it, the others use /DW", () => {
    const em = parseCidWidths("<< /Type /Font /DW 500 /W [ 3 [ 250 300 ] 10 12 800 ] >>")!;
    expect([em(3), em(4), em(10), em(12), em(99)]).toEqual([0.25, 0.3, 0.8, 0.8, 0.5]);
  });

  test("/W[ with no space is inline too", () => {
    const em = parseCidWidths("<< /Type /Font /DW 500 /W[3[250]] >>")!;
    expect([em(3), em(4)]).toEqual([0.25, 0.5]);
  });

  test("no /W key at all: every glyph is /DW wide, or 1000 when /DW is missing too", () => {
    const withDw = parseCidWidths("<< /Type /Font /Subtype /CIDFontType2 /DW 600 >>")!;
    expect([withDw(1), withDw(500)]).toEqual([0.6, 0.6]);
    const neither = parseCidWidths("<< /Type /Font /Subtype /CIDFontType2 >>")!;
    expect([neither(1), neither(500)]).toEqual([1, 1]);
  });

  test("/W2 (vertical metrics) and /DW are not mistaken for /W", () => {
    const em = parseCidWidths("<< /DW 700 /W2 [ 1 [ 100 ] ] >>")!;
    expect([em(1), em(2)]).toEqual([0.7, 0.7]);
  });

  test("/DW2 (vertical default metrics) is not mistaken for /DW", () => {
    const withBoth = parseCidWidths("<< /DW2 [ 880 -1000 ] /DW 600 /W [ 3 [ 250 ] ] >>")!;
    expect([withBoth(3), withBoth(4)]).toEqual([0.25, 0.6]);
    // A font with /DW2 and no /DW: the horizontal default is still 1000, not the 880 of /DW2.
    const only = parseCidWidths("<< /DW2 [ 880 -1000 ] /W [ 3 [ 250 ] ] >>")!;
    expect([only(3), only(4)]).toEqual([0.25, 1]);
  });

  test("an indirect /W cannot be read: null, so the font counts as zero wide", () => {
    expect(parseCidWidths("<< /Type /Font /DW 600 /W 12 0 R >>")).toBeNull();
  });

  test("an indirect /DW cannot be read either: null, it is not the object number 12", () => {
    expect(parseCidWidths("<< /Type /Font /DW 12 0 R /W [ 3 [ 250 ] ] >>")).toBeNull();
    expect(parseCidWidths("<< /Type /Font /DW 12 0 R >>")).toBeNull();
    // A direct /DW followed by another number-looking token is still direct.
    const em = parseCidWidths("<< /DW 600 /Other 1 0 R >>")!;
    expect(em(1)).toBe(0.6);
  });
});
