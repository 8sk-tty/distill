import { describe, expect, test } from "bun:test";
import { MARKDOWN_MAX_CODE_POINTS, markdownCells } from "../src/markdown-cells.ts";

const row = (cells: number) => `|${"a|".repeat(cells)}`;
const rule = (cells: number) => `|${"-|".repeat(cells)}`;

describe("markdownCells", () => {
  test("text without a table or a reference counts nothing", () => {
    expect(markdownCells("")).toBe(0);
    expect(markdownCells("a **b**\n\n- c\n- d [e](https://example.com)")).toBe(0);
  });

  test("a table counts its columns once per row, with the header", () => {
    expect(markdownCells([row(3), rule(3), row(3), row(3)].join("\n"))).toBe(9);
  });

  test("a row that wrote one cell counts every column", () => {
    expect(markdownCells([row(50), rule(50), "|a", "|a"].join("\n"))).toBe(150);
  });

  test("a blank line ends a table, inside a block quote too", () => {
    const table = [row(2), rule(2), row(2)];
    expect(markdownCells([...table, "", "text", "text"].join("\n"))).toBe(4);
    expect(markdownCells(["> |a|b|", "> |-|-|", ">", "> text"].join("\n"))).toBe(2);
  });

  test("line ends of every kind read alike", () => {
    const lines = [row(4), rule(4), "|a", "", "text"];
    for (const end of ["\n", "\r\n", "\r"]) expect(markdownCells(lines.join(end))).toBe(8);
  });

  test("references count one cell per 100 characters they repeat", () => {
    const address = `https://example.com/${"p".repeat(979)}`;
    // " " + 999 characters, for the label of the definition and three references.
    expect(markdownCells(`[a] [a] [a]\n\n[a]: ${address}`)).toBe(40);
  });

  test("a list of definitions counts its longest one, not the whole list", () => {
    const list = Array.from({ length: 100 }, (_, n) => `[${n}]: https://example.com/${n}`);
    expect(markdownCells(list.join("\n"))).toBeLessThan(100);
  });

  test("the title of a definition counts, over lines too", () => {
    expect(markdownCells(`[a]\n\n[a]: b "${"t\n".repeat(500)}"`)).toBeGreaterThanOrEqual(20);
  });

  test("one text counts for at most 10,000 cells, and as many for its addresses", () => {
    const table = [row(500), rule(500), ...Array.from({ length: 500 }, () => "|")].join("\n");
    const links = `${"[a]".repeat(2_000)}\n\n[a]: ${"b".repeat(9_000)}`;
    expect(markdownCells(table)).toBe(10_000);
    expect(markdownCells(links)).toBe(10_000);
    expect(markdownCells(`${table}\n\n${links}`)).toBe(20_000);
  });

  test("footnotes, inline links and task boxes repeat no address", () => {
    const note = "あ".repeat(2_000);
    const links = "[x](https://example.com/a?b=c#d) ".repeat(100);
    expect(markdownCells(`${links}\n\n[^1]\n\n[^1]: ${note}`)).toBe(0);
    expect(markdownCells(`${"[^1] ".repeat(100)}\n\n[^1]: ${note}`)).toBe(0);
    // One reference among them: its address, 200 characters with the space before it.
    const address = "b".repeat(199);
    const boxes = "- [ ] task\n".repeat(100);
    expect(markdownCells(`${boxes}\n${links}[^1] [a]\n\n[^1]: ${note}\n\n[a]: ${address}`)).toBe(4);
  });

  test("what only looks like a footnote or an inline link still counts", () => {
    const address = "b".repeat(899);
    // A label with a space is no footnote.
    expect(markdownCells(`[^a b]\n\n[^a b]: ${address}`)).toBeGreaterThanOrEqual(9);
    // The link text of a reference, and an address with a space in it.
    expect(markdownCells(`[^1][a](b)\n\n[a]: ${address}`)).toBeGreaterThanOrEqual(9);
    expect(markdownCells(`[a](b c)\n\n[a]: ${address}`)).toBeGreaterThanOrEqual(9);
  });

  test("a text too long to be parsed draws no table: the limit is in code points", () => {
    const table = `${row(2)}\n${rule(2)}\n\n`;
    const rest = MARKDOWN_MAX_CODE_POINTS - table.length;
    for (const char of ["a", "😀"]) {
      expect(markdownCells(table + char.repeat(rest))).toBe(2);
      expect(markdownCells(table + char.repeat(rest + 1))).toBe(0);
    }
  });

  test("stays quick on text made to be read again and again", () => {
    const shapes = [
      "]:",
      "]:<",
      ']:a "',
      "]:a (",
      "]:\n",
      "]:\\",
      "]: ",
      "[a]: b\n",
      "|-",
      "-",
      ">",
      "[",
      "]:<a ]:b ",
      "[^a",
      "[^1]: ",
      "[ ",
      "[a](b",
      "[a](b)",
    ];
    const start = performance.now();
    for (const shape of shapes)
      markdownCells(shape.repeat(MARKDOWN_MAX_CODE_POINTS / shape.length));
    // A few ms each; quadratic work on one of them would take seconds.
    expect(performance.now() - start).toBeLessThan(2_000);
  });
});
