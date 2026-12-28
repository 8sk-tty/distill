// The pure parts of the heatmap (docs/design/v1/m4.md 3.9): which cells exist, how dense each is, which text colour it
// takes, and the width below which the chart scrolls instead of shrinking. No React and no chart library: the
// Renderer (width, colour strip) and the adapter (cells) share it.
import type { Cell, Row } from "@8sk-tty/distill-schema";

/** A cell narrower than this makes the chart scroll horizontally. */
export const CELL_MIN = 24;
/** A value is written in a cell only when both sides are at least this. */
export const CELL_LABEL_MIN = 28;

/** Density (opacity of the first palette colour): linear from a visible minimum to 100%; min = max is one density. */
export const DENSITY_MIN = 0.15;
const DENSITY_FLAT = 0.6;

export function cellDensity(value: number, min: number, max: number): number {
  if (!(max > min)) return DENSITY_FLAT;
  return DENSITY_MIN + (1 - DENSITY_MIN) * ((value - min) / (max - min));
}

export interface HeatmapCell {
  x: string;
  y: string;
  value: number | null;
  /** The row the cell shows: the first with its (x, y). */
  rowIndex: number;
}

export interface HeatmapGrid {
  /** Raw column values as text, in order of first appearance. */
  xs: string[];
  ys: string[];
  /** One per (x, y) that a row has; the first row wins. */
  cells: HeatmapCell[];
  min: number;
  max: number;
}

const category = (v: Cell | undefined): string | undefined =>
  v === null || v === undefined ? undefined : String(v);

export function heatmapGrid(
  rows: readonly Readonly<Row>[],
  xKey: string,
  yKey: string,
  valueKey: string,
): HeatmapGrid {
  const xs = new Set<string>();
  const ys = new Set<string>();
  const cells = new Map<string, HeatmapCell>();
  for (const [rowIndex, row] of rows.entries()) {
    const x = category(row[xKey]);
    const y = category(row[yKey]);
    if (x === undefined || y === undefined) continue;
    xs.add(x);
    ys.add(y);
    const key = JSON.stringify([x, y]);
    if (cells.has(key)) continue;
    const v = row[valueKey];
    cells.set(key, {
      x,
      y,
      value: typeof v === "number" && Number.isFinite(v) ? v : null,
      rowIndex,
    });
  }
  const values = [...cells.values()].flatMap((c) => (c.value === null ? [] : [c.value]));
  return {
    xs: [...xs],
    ys: [...ys],
    cells: [...cells.values()],
    min: values.reduce((a, b) => Math.min(a, b), Infinity),
    max: values.reduce((a, b) => Math.max(a, b), -Infinity),
  };
}

/** The lines of a cell's tooltip; the keyboard trace reads them too. `value` is its text, "no value" included. */
export function heatmapTip(
  x: { label: string; text: string },
  y: { label: string | undefined; text: string | undefined },
  value: { label: string | undefined; text: string },
): string[] {
  return [`${x.label}: ${x.text}`, `${y.label}: ${y.text}`, `${value.label}: ${value.text}`];
}

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/**
 * The theme colour a cell's text takes: the one with the larger contrast against what is painted, which is `fill` at
 * `density` over `bg` (the cell paints `bg` under the fill). Colours that could not be resolved: by density alone.
 */
export function cellTextRole(
  fill: string | undefined,
  fg: string | undefined,
  bg: string | undefined,
  density: number,
): "fg" | "bg" {
  if (fill === undefined || fg === undefined || bg === undefined)
    return density < 0.5 ? "fg" : "bg";
  const under = rgb(bg);
  const painted = luminance(
    rgb(fill).map((v, i) => v * density + (under[i] ?? 0) * (1 - density)) as Rgb,
  );
  return contrast(luminance(rgb(fg)), painted) >= contrast(luminance(under), painted) ? "fg" : "bg";
}

/**
 * An upper estimate of the width of `text` at `fontSize`: full-width characters one em, others 0.7 em. An estimate
 * because the Renderer needs a width before anything is in the DOM to measure. It reserves room (the scroller's
 * minimum width, the funnel's columns); whether a text is left out or cut uses the closer `shownWidth`.
 */
export function textWidth(text: string, fontSize = 12): number {
  let em = 0;
  for (const ch of text) em += (ch.codePointAt(0) ?? 0) >= 0x2e80 ? 1 : 0.7;
  return Math.ceil(em * fontSize);
}

/**
 * Advance widths in em by character class, a little above those of the system UI fonts: digits and separators
 * are much narrower than `textWidth` assumes. The first class that matches wins; full-width characters are one em.
 */
