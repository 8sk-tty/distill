import { safeParseDocument } from "@8sk-tty/distill-schema";

/** Throws on a document that strict mode does not accept as it is. */
export function check(document: unknown): unknown {
  const result = safeParseDocument(document, { strict: true });
  if (!result.success || result.diagnostics.length > 0) {
    throw new Error(result.diagnostics.map((d) => `${d.code}: ${d.message}`).join("\n"));
  }
  return document;
}
