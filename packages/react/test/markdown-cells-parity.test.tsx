/**
 * The schema package estimates the cells of a markdown text without a parser. Here the estimate is
 * compared with the tree the renderer's parser makes: it may be above, never below.
 */
import { expect, test } from "bun:test";
import { MARKDOWN_MAX_CODE_POINTS, markdownCells } from "@8sk-tty/distill-schema/internal";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { tooHeavyToParse } from "../src/blocks/markdown/limits.ts";

interface Node {
  type: string;
  children?: Node[];
  align?: unknown[] | null;
  url?: string;
  title?: string | null;
}

function drawn(text: string) {
  let cells = 0;
  let references = 0;
  let longest = 0;
  const walk = (node: Node): void => {
    if (node.type === "table") cells += (node.align?.length ?? 0) * (node.children?.length ?? 0);
    if (node.type === "linkReference" || node.type === "imageReference") references += 1;
    if (node.type === "definition")
      longest = Math.max(longest, (node.url?.length ?? 0) + (node.title?.length ?? 0));
    for (const child of node.children ?? []) walk(child);
  };
  const plugin = () => (tree: unknown) => walk(tree as Node);
  renderToStaticMarkup(<Markdown remarkPlugins={[remarkGfm, plugin]}>{text}</Markdown>);
  return { cells, repeated: references * longest };
}

/** What the text draws, in the unit of the estimate. */
const actual = ({ cells, repeated }: ReturnType<typeof drawn>) =>
  Math.min(cells, 10_000) + Math.min(Math.ceil(repeated / 100), 10_000);

const long = "x".repeat(900);
const SHAPES = [
  "| a | b |\n|---|:-:|\n| 1 |\n| 1 | 2 | 3 |",
  "a | b\n- | -\n1\n2",
  "a\n:-\nb",
  "| a |\n| - |\n| b |",
  "- | a | b |\n  | - | - |\n  | 1 |\n- c",
  "> | a | b |\n> | - | - |\n> | 1 |\nlazy",
  "> - | a | b |\n>   |-|-|\n>   |1|",
  "1. > | a | b |\n   > |-|-|\n   > |1|",
  "[^1]\n\n[^1]:\n    | a | b |\n    |-|-|\n    |1|",
  "| a | b |\n|-|-|\n| 1 |\n| c |\n|-|\n| 2 |",
  "text\n| a | b |\n|-|-|\n|1|\n\u00a0\n|2|",
  "| a \\| b | c |\n|-|-|\n|1|",
  "\uFEFF| a | b |\n|-|-|\n|1|",
  "| a | b |\r\n|-|-|\r\n|1|\r\n|2|",
  "| a | b |\r|-|-|\r|1|\r|2|",
  "| a | b |\n\t \n|-|-|",
  `[a] [a] ![a]\n\n[a]: ${long}`,
  `[a][] [b][a]\n\n[a]: <${long} ${long}>`,
  `[a]\n\n[a]: <${long}\\>${long} ${long}>`,
  `[a]\n\n[a]: b "${long} \\" ${long}"`,
  `[a]\n\n[a]:\nb\n'${long}\n${long}'`,
  `[a]\n\n[a]: b (${long} ${long})`,
  `[a]\n\n[a]: ${">".repeat(900)} "${long} ${long}"`,
  `[a]\n\n> [a]:\n> ${long}\n> "${long}\n> ${long}"`,
  `- [a]\n\n  [a]:\n  <${long}>\n  "${long}"`,
  `[a]\n\n[a]: <> "${long} ${long}"`,
  `[a]\n\n[a]: \u00a0${long}\u00a0${long}`,
  `[^a b]\n\n[^a b]: ${long}`,
  // Many of each: the bracket of the definition itself counts too, and would hide a missed one.
  `${"[^1][a](b) ".repeat(50)}\n\n[a]: ${long}`,
  `${"[ ][a](b) ".repeat(50)}\n\n[a]: ${long}`,
  `${"[a](b c) ".repeat(50)}\n\n[a]: ${long}`,
  `${"| [a](b|c) |\n|-|-|\n\n".repeat(50)}[a]: ${long}`,
  `${"[^1] ".repeat(50)}\n\n[ ^1]: ${long}`,
  `${"[^1] ".repeat(50)}\n\n[a]: b\n    [^1]: ${long}`,
  `[^1]\n\n[^1]: [a]: ${long}\n\n[a]`,
];

test("the shapes that draw a table or repeat an address are drawn, and not underestimated", () => {
  for (const shape of SHAPES)
    expect({ shape, enough: markdownCells(shape) >= actual(drawn(shape)) }).toEqual({
      shape,
      enough: true,
    });
  // Guards the comparison: nearly all of them do draw something.
  expect(SHAPES.filter((shape) => actual(drawn(shape)) > 0).length).toBeGreaterThanOrEqual(22);
});

const PIECES = [
  ..."|-:><\\\"'()[] \t",
  "\n",
  "\n",
  "\n",
  "\r",
  "\r\n",
  "a",
  "|a|b|",
  "|-|-|",
  "\n|-|-|\n",
  "|a|b|\n|-|-|\n",
  "- ",
  "1. ",
  "> ",
  "\n> ",
  "    ",
  "\n\n",
  "[a]",
  "[a]: ",
  "\n\n[a]: ",
  "[a]:\n",
  "[^1]: ",
  "[^1]",
  "[^a b]",
  "\n\n[^a b]: ",
  "[a](b)",
  "](b)",
  "[ ]",
  "`",
  "!",
  "```\n",
  "<!--",
  "&amp;",
  long,
];

test("random text is never underestimated", () => {
  // A fixed sequence, so that a failure repeats.
  let seed = 20261230;
  const next = (below: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * below);
  };
  let drawing = 0;
  for (let run = 0; run < 6_000; run += 1) {
    const text = Array.from({ length: 4 + next(20) }, () => PIECES[next(PIECES.length)]).join("");
    const least = actual(drawn(text));
    if (least > 0) drawing += 1;
    expect({ text, enough: markdownCells(text) >= least }).toEqual({ text, enough: true });
  }
  expect(drawing).toBeGreaterThan(300);
});

test("a text is counted exactly as long as the renderer still parses it", () => {
  const table = "|a|b|\n|-|-|\n";
  // Two UTF-16 units per code point: the longest string within the renderer's limit.
  const pairs = "😀".repeat(MARKDOWN_MAX_CODE_POINTS - table.length);
  expect(tooHeavyToParse(table + pairs)).toBe(false);
  expect(markdownCells(table + pairs)).toBeGreaterThan(0);
  expect(tooHeavyToParse(`${table}${pairs}a`)).toBe(true);
  expect(markdownCells(`${table}${pairs}a`)).toBe(0);
});
