import { z } from "zod";
import { cellSchema, type Cell } from "../dataset.ts";
import { formatSchema } from "../format.ts";
import { limitedText, lineFeedText } from "../header-text.ts";

/** Free text of `min` to `max` characters, counted as code points (the JSON Schema count). */
const text = (min: number, max: number) => limitedText({ min, max });

export const sentimentSchema = z.enum(["positive", "negative", "neutral"]);
const sortItem = z.strictObject({ field: z.string().min(1), dir: z.enum(["asc", "desc"]) });

export const gridPropsSchema = z.strictObject({ columns: z.literal(12).optional() });

export const stackPropsSchema = z.strictObject({
  direction: z.enum(["vertical", "horizontal"]).optional(),
  gap: z.enum(["none", "sm", "md", "lg"]).optional(),
  align: z.enum(["start", "center", "end", "stretch"]).optional(),
});

export const sectionPropsSchema = z.strictObject({
  numbered: z.boolean().optional(),
  /** The section can be closed; the screen only (m3.md §3.12). */
  collapsible: z.boolean().optional(),
  defaultOpen: z.boolean().optional(),
  /** Sections with the same group have one open at a time. */
  accordionGroup: text(1, 50).optional(),
  /** Speaker notes of the slide this section makes: plain text, paragraphs split on a line feed (m4.md §3.5). */
  notes: lineFeedText(2000).optional(),
});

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

/** A target computed by the batch job; `achievement` is a ratio (0.92 = 92%), never derived here (ADR 0001). */
export const kpiTargetSchema = z.strictObject({
  value: z.number(),
  label: text(1, 50).optional(),
  format: formatSchema.optional(),
  achievement: z.number().optional(),
});

export const sparklineSchema = z.strictObject({
  values: z.array(z.number().nullable()).min(2).max(366),
});

