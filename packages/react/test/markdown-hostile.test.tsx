// m10-rc3.md C6: markdown that would take seconds to parse is judged too heavy before the parse, and
// ordinary writing never is.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { MarkdownContent } from "../src/blocks/markdown/index.tsx";
import { tooHeavyToParse } from "../src/blocks/markdown/limits.ts";

const SIZE = 20_000;
const fill = (unit: string) => unit.repeat(Math.ceil(SIZE / unit.length)).slice(0, SIZE);
const many = (n: number, line: (i: number) => string) =>
  Array.from({ length: n }, (_, i) => line(i)).join("");

function strings(value: unknown, into: string[]): string[] {
  if (typeof value === "string") into.push(value);
  else if (value !== null && typeof value === "object")
    for (const child of Object.values(value)) strings(child, into);
  return into;
}

const SAMPLES = join(import.meta.dir, "../../../samples");
const sampleTexts = (readdirSync(SAMPLES, { recursive: true }) as string[])
  .filter((file) => file.endsWith(".json"))
  .flatMap((file) => {
    try {
      return strings(JSON.parse(readFileSync(join(SAMPLES, file), "utf8")), []);
    } catch {
      return [];
    }
  });

const ORDINARY: [string, string][] = [
  [
    "prose with links",
    many(
      150,
      (i) =>
        `See [report ${i}](https://example.com/r/${i}?a_b=1) and www.example.com/x_${i}, or mail a.b@example.com.\n`,
    ),
  ],
  [
    "one paragraph of bare URLs",
    many(300, (i) => `https://example.com/path_${i}/(a).html?q=*&r=~${i}... `),
  ],
  ["a long URL", `https://example.com/${"segment_a.b-c/".repeat(1_000)}`],
  [
    "URLs in Japanese with no spaces",
    many(100, (i) => `詳細はhttps://example.com/${i}を参照してください。`),
  ],
  [
    "a long table",
    `| 項目 | 値 | link |\n|:--|--:|---|\n${many(400, (i) => `| **店舗${i}** | _${i}_ | www.example.com/${i} |\n`)}`,
  ],
  ["many bold words", many(1_000, (i) => `**word${i}** and *it* `)],
  ["Japanese emphasis", many(600, () => "これは**重要**な点で、*詳細*は次のとおりです。\n")],
  ["Japanese emphasis in one line", many(400, (i) => `売上は**${i}件**、前月比は**+3%**です。`)],
  [
    "a table with note marks",
    `| Shop | Sales | Rate |\n|---|--:|--:|\n${many(650, (i) => `| Store ${i} | 12* | 0.05** |\n`)}`,
  ],
  ["a list with note marks", many(800, () => "- item 12* and 0.05**\n")],
  ["a numbered list with note marks", many(800, (i) => `${i + 1}. item 12* and 0.05**\n`)],
  ["Japanese list", many(500, (i) => `- **項目${i}**：~~旧~~新しい値を**反映**しました。\n`)],
  [
    "English emphasis",
    many(300, () => "A *quick* note: **bold** words, _under_ ones and ~~old~~ ones.\n\n"),
  ],
  [
    "identifiers and globs",
    many(400, (i) => `\`src/**/*.ts\` has snake_case_name_${i} and 2 * 3 * 4.\n`),
  ],
  [
    "rules and leaders",
    `a\n\n${"***\n\n".repeat(50)}Total ${".".repeat(500)} 3\n\n${"_".repeat(2_000)}`,
  ],
];

describe("ordinary writing is parsed", () => {
  test.each(ORDINARY)("%s", (_name, text) => {
    expect(tooHeavyToParse(text.slice(0, SIZE))).toBe(false);
  });

  test("every string of the samples", () => {
    expect(sampleTexts.length).toBeGreaterThan(100);
    expect(sampleTexts.filter((t) => t.length <= SIZE && tooHeavyToParse(t))).toEqual([]);
  });
});

const SPACES = ["\u00a0", "\u3000", "\ufeff", "\u2028"];

const HOSTILE: [string, string][] = [
  ...[
    "*a_ ",
    "_a* ",
    "a* ",
    "a_ ",
    "a*",
    "_*a",
    "*_",
    "**_",
    "a~~",
    "a~ ",
    "[*",
    "*[",
    "a** ",
    "あ**い**",
    "🎉*a",
    "a*🎉",
  ].map((unit): [string, string] => [`emphasis ${JSON.stringify(unit)}`, fill(unit)]),
  ["nested emphasis", "*a ".repeat(3_300) + "a* ".repeat(3_300)],
  ["unmatched kinds", "_a ".repeat(3_300) + "a* ".repeat(3_300)],
  // Lines that look like items or rows, but go on with the paragraph before them.
  ["emphasis over lines that open no item", fill("a* b*\n2. ")],
  ["emphasis over indented lines", fill("a* b*\n    - ")],
  ["emphasis over rows of no table", `| a |\n|---|---|\n${fill("| a* b* |\n")}`],
  ["emphasis over numbers inside an item", `1. x\n${fill("   2. a* b*\n")}`],
  ["emphasis over rows of no table but for a space", `| a |\u00a0\n|---|\n${fill("| a* b* |\n")}`],
  ["emphasis over CRLF lines", fill("*a_ \r\n")],
  ["autolink starts before dots", `${"_www.".repeat(1_300)}${".".repeat(13_000)}_b`],
  ["http starts before dots", `${"_http://".repeat(800)}${".".repeat(13_000)}_b`],
  ["autolink starts in one word", fill("_www.")],
  ["more starts in one word", fill("www._")],
  ["dots after www", `www.${".".repeat(19_000)}a`],
  ["dots after a domain", `http://a${".".repeat(19_000)}a`],
  ["brackets after a path", `http://a/${")".repeat(19_000)}a`],
  ["entities after a path", `http://a/${"&a;".repeat(6_000)}a`],
  ...SPACES.map((space): [string, string] => [
    `a footnote label with U+${space.charCodeAt(0).toString(16)}`,
    `[^a${space}]: ${"- ".repeat(9_990)}aa`,
  ]),
  ["a footnote label with an escaped line separator", `[^a\\\u2028]: ${"- ".repeat(9_990)}aa`],
];

describe("slow markdown is shown undecorated at once", () => {
  test.each(HOSTILE)(
    "%s",
    (_name, text) => {
      const source = text.slice(0, SIZE);
      const start = performance.now();
      const html = renderToString(<MarkdownContent content={source} />);
      expect(performance.now() - start).toBeLessThan(500);
      expect(tooHeavyToParse(source)).toBe(true);
      expect(html).toContain("ds:whitespace-pre-wrap");
    },
    60_000,
  );
});
