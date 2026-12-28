/* oxlint-disable eslint/no-control-regex -- the two patterns below exist to reject control characters */
import { z } from "zod";

/** No C0/C1 controls, line or paragraph separators, or bidi controls. */
const ONE_LINE = /^[^\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028-\u202E\u2066-\u2069]*$/u;

/**
 * Like `ONE_LINE`, but line breaks are allowed: notes of several lines. A line feed (U+000A) is
 * allowed, and so is a carriage return (U+000D) when a line feed follows it (CRLF, as a Windows
 * batch job writes it). A lone carriage return is rejected.
 */
const MULTI_LINE =
  /^(?:[^\u0000-\u0009\u000B-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028-\u202E\u2066-\u2069]|\u000D(?=\u000A))*$/u;

/** Like `ONE_LINE`, but a line feed (U+000A) is allowed and nothing else is: no CR, no CRLF. */
const LF_ONLY =
  /^[^\u0000-\u0009\u000B-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028-\u202E\u2066-\u2069]*$/u;

interface Limit {
  min: number;
  max: number;
}

const limits = new WeakMap<object, Limit>();

/** Whether `s` has more than `max` code points, counting no further. Not from limits.ts: a cycle. */
function exceeds(s: string, max: number): boolean {
  if (s.length <= max) return false;
  let count = 0;
  for (const _ of s) if (++count > max) return true;
  return false;
}

interface TextOptions {
  min: number;
  max: number;
  /** Rejects text that does not match. Text over `max` is not matched against it. */
  pattern?: { regex: RegExp; message: string };
}

/**
 * Text of `min` to `max` characters. Characters are code points, as JSON Schema `minLength` /
 * `maxLength` count them; Zod's `.min()` / `.max()` count UTF-16 code units. The limits are
 * written into the JSON Schema by `applyHeaderTextLimits`.
 */
export function limitedText({ min, max, pattern }: TextOptions) {
  let schema: z.ZodString = z.string();
  // The engine can overflow matching a text of megabytes, which the length rejects anyway.
  if (pattern) {
    const when = ({ value }: { value: unknown }) =>
      typeof value === "string" && !exceeds(value, max);
    // `when` is read from the check's definition; the factory's parameter type does not list it.
    const params = { error: pattern.message, when };
    schema = schema.check(z.regex(pattern.regex, params));
  }
  const refined = schema.refine((s) => {
    // A UTF-16 length is at least the code point count, and at most twice it.
    if (s.length < min) return false;
    if (s.length <= max && min <= 1) return true;
    if (exceeds(s, max)) return false;
    return min <= 1 || [...s].length >= min;
  }, `Expected ${min} to ${max} characters`);
  limits.set(refined, { min, max });
  return refined;
}

/** One line of 1 to `max` characters for page headers and footers (ADR 0002 D) and `source`. */
export function headerText(max: number) {
  return limitedText({
    min: 1,
    max,
    pattern: {
      regex: ONE_LINE,
      message: "Control, line-break and bidi characters are not allowed",
    },
  });
}

/** 1 to `max` characters over several lines (`footnote`): line feeds (and CRLF) are allowed, other controls are not. */
export function multiLineText(max: number) {
  return limitedText({
    min: 1,
    max,
    pattern: { regex: MULTI_LINE, message: "Control and bidi characters are not allowed" },
  });
}

/** 1 to `max` characters over several lines (`section.props.notes`): line feeds are the only control character allowed (a CR, even in a CRLF, is rejected). */
export function lineFeedText(max: number) {
  return limitedText({
    min: 1,
    max,
    pattern: {
      regex: LF_ONLY,
      message: "Control (except line feed) and bidi characters are not allowed",
    },
  });
}

/** `toJSONSchema` override hook: refinements are not emitted, so the length limits are added here. */
export function applyHeaderTextLimits(ctx: {
  zodSchema: unknown;
  jsonSchema: Record<string, unknown>;
}): void {
  const limit = limits.get(ctx.zodSchema as object);
  if (limit === undefined) return;
  if (limit.min > 0) ctx.jsonSchema.minLength = limit.min;
  ctx.jsonSchema.maxLength = limit.max;
}