export const kpiItemSchema = z.strictObject({
  label: z.string(),
  value: z.number().nullable(),
  format: formatSchema.optional(),
  sentiment: sentimentSchema.optional(),
  // More than 3 are valid; the renderer shows the first 3.
  comparisons: z.array(comparisonSchema).optional(),
  target: kpiTargetSchema.optional(),
  sparkline: sparklineSchema.optional(),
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

const axisOptionsSchema = z.strictObject({
  label: text(1, 50).optional(),
  format: formatSchema.optional(),
  min: z.number().optional(),
  max: z.number().optional(),
});

export const referenceLineSchema = z.strictObject({
  axis: z.enum(["x", "primary", "secondary"]).optional(),
  value: z.union([z.number(), z.string()]),
  label: text(1, 50).optional(),
  tone: z.enum(["neutral", "positive", "negative", "warning"]).optional(),
});

export const annotationSchema = z.strictObject({
  x: z.union([z.string(), z.number()]),
  series: z.string().optional(),
  text: text(1, 100),
});

// Whether an option fits the chartType is checked when the document is read, not here: a pie or donut
// keeps its first series and ignores `series[].axis`, `referenceLines` and `annotations` (and `centerValue`
// on a pie); `series[].type` is only for bar, line and area. Each ignored option gives `chart_option_ignored`.
export const chartPropsSchema = z.strictObject({
  chartType: z.enum(CHART_TYPES),
  /**
   * A click on a data point selects its value in this filter (m5.md §3.1). `field` is the column
   * the value is taken from (default `x`).
   */
  crossFilter: z
    .strictObject({ filter: z.string().min(1), field: z.string().min(1).optional() })
    .optional(),
  x: z.string().min(1),
  series: z
    .array(
      z.strictObject({
        field: z.string().min(1),
        label: z.string().optional(),
        format: formatSchema.optional(),
        /** Combination charts: the series' own type (default: the chartType). */
        type: z.enum(["bar", "line", "area"]).optional(),
        /** Two axes: which one the series is read on (default primary). */
        axis: z.enum(["primary", "secondary"]).optional(),
      }),
    )
    .min(1),
  stacked: z.boolean().optional(),
  axes: z
    .strictObject({
      primary: axisOptionsSchema.optional(),
      secondary: axisOptionsSchema.optional(),
    })
    .optional(),
  referenceLines: z.array(referenceLineSchema).max(10).optional(),
  annotations: z.array(annotationSchema).max(20).optional(),
  /** pie / donut: the column of shares (ratios) written by the batch job. */
  percentField: z.string().min(1).optional(),
  /** donut only: the value shown in the middle. */
  centerValue: z
    .strictObject({
      value: z.number().nullable(),
      label: z.string().optional(),
      format: formatSchema.optional(),
    })
    .optional(),
  /** Write each value near its mark. The renderer's default is false. */
  dataLabels: z.boolean().optional(),
  /** Where the legend goes; "none" hides it. The renderer's default is "auto". */
  legend: z.enum(["auto", "top", "bottom", "none"]).optional(),
  /** Gridlines; "both" adds those of the category axis. Without it, scatter draws both directions and the others "horizontal". */
  grid: z.enum(["horizontal", "both", "none"]).optional(),
  /** Text for readers who cannot see the chart. */
  alt: text(1, 1000).optional(),
  /** heatmap: the column of the rows (string or date); `x` is the columns. */
  y: z.string().min(1).optional(),
  /** scatter: the column (number) that sizes each point. */
  size: z.string().min(1).optional(),
  /** scatter: the column (string) with the name shown in the tooltip. */
  pointLabel: z.string().min(1).optional(),
  /** funnel: the column (number) of the rate between steps, written by the batch job. */
  conversion: z.string().min(1).optional(),
  /** waterfall: the column (number) of the running total shown on each bar, written by the batch job. */
  cumulative: z.string().min(1).optional(),
  /** waterfall: the column (boolean) that marks a bar as a total (it starts at 0). */
  totalFlag: z.string().min(1).optional(),
});

/** A total computed by the batch job; the renderer never adds rows up (ADR 0001). */
export const totalValueSchema = z.union([z.string(), z.number(), z.null()]);

export const groupBySchema = z.strictObject({
  field: z.string().min(1),
  dir: z.enum(["asc", "desc"]).optional(),
  /** Subtotals computed by the batch job, one per group (like `totalRow`). */
  subtotals: z
    .array(
      z.strictObject({
        group: z.union([z.string(), z.number(), z.boolean(), z.null()]),
        values: z.record(z.string(), totalValueSchema),
      }),
    )
    .max(1000)
    .optional(),
});

export const CONDITION_OPS = ["eq", "ne", "gt", "gte", "lt", "lte"] as const;

export const conditionalFormatSchema = z.strictObject({
  column: z.string().min(1),
  when: z.union([
    z.strictObject({ op: z.enum(CONDITION_OPS), value: z.union([z.string(), z.number()]) }),
    // Both ends are included. A pair, as in m3.md §3.11 ([number, number]).
    z.strictObject({ op: z.literal("between"), value: z.array(z.number()).length(2) }),
  ]),
  style: z.enum(["tone", "bar"]).optional(),
  tone: z.enum(["positive", "negative", "warning", "neutral", "emphasis"]).optional(),
  target: z.enum(["cell", "row"]).optional(),
  max: z.number().optional(),
  min: z.number().optional(),
});

export const rowDetailSchema = z.strictObject({
  columns: z.array(z.string()).min(1).max(20),
  print: z.enum(["hide", "expanded"]).optional(),
});

/** A column made of a row's numbers, drawn as a small chart in each row (m4.md §3.10). Which columns it reads is checked when the document is read. */
export const tableSparklineSchema = z.strictObject({
  /** The key of the column it makes; it must not be a key of the dataset. */
  key: z.string().min(1),
  /** The heading; `key` when it is left out. */
  label: text(1, 50).optional(),
  /** Number columns, left to right: 2 to 60. */
  columns: z.array(z.string()),
  /** The renderer's default is "line". */
  kind: z.enum(["line", "bar"]).optional(),
});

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
  groupBy: groupBySchema.optional(),
  conditionalFormats: z.array(conditionalFormatSchema).max(20).optional(),
  rowDetail: rowDetailSchema.optional(),
  sparklines: z.array(tableSparklineSchema).max(10).optional(),
});

const textItem = z.strictObject({ text: z.string() });

export const textFormatSchema = z.enum(["text", "markdown"]);

/** Where a text came from: written by the AI, confirmed by a person, or changed by a person (m3.md §3.17). */
export const reviewStatusSchema = z.enum(["ai", "reviewed", "edited"]);

