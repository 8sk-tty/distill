import { z } from "zod";

const colSpan = z.int().min(1).max(12);
const overrideShape = {
  colSpan: colSpan.optional(),
  order: z.int().optional(),
};

/** Final v1 shape of `layout` (ADR 0002 B). */
export const layoutSchema = z.strictObject({
  colSpan: colSpan.optional(),
  narrow: z.strictObject({ ...overrideShape, hidden: z.boolean().optional() }).optional(),
  medium: z.strictObject({ ...overrideShape, hidden: z.boolean().optional() }).optional(),
  dashboard: z.strictObject(overrideShape).optional(),
  report: z.strictObject(overrideShape).optional(),
  slides: z
    .strictObject({
      ...overrideShape,
      template: z.enum(["cover", "hero", "two-column", "kpi-chart"]).optional(),
    })
    .optional(),
});

export const modeSchema = z.enum(["dashboard", "report", "slides"]);
export const visibilitySchema = z.array(modeSchema);

export const printSchema = z.strictObject({
  maxRows: z.int().min(0).optional(),
  breakBefore: z.boolean().optional(),
  keepTogether: z.boolean().optional(),
});

export type Layout = z.output<typeof layoutSchema>;
export type Mode = z.output<typeof modeSchema>;
export type PrintOptions = z.output<typeof printSchema>;
