import { z } from "zod";
import { extensible } from "../extensible.ts";
import { headerText, multiLineText } from "../header-text.ts";
import { layoutSchema, printSchema, visibilitySchema } from "../layout.ts";
import { transformSchema } from "../transform.ts";
import {
  calloutPropsSchema,
  chartPropsSchema,
  dividerPropsSchema,
  gridPropsSchema,
  imagePropsSchema,
  insightPropsSchema,
  kpiGridPropsSchema,
  markdownPropsSchema,
  repeatPropsSchema,
  sectionPropsSchema,
  stackPropsSchema,
  switchPropsSchema,
  tablePropsSchema,
} from "./props.ts";

/** A custom block definition that the schema package can validate (React-free). */
export interface SchemaBlockDefinition<P extends z.ZodType = z.ZodType> {
  readonly name: string;
  readonly props: P;
}

export function defineSchemaBlock<P extends z.ZodType>(def: {
  name: string;
  props: P;
}): SchemaBlockDefinition<P> {
  return { name: def.name, props: def.props };
}

export const BLOCK_TYPES = [
  "grid",
  "switch",
  "kpi_grid",
  "chart",
  "table",
  "insight",
  "markdown",
  "custom",
  "stack",
  "section",
  "page_break",
  "callout",
  "image",
  "divider",
  "repeat",
] as const;
/** Blocks that hold `children`. */
export const CONTAINER_TYPES = ["grid", "switch", "stack", "section"] as const;
/** Containers that can be the root of a document (ADR 0002 D-3). */
export const ROOT_TYPES = ["grid", "switch"] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

/**
 * One condition of `when` (m5.md §3.2). `value` is loose on purpose: whether it fits `op` and the
 * filter's type is a semantic check (`when_invalid`).
 */
export const whenConditionSchema = z.strictObject({
  filter: z.string().min(1),
  op: z.enum(["set", "unset", "eq", "in"]),
  value: z.union([z.string(), z.array(z.string())]).optional(),
});
export type WhenCondition = z.output<typeof whenConditionSchema>;

function baseShape() {
  return {
    id: z.string().min(1),
    title: z.string().optional(),
    description: z.string().optional(),
    dataset: z.string().min(1).optional(),
    layout: layoutSchema.optional(),
    visibility: visibilitySchema.optional(),
    print: printSchema.optional(),
    /** Where the data comes from: one line, shown under the block (m3.md §3.8). */
    source: headerText(300).optional(),
    /** A note of several lines, shown under the block. */
    footnote: multiLineText(1000).optional(),
    /** The text shown instead of the default one when the block has no data (m8.md §3.1). */
    emptyMessage: headerText(200).optional(),
    /** Rows a chart or table takes from an inline dataset (m3.md §3.14). */
    transform: transformSchema.optional(),
    /** The block is shown only while every condition holds for the filter values (m5.md §3.2). */
    when: z.array(whenConditionSchema).min(1).max(8).optional(),
  };
}

const chartVariant = <B extends z.ZodRawShape>(base: B) =>
  extensible({ ...base, type: z.literal("chart"), props: chartPropsSchema });

const tableVariant = <B extends z.ZodRawShape>(base: B) =>
  extensible({ ...base, type: z.literal("table"), props: tablePropsSchema.optional() });

const customVariant = <B extends z.ZodRawShape, N extends z.ZodType, P extends z.ZodType>(
  base: B,
  name: N,
  props: P,
) => extensible({ ...base, type: z.literal("custom"), name, props });

/**
 * What `repeat.props.template` accepts in the authoring tree: a chart, a table or a custom block.
 * Its `dataset` (the repeat's is used), `title` and `when` are ignored, so anything goes there.
 */
export function buildTemplateSchema(blocks: readonly SchemaBlockDefinition[]) {
  const base = {
    ...baseShape(),
    dataset: z.unknown().optional(),
    title: z.unknown().optional(),
    when: z.unknown().optional(),
  };
  const customs =
    blocks.length > 0
      ? blocks.map((def) => customVariant(base, z.literal(def.name), def.props))
      : [customVariant(base, z.string().min(1), z.unknown().optional())];
  return z.union([chartVariant(base), tableVariant(base), ...customs]);
}

/**
 * Builds the schema of every block type with the given `children` schema.
 * Node schemas (per-block validation) use `z.array(z.unknown())`; the authoring tree uses the recursive union.
 * `template` is the same split for `repeat.props.template`.
 */
