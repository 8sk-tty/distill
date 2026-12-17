// Conditional formats of the table block (m3.md 3.11), as drawn: tone cells, tone rows, data bars, in print too.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { inline, ledger, print, ref, render, rowsOf, textOf } from "./table-harness.tsx";

const late = {
  column: "status",
  when: { op: "eq", value: "late" },
  tone: "negative",
} as const;
const bodyRows = (html: string) => rowsOf(html).filter((r) => !r.includes('scope="col"'));
const cellsOf = (row: string) => row.match(/<td\b[\s\S]*?<\/td>/g) ?? [];

describe("tone", () => {
  test("a matching cell gets its tone token as background and text colour; the text stays", () => {
    const html = render(inline(), { conditionalFormats: [late] });
    const lateRows = bodyRows(html).filter((r) => textOf(r).includes("late"));
    expect(lateRows).toHaveLength(2);
    for (const row of lateRows) {
      const cell = cellsOf(row).find((c) => textOf(c) === "late")!;
      expect(cell).toContain('data-distill-tone="negative"');
      expect(cell).toContain("ds:bg-(--ds-tone-danger-bg)!");
      expect(cell).toContain("ds:text-(--ds-tone-danger-fg)!");
      // only that cell
      expect(cellsOf(row).filter((c) => c.includes("data-distill-tone"))).toHaveLength(1);
    }
    expect(html).not.toContain("--ds-tone-success");
  });

  test("each tone maps to its own token pair", () => {
    const rule = (tone: string) =>
      render(inline(), {
        conditionalFormats: [{ column: "sales", when: { op: "gt", value: 0 }, tone }],
      });
    expect(rule("positive")).toContain("--ds-tone-success-bg");
    expect(rule("negative")).toContain("--ds-tone-danger-bg");
    expect(rule("warning")).toContain("--ds-tone-warning-bg");
    expect(rule("neutral")).toContain("--ds-tone-neutral-bg");
    expect(rule("emphasis")).toContain("--ds-tone-emphasis-bg");
  });

  test("a row rule tones every cell of the row; a cell rule overrides it in its own cell", () => {
    const html = render(inline(), {
      conditionalFormats: [
        { ...late, target: "row" },
        { column: "sales", when: { op: "lt", value: 500 }, tone: "warning" },
      ],
    });
    const row = bodyRows(html).find((r) => r.includes("South Plant"))!; // late, sales 800
    expect(cellsOf(row).every((c) => c.includes('data-distill-tone="negative"'))).toBe(true);
    const other = bodyRows(html).find((r) => r.includes("Hill"))!; // late, sales 400
    const tones = cellsOf(other).map((c) => /data-distill-tone="(\w+)"/.exec(c)?.[1]);
    expect(tones).toEqual(["negative", "negative", "warning", "negative", "negative"]);
  });

  test("a frozen cell is toned too (the important marker beats the frozen background)", () => {
    const html = render(inline(), {
      frozenColumns: 1,
      conditionalFormats: [
        { column: "region", when: { op: "eq", value: "east" }, tone: "emphasis", target: "row" },
      ],
    });
    const row = bodyRows(html)[0]!;
    expect(cellsOf(row)[0]).toContain("data-distill-frozen");
    expect(cellsOf(row)[0]).toContain("ds:bg-(--ds-tone-emphasis-bg)!");
  });

  test("ref rows are formatted as they load; a pending row is not", () => {
    const html = render(
      ref(ledger, {}, (i) =>
        i === 1 ? { state: "pending" } : { state: "loaded", row: ledger[i]! },
      ),
      { conditionalFormats: [late] },
    );
    // row 1 is the late one but is not loaded: no tone anywhere on it
    expect(html.match(/data-distill-tone/g)?.length ?? 0).toBe(1); // row 5 only
  });

  test("no rule, no marker", () => {
    expect(render(inline())).not.toContain("data-distill-tone");
    expect(render(inline())).not.toContain("data-distill-bar");
  });
});

describe("data bar", () => {
  const bar = {
    column: "sales",
    when: { op: "gte", value: 0 },
    style: "bar",
    max: 1200,
  } as const;

  test("the bar's length is (value - min) / (max - min); the number stays as text", () => {
    const html = render(inline(), { conditionalFormats: [bar] });
    const row = bodyRows(html).find((r) => r.includes("South Plant"))!; // sales 800 of 1200
    const cell = cellsOf(row).find((c) => c.includes("data-distill-bar"))!;
    expect(cell).toMatch(/inline-size:66\.6\d*%/);
    expect(textOf(cell)).toBe("$800");
    // decoration only
    expect(cell).toMatch(/<span[^>]*aria-hidden="true"[^>]*data-distill-bar/);
  });

  test("a cell uses its first matching rule only: a bar first draws no tone, a tone first draws no bar", () => {
    const tone = { column: "sales", when: { op: "lt", value: 1000 }, tone: "negative" } as const;
    const salesCell = (html: string) =>
      cellsOf(bodyRows(html).find((r) => r.includes("South Plant"))!).find((c) =>
        c.includes("$800"),
      )!;
    const barFirst = salesCell(render(inline(), { conditionalFormats: [bar, tone] }));
    expect(barFirst).toContain("data-distill-bar");
    expect(barFirst).not.toContain("data-distill-tone");
    const toneFirst = salesCell(render(inline(), { conditionalFormats: [tone, bar] }));
    expect(toneFirst).toContain('data-distill-tone="negative"');
    expect(toneFirst).not.toContain("data-distill-bar");
  });

  test("a value above max fills the cell; a value of 0 draws a zero-length bar", () => {
    const html = render(
      inline([
        { ...ledger[0]!, sales: 5000 },
        { ...ledger[1]!, sales: 0 },
      ]),
      {
        conditionalFormats: [bar],
      },
    );
    expect(html).toContain("inline-size:100%");
    expect(html).toContain("inline-size:0%");
  });

  test("min comes from the JSON", () => {
    const html = render(inline([{ ...ledger[0]!, sales: 150 }]), {
      conditionalFormats: [{ ...bar, min: 100, max: 200 }],
    });
    expect(html).toContain("inline-size:50%");
  });

  test("the bar is drawn from the inline start (RTL follows the writing direction)", () => {
    const html = render(inline(), { conditionalFormats: [bar] }, { dir: "rtl" });
    expect(html).toContain("inset-inline-start:0");
    expect(html).not.toMatch(/\bleft:/);
  });
});

describe("print", () => {
  test("tone and bar are drawn in print, text included", () => {
    const html = render(
      print(),
      {
        conditionalFormats: [
          late,
          { column: "sales", when: { op: "gte", value: 0 }, style: "bar", max: 1200 },
        ],
      },
      { target: "print" },
    );
    expect(html).toContain('data-distill-tone="negative"');
    expect(html).toContain("data-distill-bar");
    expect(textOf(html)).toContain("late");
    expect(textOf(html)).toContain("$1,200");
  });

  test("the print stylesheet keeps the colours when printing", () => {
    const css = readFileSync(new URL("../src/styles/print/table.css", import.meta.url), "utf8");
    expect(css).toMatch(/\[data-distill-tone\][\s\S]*print-color-adjust:\s*exact/);
    expect(css).toMatch(/\[data-distill-bar\][\s\S]*print-color-adjust:\s*exact/);
  });
});
