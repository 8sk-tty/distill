// Messages coverage (M3 C2b, design v1/m3.md 3.2): every key of the `Messages` interface has a non-empty string in
// BOTH locales, and ja and en have exactly the same keys. `bun test` does not type-check, so the interface is read
// from its source text; `pnpm typecheck` covers the same thing at compile time.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { CHART_TYPES } from "@8sk-tty/distill-schema";
import { messages } from "../src/i18n";

const SOURCE = readFileSync(new URL("../src/i18n/messages-type.ts", import.meta.url), "utf8");

/** Keys declared in `export interface Messages { ... }`, in order. */
function interfaceKeys(): string[] {
  const start = SOURCE.indexOf("export interface Messages");
  expect(start).toBeGreaterThanOrEqual(0);
  const body = SOURCE.slice(SOURCE.indexOf("{", start), SOURCE.lastIndexOf("}") + 1);
  const code = body.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  return [...code.matchAll(/^\s*([A-Za-z_]\w*)\??\s*:\s*string\s*;/gm)].map((m) => m[1]!);
}

/** `{name}` placeholders of a message, sorted. */
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();

/** The keys M3 adds (design v1/m3.md 3.2 plus the strings 3.1-3.19 need, assumption A-10). */
const M3_KEYS = [
  // 3.2 list, as named there
  "sourceLabel",
  "footnoteLabel",
  "kpiTarget",
  "kpiAchievement",
  "legendToggle",
  "seriesHidden",
  "allSeriesHidden",
  "centerValueLabel",
  "annotationsLabel",
  "expandRow",
  "collapseRow",
  "rowDetailLabel",
  "sectionExpand",
  "sectionCollapse",
  "refsLabel",
  "imageLoadFailed",
  "imageBlocked",
  "loadMore",
  "printNotLoaded",
  "edit",
  "save",
  "cancel",
  "saving",
  "saveFailed",
  "editPreview",
  "editSource",
  "summaryLabel",
  "markReviewed",
  "restoreOriginal",
  "reviewAi",
  "reviewReviewed",
  "reviewEdited",
  "toneInfo",
  "toneWarning",
  "toneSuccess",
  "discardChanges",
  // beyond the list (A-10)
  "saved",
  "rowsOmittedUnknown",
  "legendLabel",
  "cardDetail",
  "editMenu",
  "discardConfirm",
  "continueEditing",
  "charsRemaining",
  "charsOver",
  "itemsOver",
  "bodyLabel",
  "editListHint",
  "chartTypeBar",
  "chartTypeLine",
  "chartTypeArea",
  "chartTypePie",
  "chartTypeDonut",
  "chartTypeScatter",
  "chartTypeHeatmap",
  "chartTypeFunnel",
  "chartTypeWaterfall",
  "chartAltWithTitle",
  "chartAltNoTitle",
  "chartAltSeriesSeparator",
];

const M4_KEYS = [
  "tocTitle",
  "slideContinued",
  "slideLabel",
  "slideLabelUntitled",
  "slideRoleDescription",
  "slideAnnouncement",
  "slideNotes",
  "slidePresent",
  "slidePresentExit",
  "slideOverview",
  "slideOverviewClose",
  "slidePrev",
  "slideNext",
  "slideOverflow",
  "pagePreviewNotice",
  "pagePreviewPage",
  "heatmapNoValue",
];

const M5_KEYS = ["crossFilterApplied"];

const M8_KEYS = ["emptyFiltered", "loadingBlock", "retryBlock"];

const M9_KEYS = [
  "rowsTruncated",
  "valuesTruncated",
  "blocksTruncated",
  "filtersDropped",
  "chartLimit",
  "chartTooManyPoints",
];

const M10_KEYS = [
  "chartTooManySeries",
  "tableLimit",
  "markdownTableLimit",
  "repeatLimit",
  "slidesTruncated",
  "omittedItems",
];

