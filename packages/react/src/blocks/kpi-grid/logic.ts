import type { Comparison, Format, KpiItem, Sentiment } from "@8sk-tty/distill-schema";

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

/**
 * v0.1 shows the first comparison only (design ch.4).
 *
 * Sign display: a comparison is a change, so a plus sign is shown for increases (`+12.4%`);
 * a zero change shows no sign. An explicit comparison `format` is passed through untouched.
 * Without one: a `relative` comparison is a signed percent with one decimal (`+12.3%`, `-4.0%`;
 * the item's format is for the item's own value, e.g. a currency, and does not suit a rate), and an
 * `absolute` one uses the item's format with `signDisplay` defaulted to "exceptZero" (ADR 0002).
 */
export function pickComparison(item: KpiItem): PickedComparison | undefined {
  const comparison = item.comparisons?.[0];
  if (comparison === undefined) return undefined;
  const format: Format =
    comparison.format ??
    (comparison.kind === "relative"
      ? RELATIVE_FORMAT
      : { ...item.format, signDisplay: item.format?.signDisplay ?? "exceptZero" });
  return { comparison, format, sentiment: sentimentOf(comparison.sentiment, item.sentiment) };
}

/** Direction of the change, for the arrow (the arrow is not the sentiment; colour is). */
export function comparisonDirection(value: number): "up" | "down" | "flat" {
  return value > 0 ? "up" : value < 0 ? "down" : "flat";
}
