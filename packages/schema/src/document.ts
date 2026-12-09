import { z } from "zod";
import {
  buildBlockSchemas,
  buildCustomVariant,
  type BlockInput,
  type ContainerBlockInput,
  type SchemaBlockDefinition,
} from "./blocks/schemas.ts";
import { datasetSchema, type Dataset } from "./dataset.ts";
import { extensible } from "./extensible.ts";
import { filterSchema, type Filter } from "./filter.ts";
import { semverSchema } from "./semver.ts";

export const metaSchema = z.strictObject({
  title: z.string(),
  subtitle: z.string().optional(),
  generatedAt: z.iso.datetime({ offset: true }).optional(),
  locale: z.string().min(1).optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/, "ISO 4217 code in upper case")
    .optional(),
  timezone: z.string().min(1).optional(),
});

export type Meta = z.output<typeof metaSchema>;

/** Top-level fields other than the tree; used by the tolerant parser for the envelope. */
export const envelopeSchema = extensible({
  $schema: z.string().optional(),
  version: z.literal("1"),
  minRenderer: semverSchema.optional(),
  meta: z.unknown(),
  datasets: z.unknown().optional(),
  filters: z.unknown().optional(),
  root: z.unknown(),
});

export interface DocumentSchemaOptions {
  /** Registered custom blocks. When given, only these custom block names are valid. */
  blocks?: readonly SchemaBlockDefinition[];
}

let cachedDefault: z.ZodType | undefined;

/**
 * The strict authoring schema of a whole document (the recursive tree).
 * Used for the published JSON Schema and the Zod/Ajv parity test. The runtime parser
 * (`safeParseDocument`) validates block by block instead and never fails on one bad block.
 */
export function documentSchema(options: DocumentSchemaOptions = {}): z.ZodType<DistillDocument> {
  const blocks = options.blocks ?? [];
  if (blocks.length === 0 && cachedDefault) return cachedDefault as z.ZodType<DistillDocument>;

  let blockUnion: z.ZodType;
  const children = z.array(z.lazy(() => blockUnion));
  const s = buildBlockSchemas(children);
  const customs = blocks.length > 0 ? blocks.map(buildCustomVariant) : [s.custom];
  blockUnion = z.union([
    s.grid,
    s.switch,
    s.kpi_grid,
    s.chart,
    s.table,
    s.insight,
    s.markdown,
    ...customs,
  ]);

  const schema = extensible({
    $schema: z.string().optional(),
    version: z.literal("1"),
    minRenderer: semverSchema.optional(),
    meta: metaSchema,
    datasets: z.record(z.string(), datasetSchema).optional(),
    filters: z.array(filterSchema).optional(),
    root: z.union([s.grid, s.switch]),
  });
  if (blocks.length === 0) cachedDefault = schema;
  return schema as unknown as z.ZodType<DistillDocument>;
}

/** A Distill document as written by a batch job (schema v1). `x-*` keys are allowed but untyped. */
export interface DistillDocument {
  $schema?: string;
  version: "1";
  minRenderer?: string;
  meta: Meta;
  datasets?: Record<string, Dataset>;
  filters?: Filter[];
  root: ContainerBlockInput;
}

export type { BlockInput };
