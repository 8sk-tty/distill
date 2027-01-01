import { safeParseDocument } from "@8sk-tty/distill-schema";

/** Throws on a document that strict mode does not accept. Warnings are only printed. */
export function check(document: unknown): unknown {
  const result = safeParseDocument(document, { strict: true });
  const lines = (severity: "error" | "warning") =>
    result.diagnostics
      .filter((d) => d.severity === severity)
      .map((d) => `${d.code}: ${d.message}`)
      .join("\n");
  if (!result.success || lines("error") !== "") throw new Error(lines("error"));
  if (lines("warning") !== "") console.warn(lines("warning"));
  return document;
}