/** Placeholders each template must carry (the renderer fills these). */
const PLACEHOLDERS: Record<string, string[]> = {
  legendToggle: ["name"],
  charsRemaining: ["count"],
  charsOver: ["count"],
  itemsOver: ["max"],
  chartAltWithTitle: ["count", "series", "title", "type"],
  chartAltNoTitle: ["count", "series", "type"],
  slideContinued: ["n", "total"],
  slideLabel: ["n", "title", "total"],
  slideLabelUntitled: ["n", "total"],
  slideAnnouncement: ["n", "title", "total"],
  pagePreviewPage: ["n"],
  crossFilterApplied: ["label", "value"],
  loadingBlock: ["title"],
  retryBlock: ["title"],
  rowsTruncated: ["count"],
  blocksTruncated: ["count"],
  slidesTruncated: ["count"],
  omittedItems: ["count"],
  filtersDropped: ["count"],
};

describe("messages coverage", () => {
  const keys = interfaceKeys();
  const ja = messages.ja as unknown as Record<string, unknown>;
  const en = messages.en as unknown as Record<string, unknown>;

  test("the interface is read correctly (non-trivial, no duplicates)", () => {
    expect(keys.length).toBeGreaterThan(80);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(key, key).toMatch(/^[a-z][A-Za-z0-9]*$/); // camelCase
  });

  test("ja and en have exactly the same keys", () => {
    expect(Object.keys(ja).sort()).toEqual(Object.keys(en).sort());
  });

  test("every key of the Messages interface is present in ja and in en, and nothing else is", () => {
    expect(Object.keys(ja).sort()).toEqual([...keys].sort());
    expect(Object.keys(en).sort()).toEqual([...keys].sort());
  });

  test("every value is a non-empty string", () => {
    for (const [locale, table] of [
      ["ja", ja],
      ["en", en],
    ] as const)
      for (const [key, value] of Object.entries(table)) {
        expect(typeof value, `${locale}.${key}`).toBe("string");
        expect((value as string).trim().length, `${locale}.${key}`).toBeGreaterThan(0);
      }
  });

  test("ja and en use the same {placeholders} in each message", () => {
    for (const key of keys)
      expect(placeholders(en[key] as string), key).toEqual(placeholders(ja[key] as string));
  });

  test("the M3 keys exist in the interface (named exactly as the design names them)", () => {
    for (const key of M3_KEYS) expect(keys, key).toContain(key);
  });

  test("the M4 keys exist in the interface", () => {
    for (const key of M4_KEYS) expect(keys, key).toContain(key);
  });

  test("the M5 keys exist in the interface", () => {
    for (const key of M5_KEYS) expect(keys, key).toContain(key);
  });

  test("the M8 keys exist in the interface", () => {
    for (const key of M8_KEYS) expect(keys, key).toContain(key);
    for (const key of [...M9_KEYS, ...M10_KEYS]) expect(keys, key).toContain(key);
  });

  test("templates carry the placeholders the renderer will fill", () => {
    for (const [key, expected] of Object.entries(PLACEHOLDERS)) {
      expect(placeholders(ja[key] as string), `ja.${key}`).toEqual(expected);
      expect(placeholders(en[key] as string), `en.${key}`).toEqual(expected);
    }
  });

  test("two controls visible together do not share a label (edit / editSource)", () => {
    expect(en.editSource).not.toBe(en.edit);
    expect(ja.editSource).not.toBe(ja.edit);
  });

  test('an English template never puts a plural noun after a {count} ("1 rows"): the count follows its label', () => {
    // Only the M3 templates: older keys (`omittedRows`, `filtersActiveCount`) predate this task; listed in the report.
    for (const key of new Set([...M3_KEYS, ...Object.keys(PLACEHOLDERS)]))
      expect(en[key] as string, `en.${key}`).not.toMatch(/\{count\}\s+[A-Za-z]/);
  });

  test("a chart type name exists for every schema chartType", () => {
    for (const type of CHART_TYPES)
      expect(keys, type).toContain(`chartType${type[0]!.toUpperCase()}${type.slice(1)}`);
  });
});
