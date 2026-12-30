import type { DiagnosticPath } from "@8sk-tty/distill-schema";
import type { FileResult } from "./validate.ts";

/** `["root", "children", 2]` → `root.children[2]`. */
function formatPath(path: DiagnosticPath): string {
  let out = "";
  for (const part of path)
    out += typeof part === "number" ? `[${part}]` : out === "" ? part : `.${part}`;
  return out === "" ? "(document)" : out;
}

const unicodeEscape = (c: string) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`;

/** CI services read commands out of a log: `##[…]` or `##vso[…]` anywhere in a line. */
const LOG_COMMAND = /#(?=#)/g;

/**
 * One line of output. File names and messages carry text from outside (ids, keys, type names).
 * Control, line-breaking and bidirectional characters are shown escaped, so a document cannot drive
 * the terminal or fake lines of output, and so is what a CI service would read as a command.
 */
export function printable(line: string): string {
  return (
    line
      .replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, unicodeEscape)
      .replace(LOG_COMMAND, unicodeEscape)
      // `::name::` is a command only at the start of a line.
      .replace(/^(\s*):(?=:)/, (_, space: string) => `${space}${unicodeEscape(":")}`)
  );
}

/**
 * The same protection for `--json`. `JSON.stringify` escapes U+0000 to U+001F but leaves these raw.
 * They only occur inside strings, so escaping them changes neither the values nor the layout.
 */
export function printableJson(value: unknown): string {
  return JSON.stringify(value, null, 2)
    .replace(/[\u{7f}-\u{9f}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, unicodeEscape)
    .replace(LOG_COMMAND, unicodeEscape);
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