/** The AI's text before a person edited it. */
export const insightOriginalSchema = z.strictObject({
  summary: z.string(),
  highlights: z.array(textItem).nullable().optional(),
  concerns: z.array(textItem).nullable().optional(),
  format: textFormatSchema.optional(),
});

/** Document-side insight props: lists may be omitted or null. */
/** The columns a claim picks its row by. `z.record` would skip a "__proto__" column, so this checks the object itself. */
const claimWhereSchema = z
  .custom<Record<string, Cell>>((value) => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const cells = Object.values(value);
    return (
      cells.length >= 1 && cells.length <= 10 && cells.every((c) => cellSchema.safeParse(c).success)
    );
  }, "Expected 1 to 10 columns, each with a string, a number, a boolean or null")
  .meta({
    type: "object",
    minProperties: 1,
    maxProperties: 10,
    additionalProperties: { type: ["string", "number", "boolean", "null"] },
  });

/** A number the insight text states, to be compared with the data (m6.md §3.3). Not in `insightSchema`. */
export const claimSchema = z.strictObject({
  /** A note of which number in the text this is; not compared. */
  text: text(1, 200).optional(),
  dataset: z.string().min(1),
  where: claimWhereSchema,
  field: z.string().min(1),
  value: z.number(),
  /** The absolute difference allowed (default 0). */
  tolerance: z.number().min(0).optional(),
});
export type Claim = z.output<typeof claimSchema>;

/** The props of `repeat` (m6.md §3.2). `template` is checked as a block of its own. */
export function repeatPropsSchema<T extends z.ZodType>(template: T) {
  return z.strictObject({
    by: z.string().min(1),
    template,
    values: z
      .array(z.union([z.string(), z.number(), z.boolean()]))
      .min(1)
      .max(100)
      .optional(),
    max: z.int().min(1).max(100).optional(),
    columns: z.int().min(1).max(6).optional(),
  });
}

export const insightPropsSchema = z.strictObject({
  summary: z.string(),
  highlights: z.array(textItem).nullable().optional(),
  concerns: z.array(textItem).nullable().optional(),
  format: textFormatSchema.optional(),
  /** Blocks the insight rests on; a ref to a block that is not in the document is dropped when it is read (`insight_ref_not_found`). */
  refs: z
    .array(z.strictObject({ blockId: z.string().min(1), label: text(1, 100).optional() }))
    .max(10)
    .optional(),
  reviewStatus: reviewStatusSchema.optional(),
  original: insightOriginalSchema.optional(),
  /** Numbers of the text to compare with the data; a bad entry costs the whole list. */
  claims: z.array(claimSchema).max(50).optional(),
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

export const calloutPropsSchema = z.strictObject({
  tone: z.enum(["info", "warning", "success"]).optional(),
  body: text(1, 10_000),
  format: textFormatSchema.optional(),
  reviewStatus: reviewStatusSchema.optional(),
  original: z.strictObject({ body: z.string(), format: textFormatSchema.optional() }).optional(),
});

/** `data:image/(png|jpeg|webp|gif);base64,…` or `https://…`. No SVG, no http, no relative paths (m3.md §3.6). */
export const IMAGE_SRC_PATTERN =
  // oxlint-disable-next-line eslint/no-control-regex -- control characters are what this rejects
  /^(?:data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}|https:\/\/[^\s\u0000-\u001F\u007F-\u009F]+)$/;
/** The longest `src`, in characters. */
export const IMAGE_SRC_MAX = 3_000_000;

export const imagePropsSchema = z.strictObject({
  src: limitedText({
    min: 1,
    max: IMAGE_SRC_MAX,
    pattern: {
      regex: IMAGE_SRC_PATTERN,
      message: "Expected a base64 image data URI or an https URL",
    },
  }),
  /** Empty for a decorative image. */
  alt: text(0, 500),
  caption: text(1, 500).optional(),
  width: z.int().min(1).max(10_000).optional(),
  height: z.int().min(1).max(10_000).optional(),
});

export const dividerPropsSchema = z.strictObject({ label: text(1, 100).optional() });

export type Sentiment = z.output<typeof sentimentSchema>;
export type Comparison = z.output<typeof comparisonSchema>;
export type KpiItem = z.output<typeof kpiItemSchema>;
export type ChartType = (typeof CHART_TYPES)[number];
export type ReviewStatus = z.output<typeof reviewStatusSchema>;
export type InsightGeneration = z.output<typeof insightSchema>;
