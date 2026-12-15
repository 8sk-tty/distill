import { z } from "zod";
import { makeMatcher, opValueProblem, sortRows, type CompareOp } from "./compare.ts";
import type { Column, Row } from "./dataset.ts";

export const TRANSFORM_FILTER_OPS = [
  "eq",
  "ne",
  "in",
  "gt",
  "gte",
  "lt",
  "lte",
  "contains",
] as const;

const filterValue = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z
    .array(z.union([z.string(), z.number()]))
    .min(1)
    .max(100),
]);

/**
 * What a chart or table shows of an inline dataset: rows chosen, ordered and cut, never summed
 * (m3.md §3.14, ADR 0001). This is the shape only. Whether the columns exist and the types fit is
 * checked by `checkTransform` (the parser reports it) and applied by `applyTransform`.
 */
export const transformSchema = z.strictObject({
  filter: z
    .array(
      z.strictObject({
        field: z.string().min(1),
        op: z.enum(TRANSFORM_FILTER_OPS),
        value: filterValue,
      }),
    )
    .max(10)
    .optional(),
  sort: z
    .array(z.strictObject({ field: z.string().min(1), dir: z.enum(["asc", "desc"]) }))
    .max(5)
    .optional(),
  limit: z.int().min(1).max(10_000).optional(),
  pick: z.array(z.string()).optional(),
});

export type Transform = z.output<typeof transformSchema>;

export interface TransformProblem {
  code: "column_not_found" | "transform_invalid";
  /** Relative to the transform: `["filter", 0, "field"]`, `["filter", 1]`, `["sort", 0, "field"]`, `["pick", 2]`. */
  path: (string | number)[];
  message: string;
}

export interface CheckedTransform {
  /** The transform without the parts that cannot apply, or undefined when nothing is left of it. */
  transform: Transform | undefined;
  problems: TransformProblem[];
}

/**
 * Checks `transform` against the columns of an inline dataset (m3.md 3.14): an unknown column is
 * `column_not_found` and a condition whose op or value does not fit the column's type is
 * `transform_invalid`; each is dropped on its own. The parser reports the problems; `applyTransform`
 * runs the rest. A transform that was empty stays as it is; one that lost every part is undefined.
 * @internal
 */
export function checkTransform(columns: readonly Column[], transform: Transform): CheckedTransform {
  const typeOf = new Map(columns.map((c) => [c.key, c.type] as const));
  const problems: TransformProblem[] = [];
  const out: Transform = {};
  const unknownColumn = (path: (string | number)[], key: string) =>
    problems.push({
      code: "column_not_found",
      path,
      message: `"${key}" is not a column of the dataset`,
    });
  if (transform.filter) {
    const kept: NonNullable<Transform["filter"]> = [];
    transform.filter.forEach((condition, i) => {
      const type = typeOf.get(condition.field);
      if (type === undefined) return unknownColumn(["filter", i, "field"], condition.field);
      const problem = opValueProblem(condition.op, type, condition.value);
      if (problem !== undefined)
        return problems.push({
          code: "transform_invalid",
          path: ["filter", i],
          message: `filter "${condition.field}" ${condition.op}: ${problem}`,
        });
      kept.push(condition);
    });
    if (kept.length > 0) out.filter = kept;
  }
  if (transform.sort) {
    const kept: NonNullable<Transform["sort"]> = [];
    transform.sort.forEach((key, i) => {
      if (typeOf.has(key.field)) kept.push(key);
      else unknownColumn(["sort", i, "field"], key.field);
    });
    if (kept.length > 0) out.sort = kept;
  }
  if (transform.limit !== undefined) out.limit = transform.limit;
  if (transform.pick) {
    const kept: string[] = [];
    transform.pick.forEach((key, i) => {
      if (!typeOf.has(key)) unknownColumn(["pick", i], key);
      else if (!kept.includes(key)) kept.push(key);
    });
    if (kept.length > 0) out.pick = kept;
  }
  const dropped = problems.length > 0;
  return { transform: dropped && Object.keys(out).length === 0 ? undefined : out, problems };
}

export interface TransformOptions {
  /** Locale of the string comparison of `sort` (default "en-US", so the result does not depend on the machine). */
  locale?: string | undefined;
}

/**
 * Runs `transform` on an inline dataset: filter (AND), then sort, then limit, then pick, in that
 * fixed order (m3.md 3.14). Never sums and never adds a column (ADR 0001). The input is not mutated.
 *
 * - `filter` / `sort` use the table's rules: a missing cell matches no comparison and sorts last, the
 *   sort is stable, `contains` ignores case.
 * - `pick` narrows and orders the returned `columns`. The rows are the same objects, not copies, so a
 *   row detail or an export can still read the other columns.
 * - A part that cannot apply (unknown column, op that does not fit the type) is skipped, not thrown;
 *   the parser has already reported it (`checkTransform`).
 *
 * The result is the dataset itself when there is nothing to do.
 */
export function applyTransform(
  dataset: { columns: readonly Column[]; rows: readonly Row[] },
  transform: Transform | undefined,
  options: TransformOptions = {},
): { columns: readonly Column[]; rows: readonly Row[] } {
  if (!transform) return dataset;
  const { transform: t } = checkTransform(dataset.columns, transform);
  if (!t) return dataset;
  const typeOf = new Map(dataset.columns.map((c) => [c.key, c.type] as const));
  let rows = dataset.rows;
  if (t.filter) {
    const matchers = t.filter.map((c) => ({
      key: c.field,
      match: makeMatcher(c.op as CompareOp, typeOf.get(c.field) as Column["type"], c.value),
    }));
    rows = rows.filter((row) => matchers.every((m) => m.match(row[m.key])));
  }
  if (t.sort) rows = sortRows(rows, dataset.columns, t.sort, { locale: options.locale }).rows;
  if (t.limit !== undefined && t.limit < rows.length) rows = rows.slice(0, t.limit);
  let columns = dataset.columns;
  if (t.pick) {
    const byKey = new Map(dataset.columns.map((c) => [c.key, c] as const));
    columns = t.pick.map((key) => byKey.get(key) as Column);
  }
  return { columns, rows };
}
