// Size limits (m9.md 3.1): how much of a document is read and drawn. The parser applies them to a
// document, the renderer applies the same row cut to the rows a `url` dataset returns.
import { DEFAULT_REPEAT_MAX } from "./repeat.ts";
import type { ParsedDocument } from "./parse.ts";

/** How large a document may be. Beyond a limit the smallest unit is cut or falls back, never the whole document. */
export interface DistillLimits {
  /** Nesting of blocks, 1–32. */
  maxDepth: number;
  /** Blocks in the document. The replicas of a `repeat` count in `maxTotalReplicas`. */
  maxBlocks: number;
  /** Rows of one inline or url dataset. */
  maxRowsPerDataset: number;
  maxColumnsPerDataset: number;
  /** Rows × columns of one inline or url dataset. */
  maxCellsPerDataset: number;
  /** Code points of one string, a cell included. A field with its own `maxLength` keeps that one. */
  maxStringLength: number;
  maxFilters: number;
  /** Choices of one filter, written or taken from the data. */
  maxOptionsPerFilter: number;
  /** Replicas of one `repeat`, 1–100. */
  maxRepeatInstances: number;
  /** Claims of one insight that are checked, 1–50. */
  maxClaimsPerInsight: number;
  /** Highlights, and concerns, of one insight that are drawn. The document keeps the rest. */
  maxInsightItems: number;
  /** Charts in the document. A chart in a `repeat` counts once per replica. */
  maxCharts: number;
  /** Rows × series of one chart, after the filters. */
  maxPointsPerChart: number;
  /** Replicas of every `repeat` in the document together. */
  maxTotalReplicas: number;
  /**
   * Cells that every table in the document may draw together: the rows on screen without
   * virtualization, and the rows on paper.
   */
  maxTableCells: number;
  /**
   * Cells of the tables that every markdown text in the document may draw together, header included.
   * 100 characters of an address that a reference (`[text][name]`) repeats count as one more. A
   * table in an insight's highlights or concerns counts too, though it shows as plain text.
   */
  maxMarkdownTableCells: number;
  maxSeriesPerChart: number;
  /** Slides, on screen and on paper. */
  maxSlides: number;
}

export const DEFAULT_LIMITS: Readonly<DistillLimits> = Object.freeze({
  maxDepth: 32,
  maxBlocks: 2_000,
  maxRowsPerDataset: 100_000,
  maxColumnsPerDataset: 500,
  maxCellsPerDataset: 2_000_000,
  maxStringLength: 100_000,
  maxFilters: 50,
  maxOptionsPerFilter: 1_000,
  maxRepeatInstances: 100,
  maxClaimsPerInsight: 50,
  maxInsightItems: 100,
  maxCharts: 300,
  maxPointsPerChart: 10_000,
  maxTotalReplicas: 2_000,
  maxTableCells: 125_000,
  maxMarkdownTableCells: 100_000,
  maxSeriesPerChart: 500,
  maxSlides: 1_000,
});

/** Limits a host can only lower: recursion depth, and the two that the JSON Schema fixes. */
const HIGHEST: Partial<DistillLimits> = {
  maxDepth: DEFAULT_LIMITS.maxDepth,
  maxRepeatInstances: DEFAULT_LIMITS.maxRepeatInstances,
  maxClaimsPerInsight: DEFAULT_LIMITS.maxClaimsPerInsight,
};

const NAMES = Object.keys(DEFAULT_LIMITS) as (keyof DistillLimits)[];

const isValid = (name: keyof DistillLimits, value: unknown): value is number =>
  Number.isSafeInteger(value) &&
  (value as number) > 0 &&
  (value as number) <= (HIGHEST[name] ?? Number.MAX_SAFE_INTEGER);

/** What the host wrote for `name`; undefined counts as not written. */
const written = (limits: unknown, name: keyof DistillLimits): unknown =>
  typeof limits === "object" && limits !== null && Object.hasOwn(limits, name)
    ? (limits as Record<string, unknown>)[name]
    : undefined;

/** Every limit: the host's value when it is usable, the default otherwise. */
export function resolveLimits(limits: Partial<DistillLimits> | undefined): DistillLimits {
  const resolved: DistillLimits = { ...DEFAULT_LIMITS };
  for (const name of NAMES) {
    const value = written(limits, name);
    if (isValid(name, value)) resolved[name] = value;
  }
  return resolved;
}

/** The limits that `resolveLimits` ignored, for the renderer's development warning. */
export function invalidLimits(limits: Partial<DistillLimits> | undefined): (keyof DistillLimits)[] {
  return NAMES.filter((name) => {
    const value = written(limits, name);
    return value !== undefined && !isValid(name, value);
  });
}

/** Whether `s` has more than `max` code points. */
export function isLongerThan(s: string, max: number): boolean {
  // A code point is one or two UTF-16 units, so only a string between the two needs counting.
  if (s.length <= max) return false;
  if (s.length > max * 2) return true;
  let count = 0;
  for (const _ of s) if (++count > max) return true;
  return false;
}

/** What was left out of a document (m9.md 3.7), for the notices the reader sees. */
export type Truncation = NonNullable<ParsedDocument["truncated"]>;

/** How many cells `cutRows` names; the count goes on. */
const NAMED_CELLS = 100;

export interface RowCut {
  /** The rows that are used. The given array itself when nothing was cut. */
  rows: readonly unknown[];
  /** Rows left out at the end. */
  omitted: number;
  /** Cells set to null because their text is over `maxStringLength`. */
  blanked: number;
  /** The first of those cells. */
  blankedCells: { row: number; key: string }[];
}

/**
 * The rows of an inline or url dataset within the limits: the first `maxRowsPerDataset`, fewer when
 * they would hold more than `maxCellsPerDataset` cells, with over-long text set to null. `keys` are
 * the keys of the columns in use. The input is never changed; only a row that differs is copied.
 */
export function cutRows(
  rows: readonly unknown[],
  keys: readonly string[],
  limits: Pick<DistillLimits, "maxRowsPerDataset" | "maxCellsPerDataset" | "maxStringLength">,
): RowCut {
  const most = Math.min(
    limits.maxRowsPerDataset,
    Math.floor(limits.maxCellsPerDataset / Math.max(1, keys.length)),
  );
  let used = rows.length > most ? rows.slice(0, most) : rows;
  const omitted = rows.length - used.length;
  const blankedCells: RowCut["blankedCells"] = [];
  let blanked = 0;
  let copied = omitted > 0;
  for (let i = 0; i < used.length; i++) {
    const row = used[i];
    if (typeof row !== "object" || row === null || Array.isArray(row)) continue;
    let next: Record<string, unknown> | undefined;
    for (const key of keys) {
      if (!Object.hasOwn(row, key)) continue;
      const cell = (row as Record<string, unknown>)[key];
      if (typeof cell !== "string" || !isLongerThan(cell, limits.maxStringLength)) continue;
      next ??= { ...row };
      // Defined, not assigned: a column may be called "__proto__".
      Object.defineProperty(next, key, {
        value: null,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      blanked++;
      if (blankedCells.length < NAMED_CELLS) blankedCells.push({ row: i, key });
    }
    if (next === undefined) continue;
    if (!copied) {
      used = [...used];
      copied = true;
    }
    (used as unknown[])[i] = next;
  }
  return { rows: used, omitted, blanked, blankedCells };
}

/** The replicas a `repeat` may draw: its `max` (or the default) within the host's limit. */
export function repeatMax(max: number | undefined, limits: DistillLimits): number {
  return Math.min(max ?? DEFAULT_REPEAT_MAX, limits.maxRepeatInstances);
}
