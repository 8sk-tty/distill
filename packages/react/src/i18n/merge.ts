/**
 * `messages` prop merge (design m3.md 3.2; T1). The locale's messages with the prop laid over them:
 * only non-empty string values for keys the locale has are taken. A value that is not a string, or is the empty
 * string (it would blank a label or button), is ignored with `message_invalid` (the base value stays); a key that is not a message is dropped silently, so a
 * prototype key can never get in. The values are text: the UI renders them as text, never as HTML.
 * `{count}`-style placeholders are filled in later by the formatter, so they pass through unchanged.
 */
import type { MergeMessages } from "../internal/contracts.ts";
import type { RendererDiagnostic } from "../types.ts";

export const mergeMessages: MergeMessages = (base, overrides) => {
  if (typeof overrides !== "object" || overrides === null || Array.isArray(overrides)) {
    return { messages: base, diagnostics: [] };
  }
  const merged: Record<string, unknown> = { ...base };
  const diagnostics: RendererDiagnostic[] = [];
  let changed = false;
  for (const key of Object.keys(overrides)) {
    if (!Object.hasOwn(base, key)) continue;
    const value: unknown = (overrides as Record<string, unknown>)[key];
    if (value === undefined) continue;
    if (typeof value !== "string" || value === "") {
      diagnostics.push({
        code: "message_invalid",
        severity: "warning",
        category: "semantic",
        path: ["props", "messages", key],
        message: `The \`messages.${key}\` value is not a non-empty string: it is ignored.`,
      });
      continue;
    }
    merged[key] = value;
    changed = true;
  }
  return { messages: changed ? (merged as unknown as typeof base) : base, diagnostics };
};
