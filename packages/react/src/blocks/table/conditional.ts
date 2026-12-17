// Conditional formats of the table (m3.md 3.11). The rules were checked when the document was read
// (a rule that cannot apply is dropped there with a diagnostic), so this only compiles them: one matcher
// per rule, built once per block with the same comparison the reader used (`makeMatcher`).
// A cell uses the first rule that hits it (a tone or a bar, never both), and that rule overrides the row's tone.
// Colour is an aid, never the only carrier: the cell's text stays, in print too.
import { makeMatcher, type CompareOp } from "@8sk-tty/distill-schema/internal";
import type { Column, Row } from "../../types.ts";

export type Tone = "positive" | "negative" | "warning" | "neutral" | "emphasis";

/** A rule as written in `props.conditionalFormats`. */
export interface FormatRule {
  column: string;
  when: { op: Exclude<CompareOp, "in" | "contains">; value: unknown };
  style?: "tone" | "bar" | undefined;
  tone?: Tone | undefined;
  target?: "cell" | "row" | undefined;
  max?: number | undefined;
  min?: number | undefined;
}

/** The `--ds-tone-<name>-bg|fg` token pair of each tone (theme.css). */
export const TONE_TOKEN = {
  positive: "success",
  negative: "danger",
  warning: "warning",
  neutral: "neutral",
  emphasis: "emphasis",
} as const satisfies Record<Tone, string>;

/**
 * The classes of a toned cell. Literal strings, because Tailwind reads class names from the source; important,
 * because a frozen cell carries its own background and a row rule must win over it.
 */
export const TONE_CLASS = {
  positive: "ds:bg-(--ds-tone-success-bg)! ds:text-(--ds-tone-success-fg)!",
  negative: "ds:bg-(--ds-tone-danger-bg)! ds:text-(--ds-tone-danger-fg)!",
  warning: "ds:bg-(--ds-tone-warning-bg)! ds:text-(--ds-tone-warning-fg)!",
  neutral: "ds:bg-(--ds-tone-neutral-bg)! ds:text-(--ds-tone-neutral-fg)!",
  emphasis: "ds:bg-(--ds-tone-emphasis-bg)! ds:text-(--ds-tone-emphasis-fg)!",
} as const satisfies Record<Tone, string>;

export interface CellFormat {
  tone?: Tone;
  /** 0..1, how far the cell's number is between the rule's min and max. */
  bar?: number;
}

export interface CompiledFormats {
  /** The tone of a whole row (the first matching `target: "row"` rule). */
  row(row: Row): Tone | undefined;
  /** What one cell gets: what its first matching cell rule says (a tone or a bar), else the row's tone. */
  cell(row: Row, column: string): CellFormat;
}

/** Bar length: `(value - min) / (max - min)`, clamped to 0..1; 0 when it cannot be worked out. */
export function barFraction(value: unknown, min: number, max: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n) || !(max > min)) return 0;
  return Math.min(1, Math.max(0, (n - min) / (max - min)));
}

interface Compiled {
  column: string;
  match: (cell: unknown) => boolean;
  target: "cell" | "row";
  tone: Tone | undefined;
  bar: { min: number; max: number } | undefined;
}

/**
 * Compile the rules once. Returns undefined when nothing applies (no rules, or only rules that cannot,
 * which the reader already dropped, so this is only a guard).
 */
export function compileFormats(
  rules: readonly FormatRule[] | undefined,
  columns: readonly Column[],
): CompiledFormats | undefined {
  if (!rules || rules.length === 0) return undefined;
  const typeOf = new Map(columns.map((c) => [c.key, c.type] as const));
  const compiled: Compiled[] = [];
  for (const rule of rules) {
    const type = typeOf.get(rule.column);
    if (type === undefined) continue;
    const target = rule.target ?? "cell";
    const match = makeMatcher(rule.when.op, type, rule.when.value);
    if ((rule.style ?? "tone") === "bar") {
      if (target === "row" || rule.max === undefined) continue;
      compiled.push({
        column: rule.column,
        match,
        target,
        tone: undefined,
        bar: { min: rule.min ?? 0, max: rule.max },
      });
    } else {
      if (rule.tone === undefined) continue;
      compiled.push({ column: rule.column, match, target, tone: rule.tone, bar: undefined });
    }
  }
  if (compiled.length === 0) return undefined;
  const rowRules = compiled.filter((c) => c.target === "row");
  const cellRules = compiled.filter((c) => c.target === "cell");
  const rowTone = (row: Row): Tone | undefined =>
    rowRules.find((c) => c.match(row[c.column]))?.tone;
  return {
    row: rowTone,
    cell(row, column) {
      // m3.md 3.11: rules are read top-down and a cell uses only the first one that hits it, a bar or a
      // tone, never both; that rule overrides the row's, and a cell with no hit gets the row's tone.
      const hit = cellRules.find((c) => c.column === column && c.match(row[column]));
      if (hit === undefined) {
        const tone = rowTone(row);
        return tone ? { tone } : {};
      }
      if (hit.bar) return { bar: barFraction(row[column], hit.bar.min, hit.bar.max) };
      return hit.tone ? { tone: hit.tone } : {};
    },
  };
}
