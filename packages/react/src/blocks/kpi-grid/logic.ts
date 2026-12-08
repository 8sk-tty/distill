import type { Comparison, Format, KpiItem, Sentiment } from "@8sk-tty/distill-schema";

/**
 * Sentiment → theme variable. The colour comes from `sentiment` only (GLOSSARY), never from the
 * sign of a value: a falling churn rate with `sentiment: "positive"` is green.
 */
export const SENTIMENT_COLOR_VAR: Record<Sentiment, string> = {
  positive: "--ds-positive",
  negative: "--ds-negative",
  neutral: "--ds-fg",
};

/** Literal class strings, so the Tailwind scanner finds them. */
export const SENTIMENT_TEXT_CLASS: Record<Sentiment, string> = {
  positive: "ds:text-(color:--ds-positive)",
  negative: "ds:text-(color:--ds-negative)",
  neutral: "ds:text-(color:--ds-fg)",
};

/** The comparison's own sentiment, else the item's, else neutral (ADR 0002). */
export function sentimentOf(own: Sentiment | undefined, inherited: Sentiment | undefined): Sentiment {
  return own ?? inherited ?? "neutral";
}

export interface PickedComparison {
  comparison: Comparison;
  /** What to pass to `format.number`. */
  format: Format | undefined;
  sentiment: Sentiment;
}

/**
 * v0.1 shows the first comparison only (design ch.4).
 *
 * Sign display: a comparison is a change, so a plus sign is shown for increases (`+12.4%`);
 * a zero change shows no sign. This is applied only when the document gives no format of its
 * own for the comparison; an explicit `format` is passed through untouched.
 *  - relative, no own format: `percent`, one decimal, `signDisplay: "exceptZero"`
 *    (the value is a ratio, 0.124 → +12.4%),
 *  - absolute, no own format: the item's format with `signDisplay` defaulted to "exceptZero".
 */
export function pickComparison(item: KpiItem): PickedComparison | undefined {
  const comparison = item.comparisons?.[0];
  if (comparison === undefined) return undefined;
  let format: Format | undefined;
  if (comparison.format !== undefined) format = comparison.format;
  else if (comparison.kind === "relative") format = { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" };
  else format = { ...item.format, signDisplay: item.format?.signDisplay ?? "exceptZero" };
  return { comparison, format, sentiment: sentimentOf(comparison.sentiment, item.sentiment) };
}

/** Direction of the change, for the arrow (the arrow is not the sentiment; colour is). */
export function comparisonDirection(value: number): "up" | "down" | "flat" {
  return value > 0 ? "up" : value < 0 ? "down" : "flat";
}