export function buildBlockSchemas<C extends z.ZodType, T extends z.ZodType>(
  children: C,
  template: T,
) {
  const base = baseShape();
  return {
    grid: extensible({
      ...base,
      type: z.literal("grid"),
      props: gridPropsSchema.optional(),
      children,
    }),
    switch: extensible({ ...base, type: z.literal("switch"), props: switchPropsSchema, children }),
    kpi_grid: extensible({ ...base, type: z.literal("kpi_grid"), props: kpiGridPropsSchema }),
    chart: chartVariant({ ...base, dataset: z.string().min(1) }),
    table: tableVariant({ ...base, dataset: z.string().min(1) }),
    insight: extensible({ ...base, type: z.literal("insight"), props: insightPropsSchema }),
    markdown: extensible({ ...base, type: z.literal("markdown"), props: markdownPropsSchema }),
    custom: customVariant(base, z.string().min(1), z.unknown().optional()),
    stack: extensible({
      ...base,
      type: z.literal("stack"),
      props: stackPropsSchema.optional(),
      children,
    }),
    section: extensible({
      ...base,
      type: z.literal("section"),
      props: sectionPropsSchema.optional(),
      children,
    }),
    // No props: writing them is an unknown key.
    page_break: extensible({ ...base, type: z.literal("page_break") }),
    callout: extensible({ ...base, type: z.literal("callout"), props: calloutPropsSchema }),
    image: extensible({ ...base, type: z.literal("image"), props: imagePropsSchema }),
    divider: extensible({
      ...base,
      type: z.literal("divider"),
      props: dividerPropsSchema.optional(),
    }),
    // A leaf: the template is a prop, never a child block.
    repeat: extensible({
      ...base,
      type: z.literal("repeat"),
      dataset: z.string().min(1),
      props: repeatPropsSchema(template),
    }),
  };
}

export function buildCustomVariant(def: SchemaBlockDefinition) {
  return customVariant(baseShape(), z.literal(def.name), def.props);
}

/** Per-block schemas: containers' children are validated one by one afterwards. */
export const nodeSchemas = buildBlockSchemas(
  z.array(z.unknown()),
  z.custom<object>((v) => typeof v === "object" && v !== null && !Array.isArray(v)),
);

type NodeOutput<K extends BlockType> = z.output<(typeof nodeSchemas)[K]>;
type WithoutChildren<T> = Omit<T, "children">;

export type GridBlock = WithoutChildren<NodeOutput<"grid">>;
export type SwitchBlock = WithoutChildren<NodeOutput<"switch">>;
export type KpiGridBlock = NodeOutput<"kpi_grid">;
export type ChartBlock = NodeOutput<"chart">;
export type TableBlock = NodeOutput<"table">;
export type InsightBlock = NodeOutput<"insight">;
export type MarkdownBlock = NodeOutput<"markdown">;
export type CustomBlock = NodeOutput<"custom">;
export type StackBlock = WithoutChildren<NodeOutput<"stack">>;
export type SectionBlock = WithoutChildren<NodeOutput<"section">>;
export type PageBreakBlock = NodeOutput<"page_break">;
export type CalloutBlock = NodeOutput<"callout">;
export type ImageBlock = NodeOutput<"image">;
export type DividerBlock = NodeOutput<"divider">;
type AsTemplate<T> = Omit<T, "dataset" | "title" | "when">;
export type RepeatTemplate =
  | AsTemplate<ChartBlock>
  | AsTemplate<TableBlock>
  | AsTemplate<CustomBlock>;
type RepeatNode = NodeOutput<"repeat">;
export type RepeatBlock = Omit<RepeatNode, "props"> & {
  props: Omit<RepeatNode["props"], "template"> & { template: RepeatTemplate };
};

/** A validated block without its children (see `BlockNode` for the tree). */
export type Block =
  | GridBlock
  | SwitchBlock
  | KpiGridBlock
  | ChartBlock
  | TableBlock
  | InsightBlock
  | MarkdownBlock
  | CustomBlock
  | StackBlock
  | SectionBlock
  | PageBreakBlock
  | CalloutBlock
  | ImageBlock
  | DividerBlock
  | RepeatBlock;

/** Authoring types: a document as written by a batch job. */
export type ContainerBlockInput = (GridBlock | SwitchBlock) & { children: BlockInput[] };
export type BlockInput =
  | ContainerBlockInput
  | ((StackBlock | SectionBlock) & { children: BlockInput[] })
  | PageBreakBlock
  | CalloutBlock
  | ImageBlock
  | DividerBlock
  | RepeatBlock
  | KpiGridBlock
  | ChartBlock
  | TableBlock
  | InsightBlock
  | MarkdownBlock
  | CustomBlock;
