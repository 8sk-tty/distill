// Text → parsed value (strict JSON) → schema diagnostics with text positions.
import { VERSION } from "@8sk-tty/distill";
import { safeParseDocument, type Diagnostic } from "@8sk-tty/distill-schema";
import { parse, parseTree, printParseErrorCode, type Node, type ParseError } from "jsonc-parser";
import { lineColumn, pathToText, resolveRange, type Position, type Range } from "./position.ts";

export interface ParseIssue extends Range, Position {
  /** `printParseErrorCode` name, e.g. "InvalidSymbol" */
  reason: string;
}

export type Analysis =
  | { ok: true; text: string; value: unknown; tree: Node | undefined }
  | { ok: false; text: string; errors: ParseIssue[] };

/** Strict JSON: no comments, no trailing commas, no empty text. Any error means malformed. */
export function analyze(text: string): Analysis {
  const errors: ParseError[] = [];
  const value: unknown = parse(text, errors, { allowTrailingComma: false, disallowComments: true });
  if (errors.length > 0) {
    return {
      ok: false,
      text,
      errors: errors.map((e) => ({ reason: printParseErrorCode(e.error), offset: e.offset, length: e.length, ...lineColumn(text, e.offset) })),
    };
  }
  return { ok: true, text, value, tree: parseTree(text, [], { allowTrailingComma: false, disallowComments: true }) };
}

export interface LocatedDiagnostic extends Range, Position {
  diagnostic: Diagnostic;
  /** `root.children[0]`; empty for the document itself */
  pathText: string;
}

/** Schema diagnostics of a valid JSON text. The renderer version decides `renderer_too_old`. */
export function validate(analysis: Extract<Analysis, { ok: true }>, strict: boolean): LocatedDiagnostic[] {
  const result = safeParseDocument(analysis.value, { strict, rendererVersion: VERSION, blocks: [] });
  return result.diagnostics.map((diagnostic) => {
    const range = resolveRange(analysis.tree, diagnostic.path);
    return { diagnostic, pathText: pathToText(diagnostic.path), ...range, ...lineColumn(analysis.text, range.offset) };
  });
}
