import type { DiagnosticPath } from "@8sk-tty/distill-schema";
import type { FileResult } from "./validate.ts";

/** `["root", "children", 2]` → `root.children[2]`. */
function formatPath(path: DiagnosticPath): string {
  let out = "";
  for (const part of path)
    out += typeof part === "number" ? `[${part}]` : out === "" ? part : `.${part}`;
  return out === "" ? "(document)" : out;
}

/**
 * File names and messages carry text from outside (ids, keys, type names). Control, line-breaking
 * and bidirectional characters are shown escaped, so a document cannot drive the terminal or fake
 * lines of output.
 */
export function printable(text: string): string {
  return text.replace(
    /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

export function formatResult(result: FileResult): string {
  const lines = [`${result.file}: ${result.valid ? "OK" : "INVALID"}`];
  if (result.error) lines.push(`  error  ${result.error.message}`);
  for (const d of result.diagnostics)
    lines.push(`  ${d.severity.padEnd(7)}  ${formatPath(d.path)}  ${d.code}  ${d.message}`);
  if (result.unchecked.length > 0) {
    lines.push("  Not checked (the CLI cannot validate the props of custom blocks):");
    for (const d of result.unchecked) lines.push(`    ${formatPath(d.path)}  ${d.message}`);
  }
  if (result.advisories.length > 0) {
    lines.push("  Advisory (does not affect the result):");
    for (const a of result.advisories) lines.push(`    ${a.message}`);
  }
  return `${lines.map(printable).join("\n")}\n`;
}
