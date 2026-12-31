import type { Comparison, Format, KpiItem, Sentiment } from "@8sk-tty/distill-schema";
import { extentOf } from "../../extent.ts";

/**
 * Sentiment → theme token class. The colour comes from `sentiment` only (GLOSSARY), never from the sign
 * of a value: a falling churn rate with `sentiment: "positive"` is green. Literal strings, for the scanner.
 */
export const SENTIMENT_TEXT_CLASS: Record<Sentiment, string> = {
  positive: "ds:text-positive",
  negative: "ds:text-negative",
  neutral: "ds:text-fg",
};

/** The comparison's own sentiment, else the item's, else neutral (ADR 0002). */
export function sentimentOf(
  own: Sentiment | undefined,
  inherited: Sentiment | undefined,
): Sentiment {
  return own ?? inherited ?? "neutral";
}

/** Default for a relative comparison without its own format: 0.123 → "+12.3%", -0.04 → "-4.0%". */
const RELATIVE_FORMAT: Format = {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
};

export interface PickedComparison {
  comparison: Comparison;
  /** What to pass to `format.number`. */
  format: Format | undefined;
  sentiment: Sentiment;
}

/** How many comparisons a KPI card shows; the rest are dropped with a `kpi_comparisons_truncated` diagnostic. */
export const MAX_COMPARISONS = 3;

/**
 * Prepares the comparison at `index` (design ch.4). The schema allows more than three; the card
 * shows the first three (`pickComparisons`).
 *
 * Sign display: a comparison is a change, so a plus sign is shown for increases (`+12.4%`);
 * a zero change shows no sign. An explicit comparison `format` is passed through untouched.
 * Without one: a `relative` comparison is a signed percent with one decimal (`+12.3%`, `-4.0%`;
 * the item's format is for the item's own value, e.g. a currency, and does not suit a rate), and an
 * `absolute` one uses the item's format with `signDisplay` defaulted to "exceptZero" (ADR 0002).
 */
export function pickComparison(item: KpiItem, index = 0): PickedComparison | undefined {
  const comparison = item.comparisons?.[index];
  if (comparison === undefined) return undefined;
  const format: Format =
    comparison.format ??
    (comparison.kind === "relative"
      ? RELATIVE_FORMAT
      : { ...item.format, signDisplay: item.format?.signDisplay ?? "exceptZero" });
  return { comparison, format, sentiment: sentimentOf(comparison.sentiment, item.sentiment) };
}

/** The comparisons a card shows: the first `MAX_COMPARISONS`, in the order given. */
export function pickComparisons(item: KpiItem): PickedComparison[] {
  const count = Math.min(item.comparisons?.length ?? 0, MAX_COMPARISONS);
  const picked: PickedComparison[] = [];
  for (let i = 0; i < count; i++) {
    const one = pickComparison(item, i);
    if (one !== undefined) picked.push(one);
  }
  return picked;
}

/** True when the item has comparisons that the card does not show. */
export function hasTruncatedComparisons(item: KpiItem): boolean {
  return (item.comparisons?.length ?? 0) > MAX_COMPARISONS;
}

/** The achievement as a percent: unsigned in the sense that no `+` is added; a negative ratio keeps its `-`. */
export const ACHIEVEMENT_FORMAT: Format = {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: "auto",
};

/** The fill of the achievement bar, 0..1: a ratio above 1 fills it, a negative one leaves it empty. */
export function achievementFill(achievement: number): number {
  return Math.min(1, Math.max(0, achievement));
}

export const SPARKLINE_WIDTH = 100;
export const SPARKLINE_HEIGHT = 24;
/** Keeps a line (and its round caps) inside the box. */
const SPARKLINE_PAD = 2;

const num = (n: number) => String(Math.round(n * 100) / 100);

/**
 * The sparkline as SVG path data, one sub-path per run of non-null values (a null breaks the line).
 * A run of one value is a dot (a zero-length line with round caps). The y axis spans the series' own
 * min..max; a flat series (min = max) is drawn in the middle instead of dividing by zero. A series
 * without a single number has no path.
 */
export function sparklinePath(values: readonly (number | null)[]): string {
  const finite = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (finite.length === 0) return "";
  const { min, max } = extentOf(finite);
  const span = max - min;
  const last = Math.max(values.length - 1, 1);
  const x = (i: number) => SPARKLINE_PAD + (i / last) * (SPARKLINE_WIDTH - 2 * SPARKLINE_PAD);
  const y = (v: number) =>
    span === 0
      ? SPARKLINE_HEIGHT / 2
      : SPARKLINE_HEIGHT -
        SPARKLINE_PAD -
        ((v - min) / span) * (SPARKLINE_HEIGHT - 2 * SPARKLINE_PAD);
  let d = "";
  let open = false;
  let runLength = 0;
  let lastPoint = "";
  const close = () => {
    // A single point: end the sub-path where it started so the round cap draws a dot.
    if (open && runLength === 1) d += ` L${lastPoint}`;
    open = false;
    runLength = 0;
  };
  values.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) {
      close();
      return;
    }
    const point = `${num(x(i))} ${num(y(v))}`;
    d += `${open ? " L" : d === "" ? "M" : " M"}${point}`;
    open = true;
    runLength += 1;
    lastPoint = point;
  });
  close();
  return d;
}

/** Direction of the change, for the arrow (the arrow is not the sentiment; colour is). */
export function comparisonDirection(value: number): "up" | "down" | "flat" {
  return value > 0 ? "up" : value < 0 ? "down" : "flat";
}
