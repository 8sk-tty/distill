import { z } from "zod";
import { formatSchema } from "../format.ts";

export const sentimentSchema = z.enum(["positive", "negative", "neutral"]);
const sortItem = z.strictObject({ field: z.string().min(1), dir: z.enum(["asc", "desc"]) });

export const gridPropsSchema = z.strictObject({ columns: z.literal(12).optional() });

export const stackPropsSchema = z.strictObject({
  direction: z.enum(["vertical", "horizontal"]).optional(),
  gap: z.enum(["none", "sm", "md", "lg"]).optional(),
  align: z.enum(["start", "center", "end", "stretch"]).optional(),
});

export const sectionPropsSchema = z.strictObject({ numbered: z.boolean().optional() });

export const switchPropsSchema = z.strictObject({
  control: z.enum(["tabs", "select", "segmented"]),
  label: z.string().optional(),
  printAs: z.enum(["all", "current", "hide"]).optional(),
  defaultValue: z.string().optional(),
});

export const comparisonSchema = z.strictObject({
  label: z.string().optional(),
  value: z.number(),
  kind: z.enum(["relative", "absolute"]),
  format: formatSchema.optional(),
  sentiment: sentimentSchema.optional(),
});

export const kpiItemSchema = z.strictObject({
  label: z.string(),
  value: z.number().nullable(),
  format: formatSchema.optional(),
  sentiment: sentimentSchema.optional(),
  comparisons: z.array(comparisonSchema).optional(),
});

export const kpiGridPropsSchema = z.strictObject({ items: z.array(kpiItemSchema) });

export const CHART_TYPES = [
  "bar",
  "line",
  "area",
  "pie",
  "donut",
  "scatter",
  "heatmap",
  "funnel",
  "waterfall",
] as const;

export const chartPropsSchema = z.strictObject({
  chartType: z.enum(CHART_TYPES),
  x: z.string().min(1),
  series: z
    .array(
      z.strictObject({
        field: z.string().min(1),
        label: z.string().optional(),
        format: formatSchema.optional(),
      }),
    )
    .min(1),
  stacked: z.boolean().optional(),
});

/** A total computed by the batch job; the renderer never adds rows up (ADR 0001). */
export const totalValueSchema = z.union([z.string(), z.number(), z.null()]);

export const tablePropsSchema = z.strictObject({
  columns: z.array(z.string()).optional(),
  defaultSort: z.array(sortItem).optional(),
  totalRow: z
    .strictObject({
      label: z.string().optional(),
      values: z.record(z.string(), totalValueSchema),
    })
    .optional(),
  frozenColumns: z.number().int().nonnegative().optional(),
  mobile: z.enum(["scroll", "cards"]).optional(),
  csv: z.boolean().optional(),
});

const textItem = z.strictObject({ text: z.string() });

/** Document-side insight props: lists may be omitted or null. */
export const insightPropsSchema = z.strictObject({
  summary: z.string(),
  highlights: z.array(textItem).nullable().optional(),
  concerns: z.array(textItem).nullable().optional(),
});

/**
 * Generator-side insight schema for LLM strict structured output (ADR 0002, frozen in v0.1).
 * Every key is required, absence is `null`, and no additional properties are allowed.
 * Wrap the result as `{ id, type: "insight", props }`. Do not derive it from `insightPropsSchema`.
 */
export const insightSchema = z.strictObject({
  summary: z.string(),
  highlights: z.array(textItem).nullable(),
  concerns: z.array(textItem).nullable(),
});

export const markdownPropsSchema = z.strictObject({ content: z.string() });

export type Sentiment = z.output<typeof sentimentSchema>;
export type Comparison = z.output<typeof comparisonSchema>;
export type KpiItem = z.output<typeof kpiItemSchema>;
export type ChartType = (typeof CHART_TYPES)[number];
export type InsightGeneration = z.output<typeof insightSchema>;
