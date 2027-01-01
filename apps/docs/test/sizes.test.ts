// The numbers written by hand about the recommended sizes, against the ones the library uses.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_LIMITS } from "@8sk-tty/distill-schema";
import { RECOMMENDED } from "../../../packages/schema/src/document-size.ts";

const ROOT = join(import.meta.dir, "../../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const page = read("apps/docs/src/content/docs/sizes.mdx");
const n = (value: number) => value.toLocaleString("en-US");

test("the table of the page: the recommended sizes and the limits", () => {
  const rows = [...page.matchAll(/^\| .+ \| ([\d,]+) \| (.+) \| `(\w+_over_recommended)` \|$/gm)];
  const { charts, chartPoints, tableCells, blocks, dataCells } = RECOMMENDED;
  const L = DEFAULT_LIMITS;
  expect(rows.map(([, most, limit, code]) => [code, most, limit?.match(/\d[\d,]{2,}/g)])).toEqual([
    ["charts_over_recommended", n(charts), [n(L.maxCharts)]],
    ["chart_points_over_recommended", n(chartPoints), [n(L.maxPointsPerChart)]],
    [
      "table_cells_over_recommended",
      n(tableCells),
      [n(L.maxTableCells), n(L.maxMarkdownTableCells)],
    ],
    ["blocks_over_recommended", n(blocks), [n(L.maxBlocks)]],
    ["data_cells_over_recommended", n(dataCells), [n(L.maxCellsPerDataset)]],
  ]);
});

test.each([
  "apps/docs/src/content/docs/changes.md",
  "packages/react/README.md",
  "packages/schema/README.md",
])("%s writes the same recommended sizes", (path) => {
  const line = read(path)
    .split("\n")
    .find((l) => l.includes("推奨の大きさ") && l.includes("グラフの点"));
  expect(line?.match(/\d[\d,]*\d/g)?.slice(0, 5)).toEqual(
    [
      RECOMMENDED.charts,
      RECOMMENDED.chartPoints,
      RECOMMENDED.tableCells,
      RECOMMENDED.blocks,
      RECOMMENDED.dataCells,
    ].map(n),
  );
});

test("a wide table written in markdown can be scrolled with the keyboard", () => {
  expect(read("apps/docs/src/components/ScrollTable.astro")).toMatch(
    /<div[^>]*role="region"[^>]*aria-label=\{label\}[^>]*tabindex="0"/,
  );
  const outside = (text: string) => text.replace(/<ScrollTable[\s\S]*?<\/ScrollTable>/g, "");
  expect(outside(page)).not.toMatch(/^\|---/m);
  // the other table of this page has two short columns and fits
  const security = read("apps/docs/src/content/docs/security.mdx");
  expect(security).toContain("| `maxSlides` |");
  expect(outside(security)).not.toContain("| `maxSlides` |");
});
