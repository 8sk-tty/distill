// The runtime <style> naming the slide page (m4.md 3.6). Same security boundary as page-style.ts:
// only the escaped useId() value varies.
import { describe, expect, test } from "bun:test";
import { pageNames } from "../src/print/cover/page-style.ts";
import { slidePageName, slidePageStyle } from "../src/print/cover/slide-page-style.ts";

const HOSTILE_IDS = [
  ":r0:",
  "«r0»",
  "«R1H2»",
  "_r_0_",
  "a-b",
  ':r0:"} x {',
  "</style><script>alert(1)</script>",
  "x; size: 1px",
  "a\nb",
  "\\41 ",
  "/* x",
  "𠮷",
];

describe("slidePageName", () => {
  test.each(HOSTILE_IDS)("%s gives a CSS identifier", (id) => {
    expect(slidePageName(id)).toMatch(/^distill-slide-[A-Za-z0-9_]+$/);
  });

  test("different ids never give one name, and no name is a report page name", () => {
    const names = HOSTILE_IDS.map(slidePageName);
    expect(new Set(names).size).toBe(HOSTILE_IDS.length);
    for (const id of HOSTILE_IDS) {
      const report = pageNames(id);
      expect(names).not.toContain(report.body);
      expect(names).not.toContain(report.cover);
    }
  });
});

describe("slidePageStyle", () => {
  test.each(HOSTILE_IDS)("%s: the fixed rule and nothing else", (id) => {
    expect(slidePageStyle(id)).toBe(
      `@page ${slidePageName(id)} {\n  size: 1280px 720px !important;\n  margin: 0 !important;\n}\n`,
    );
  });
});
