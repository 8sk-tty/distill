import { z } from "zod";

const digits = z.int().min(0).max(20);
const dateTimeStyle = z.enum(["full", "long", "medium", "short"]);

/** Allow-listed Intl options (ADR 0002 B "整形"). */
export const formatSchema = z.strictObject({
  style: z.enum(["decimal", "percent", "currency", "unit"]).optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/, "ISO 4217 code in upper case")
    .optional(),
  unit: z.string().min(1).optional(),
  notation: z.enum(["standard", "compact"]).optional(),
  signDisplay: z.enum(["auto", "always", "exceptZero", "never"]).optional(),
  minimumFractionDigits: digits.optional(),
  maximumFractionDigits: digits.optional(),
  useGrouping: z.boolean().optional(),
  dateStyle: dateTimeStyle.optional(),
  timeStyle: dateTimeStyle.optional(),
});

export type Format = z.output<typeof formatSchema>;

export interface FormatContext {
  /** meta.currency, used when format.currency is absent. */
  currency?: string | undefined;
  /** Column type when the format belongs to a column. */
  columnType?: string | undefined;
}

/**
 * Combinations that are individually valid but cannot be rendered as written.
 * Returns human-readable problems; an empty array means the format is usable.
 */
export function checkFormatCombination(format: Format, ctx: FormatContext = {}): string[] {
  const problems: string[] = [];
  const { minimumFractionDigits: min, maximumFractionDigits: max } = format;
  if (min !== undefined && max !== undefined && min > max) {
    problems.push(`minimumFractionDigits (${min}) is greater than maximumFractionDigits (${max})`);
  }
  if (format.style === "currency" && !format.currency && !ctx.currency) {
    problems.push('style "currency" needs format.currency or meta.currency');
  }
  if (format.style === "unit" && !format.unit) {
    problems.push('style "unit" needs format.unit');
  }
  if (ctx.columnType === "date" && format.timeStyle !== undefined) {
    problems.push("timeStyle is not allowed on a date column");
  }
  return problems;
}

/** Whether the running Intl engine accepts the unit (engine-dependent, so callers only warn). */
export function isSupportedUnit(unit: string): boolean {
  try {
    // oxlint-disable-next-line eslint/no-new -- the constructor throws a RangeError for an invalid value; constructing it is the check
    new Intl.NumberFormat("en", { style: "unit", unit });
    return true;
  } catch {
    return false;
  }
}
