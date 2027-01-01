// Strict validation and the list of problems, shared by build.mjs and validate.mjs.
import { safeParseDocument } from "@8sk-tty/distill-schema";

/**
 * Prints every diagnostic of the document and returns whether there was no error. Strict mode makes nearly
 * every problem an error; what stays a warning, such as a size over the recommended one, is only printed.
 */
export function check(document) {
  const result = safeParseDocument(document, { strict: true });
  for (const { severity, code, path, message } of result.diagnostics) {
    console.error(`${severity} ${code} ${path.join(".")}: ${message}`);
  }
  return result.success && result.diagnostics.every((d) => d.severity !== "error");
}
