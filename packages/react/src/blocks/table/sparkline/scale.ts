// The geometry of a table sparkline (m4.md §3.10): each row is scaled between its own values. Pure.
import { extentOf } from "../../../extent.ts";
import type { Column, Row } from "../../../types.ts";

export const SPARKLINE_WIDTH = 96;
export const SPARKLINE_HEIGHT = 20;
/** Room for the end dot and the round caps at the edges. */
const PAD = 2.5;

/** The values of one row, in the sparkline's column order; anything but a finite number is missing. */
export function sparklineValues(row: Row, columns: readonly Column[]): (number | null)[] {
  return columns.map((column) => {
    const value: unknown = row[column.key];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  });
}

const round = (n: number) => Math.round(n * 100) / 100;

export interface LineShape {
  d: string;
  /** The last drawn point. */
  dot: { x: number; y: number } | null;
}

/** A missing value cuts the line; a value with no neighbour is a zero-length segment (a round cap shows it). */
export function linePath(values: readonly (number | null)[]): LineShape {
  const present = values.filter((v): v is number => v !== null);
  const { min, max } = extentOf(present);
  const step = values.length > 1 ? (SPARKLINE_WIDTH - 2 * PAD) / (values.length - 1) : 0;
  let d = "";
  let dot: LineShape["dot"] = null;
  values.forEach((value, i) => {
    if (value === null) return;
    const x = round(PAD + i * step);
    const y = round(
      max === min
        ? SPARKLINE_HEIGHT / 2
        : PAD + ((max - value) / (max - min)) * (SPARKLINE_HEIGHT - 2 * PAD),
    );
    const starts = (values[i - 1] ?? null) === null;
    d += `${starts ? "M" : "L"}${x} ${y}`;
    if (starts && (values[i + 1] ?? null) === null) d += `L${x} ${y}`;
    dot = { x, y };
  });
  return { d, dot };
}

/** All bars of a row as one path (spike S10). The range includes 0; every value keeps at least 1px. */
export function barPath(values: readonly (number | null)[]): string {
  const present = values.filter((v): v is number => v !== null);
  const { min, max } = extentOf(present);
  const low = Math.min(0, min);
  const high = Math.max(0, max);
  const plot = SPARKLINE_HEIGHT - 2;
  // Every value is 0: a flat row at mid height.
  const y = (v: number) =>
    high === low ? SPARKLINE_HEIGHT / 2 + 0.5 : 1 + ((high - v) / (high - low)) * plot;
  const zero = y(0);
  const slot = SPARKLINE_WIDTH / values.length;
  const width = round(slot * 0.8);
  let d = "";
  values.forEach((value, i) => {
    if (value === null) return;
    const height = Math.max(1, Math.abs(y(value) - zero));
    const top = value < 0 ? zero : zero - height;
    d += `M${round(i * slot + slot * 0.1)} ${round(top)}h${width}v${round(height)}h-${width}z`;
  });
  return d;
}
