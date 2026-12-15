import { z } from "zod";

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
 * (m3.md §3.14, ADR 0001). This is the shape only; whether the types fit the columns is checked
 * when the document is read.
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
