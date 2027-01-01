import { safeParseDocument } from "@8sk-tty/distill-schema";

/** Throws on a document that is larger than the recommended sizes. */
export function checkSize(document: unknown): void {
  const over = safeParseDocument(document, { strict: true }).diagnostics.filter((d) =>
    d.code.endsWith("_over_recommended"),
  );
  if (over.length > 0) throw new Error(over.map((d) => d.message).join("\n"));
}
