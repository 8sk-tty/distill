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
 * a zero change shows no sign. An explicit comparison `format` is passed through untouched.
 * Without one, ADR 0002 applies (`Comparison.format`: 無ければ項目の format) for both kinds: the
 * item's format, with `signDisplay` defaulted to "exceptZero" (the document author is
 * responsible for a format that suits a relative value; the block adds no percent default).
 */
export function pickComparison(item: KpiItem): PickedComparison | undefined {
  const comparison = item.comparisons?.[0];
  if (comparison === undefined) return undefined;
  const format: Format = comparison.format ?? { ...item.format, signDisplay: item.format?.signDisplay ?? "exceptZero" };
  return { comparison, format, sentiment: sentimentOf(comparison.sentiment, item.sentiment) };
}

/** Direction of the change, for the arrow (the arrow is not the sentiment; colour is). */
export function comparisonDirection(value: number): "up" | "down" | "flat" {
  return value > 0 ? "up" : value < 0 ? "down" : "flat";
}
