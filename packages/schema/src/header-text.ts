import { z } from "zod";

/** No C0/C1 controls, line or paragraph separators, or bidi controls. */
// oxlint-disable-next-line eslint/no-control-regex -- control characters are what this rejects
const ONE_LINE = /^[^\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028-\u202E\u2066-\u2069]*$/u;

const limits = new WeakMap<object, number>();

/**
 * One line of 1 to `max` characters for page headers and footers (ADR 0002 D). Characters are
 * code points, as JSON Schema `maxLength` counts them; Zod's `.max()` counts UTF-16 code units.
 */
export function headerText(max: number) {
  const schema = z
    .string()
    .regex(ONE_LINE, "Control, line-break and bidi characters are not allowed")
    .refine((s) => {
      const length = [...s].length;
      return length >= 1 && length <= max;
    }, `Expected 1 to ${max} characters`);
  limits.set(schema, max);
  return schema;
}

/** `toJSONSchema` override hook: refinements are not emitted, so the length limits are added here. */
export function applyHeaderTextLimits(ctx: {
  zodSchema: unknown;
  jsonSchema: Record<string, unknown>;
}): void {
  const max = limits.get(ctx.zodSchema as object);
  if (max === undefined) return;
  ctx.jsonSchema.minLength = 1;
  ctx.jsonSchema.maxLength = max;
}
