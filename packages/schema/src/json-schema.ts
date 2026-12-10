import { z } from "zod";
import { insightSchema } from "./blocks/props.ts";
import { documentSchema, type DocumentSchemaOptions } from "./document.ts";
import { applyExtensionKeys } from "./extensible.ts";
import { applyHeaderTextLimits } from "./header-text.ts";

export const SCHEMA_URL = "https://8sk-tty.github.io/distill/schema/v1.json";

export type JSONSchema = Record<string, unknown>;

/**
 * The published JSON Schema of a document (strict: unknown keys are rejected, `x-*` allowed
 * on documents, blocks, datasets and columns). Pass `blocks` to include registered custom blocks.
 */
export function toJSONSchema(options: DocumentSchemaOptions = {}): JSONSchema {
  const { $schema, ...rest } = z.toJSONSchema(documentSchema(options), {
    target: "draft-2020-12",
    io: "input",
    unrepresentable: "any",
    override: (ctx) => {
      applyExtensionKeys(ctx as never);
      applyHeaderTextLimits(ctx as never);
    },
  }) as JSONSchema;
  // The public $id belongs to the published schema only; a schema with custom blocks is a different schema.
  const id = options.blocks && options.blocks.length > 0 ? {} : { $id: SCHEMA_URL };
  return { $schema, ...id, title: "Distill document (schema v1)", ...rest };
}

/**
 * JSON Schema of `insightSchema`, for LLM strict structured output.
 * No `$schema` key, since some providers reject it.
 */
export function insightJsonSchema(): JSONSchema {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(insightSchema, {
    target: "draft-2020-12",
    io: "output",
  }) as JSONSchema;
  return rest;
}
