import { z } from "zod";

/**
 * `x-*` extension keys (ADR 0002 A-9) are allowed on exactly four kinds of objects:
 * the document, blocks, datasets and columns. This module owns both halves of that rule:
 * the Zod behaviour (accept `x-*`, reject other unknown keys) and the JSON Schema
 * post-processing (`additionalProperties: false` + `patternProperties: { "^x-": {} }`).
 */

const extensibleSchemas = new WeakSet<object>();

export function isExtensionKey(key: string): boolean {
  return key.startsWith("x-");
}

/**
 * An object that accepts `x-*` keys and rejects every other unknown key with an
 * `unrecognized_keys` issue (the same issue code `z.strictObject` uses).
 * `x-*` values pass through untouched at runtime but are not part of the static type.
 */
export function extensible<S extends z.ZodRawShape>(shape: S): z.ZodObject<S> {
  const known = new Set(Object.keys(shape));
  const schema = z
    .object(shape)
    .catchall(z.unknown())
    .superRefine((value, ctx) => {
      const unknown = Object.keys(value).filter((k) => !known.has(k) && !isExtensionKey(k));
      if (unknown.length > 0) {
        ctx.addIssue({ code: "unrecognized_keys", keys: unknown, input: value } as never);
      }
    });
  extensibleSchemas.add(schema);
  return schema as unknown as z.ZodObject<S>;
}

/** `toJSONSchema` override hook: turns extensible objects into closed objects that allow `^x-`. */
export function applyExtensionKeys(ctx: {
  zodSchema: unknown;
  jsonSchema: Record<string, unknown>;
}): void {
  if (extensibleSchemas.has(ctx.zodSchema as object)) {
    ctx.jsonSchema.additionalProperties = false;
    ctx.jsonSchema.patternProperties = { "^x-": {} };
  }
}