const CLASS_WIDTHS: readonly (readonly [RegExp, number])[] = [
  [/[0-9]/, 0.64],
  [/[ ,.:;'|!iIjl]/, 0.32],
  [/[()tfr\-/]/, 0.42],
  [/[mwMW@%…]/, 1],
  [/\p{Lu}/u, 0.75],
];

/** The closer estimate of the width of `text` at `fontSize`, for deciding what is written and what is cut. */
export function shownWidth(text: string, fontSize = 12): number {
  let em = 0;
  for (const ch of text) {
    if ((ch.codePointAt(0) ?? 0) >= 0x2e80) em += 1;
    else em += CLASS_WIDTHS.find(([pattern]) => pattern.test(ch))?.[1] ?? 0.62;
  }
  return em * fontSize;
}

/** A value is written when the cell is large enough on both sides and the text is no wider than the cell. */
export const cellLabelShown = (text: string, width: number, height: number): boolean =>
  width >= CELL_LABEL_MIN && height >= CELL_LABEL_MIN && shownWidth(text, 11) <= width;

/** The 1 px outline between cells is painted over them, so a cell lower or narrower than this goes without it. */
const CELL_OUTLINE_MIN = 4;

export const cellOutlined = (width: number, height: number): boolean =>
  width >= CELL_OUTLINE_MIN && height >= CELL_OUTLINE_MIN;

/** `text`, cut with an ellipsis when it is wider than `max` at `fontSize`. */
export function fitText(text: string, max: number, fontSize = 12, widthOf = textWidth): string {
  if (widthOf(text, fontSize) <= max) return text;
  const chars = [...text];
  // The longest start that fits with the ellipsis, one character at least. A longer start is never narrower, so it
  // is found by halving: a text is measured a few times, not once for every character it loses.
  let low = 1;
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (widthOf(`${chars.slice(0, mid).join("")}…`, fontSize) > max) high = mid - 1;
    else low = mid;
  }
  return `${chars.slice(0, low).join("")}…`;
}

/** The most of a chart's width one column of labels may take (funnel sides, printed heatmap rows). */
export const SIDE_MAX = 0.3;

/** A printed row label: paper does not scroll, so a long name is cut rather than squeezing the cells. */
export const fitRowLabel = (text: string, chartWidth: number): string =>
  fitText(text, chartWidth * SIDE_MAX, 12, shownWidth);

/** The height of a row label, and what the x axis and the top margin take from the chart's height. */
const ROW_LABEL_HEIGHT = 14;
const X_AXIS_AND_MARGIN = 34;

/** The lowest drawing that still gives every row `CELL_MIN` above the x axis. */
export const heatmapMinHeight = (rows: number): number => rows * CELL_MIN + X_AXIS_AND_MARGIN;

/** The tallest drawing the rows of a heatmap ask for: beyond it they get lower and their labels are thinned. */
const SCREEN_HEIGHT_CAP = 960;

/** The drawing height on screen outside slides: it grows to hold the rows up to the cap, never below `screenHeight`. */
export const heatmapScreenHeight = (screenHeight: number, rows: number): number =>
  Math.max(screenHeight, Math.min(heatmapMinHeight(rows), SCREEN_HEIGHT_CAP));

/**
 * Recharts' `interval` for the row labels: 0 (all of them) unless the rows are lower than a label, which
 * happens where the height is fixed (print, slides) or capped (`heatmapScreenHeight`).
 */
export function rowLabelInterval(rows: number, chartHeight: number): number {
  const rowHeight = Math.max(1, (chartHeight - X_AXIS_AND_MARGIN) / Math.max(1, rows));
  return Math.max(0, Math.ceil(ROW_LABEL_HEIGHT / rowHeight) - 1);
}

/** The tick gap of the row labels and the plot margins around the cells. */
const AXIS_AND_MARGINS = 32;

/** The adapter's y axis (`width="auto"`) is its widest label and this gap (tick size and margin of Recharts). */
const ROW_LABEL_GAP = 8;

/** The adapter's plot margin after the last column. */
export const HEATMAP_MARGIN_RIGHT = 8;

/**
 * The x of the middle of a cell in a drawing `width` wide, by estimate: `axisWidth` follows the sizing of the
 * adapter's axis, which only the drawing itself knows exactly.
 */
export function heatmapCellCentre(
  cell: { column: number; columns: number; axisWidth: number },
  width: number,
): number {
  const each = (width - cell.axisWidth - HEATMAP_MARGIN_RIGHT) / cell.columns;
  return cell.axisWidth + (cell.column + 0.5) * each;
}

/** The estimate of the width of the y axis with the row labels `yLabels`, for placing a cell (not for room). */
export const heatmapAxisWidth = (yLabels: readonly string[]): number =>
  yLabels.reduce((a, label) => Math.max(a, shownWidth(label)), 0) + ROW_LABEL_GAP;

/** The room kept for the row labels and the axis beside the cells, by the upper estimate. */
const heatmapLabelSpace = (yLabels: readonly string[]): number =>
  yLabels.reduce((a, label) => Math.max(a, textWidth(label)), 0) + AXIS_AND_MARGINS;

/** The narrowest drawing that still gives every column `CELL_MIN` beside row labels `yLabels`. */
export function heatmapMinWidth(columns: number, yLabels: readonly string[]): number {
  return columns * CELL_MIN + heatmapLabelSpace(yLabels);
}
