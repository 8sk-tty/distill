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

const STRICT_JSON = { allowTrailingComma: false, disallowComments: true } as const;

/** Syntax tree of `text` (best effort when malformed), for mapping paths to offsets. */
export function treeOf(text: string): Node | undefined {
  return parseTree(text, [], STRICT_JSON);
}

/**
 * Strict JSON: no comments, no trailing commas, no empty text. jsonc-parser only finds the error
 * positions; the value comes from `JSON.parse` (jsonc's `parse` drops a "__proto__" key).
 */
export function analyze(text: string): Analysis {
  const errors: ParseError[] = [];
  parse(text, errors, STRICT_JSON);
  if (errors.length > 0) {
    return {
      ok: false,
      text,
      errors: errors.map((e) => ({
        reason: printParseErrorCode(e.error),
        offset: e.offset,
        length: e.length,
        ...lineColumn(text, e.offset),
      })),
    };
  }
  try {
    return { ok: true, text, value: JSON.parse(text) as unknown, tree: treeOf(text) };
  } catch (error) {
    // jsonc found no error but the engine rejects the text: report it instead of crashing.
    const at = /position (\d+)/.exec(String(error))?.[1];
    const offset = at === undefined ? 0 : Number(at);
    return {
      ok: false,
      text,
      errors: [
        {
          reason: `JSON.parse: ${error instanceof Error ? error.message : String(error)}`,
          offset,
          length: 0,
          ...lineColumn(text, offset),
        },
      ],
    };
  }
}

export interface LocatedDiagnostic extends Range, Position {
  diagnostic: Diagnostic;
  /** `root.children[0]`; empty for the document itself */
  pathText: string;
}

/** Schema diagnostics of a valid JSON text. The renderer version decides `renderer_too_old`. */
export function validate(
  analysis: Extract<Analysis, { ok: true }>,
  strict: boolean,
): LocatedDiagnostic[] {
  const result = safeParseDocument(analysis.value, {
    strict,
    rendererVersion: VERSION,
    blocks: [],
  });
  return result.diagnostics.map((diagnostic) => {
    const range = resolveRange(analysis.tree, diagnostic.path);
    return {
      diagnostic,
      pathText: pathToText(diagnostic.path),
      ...range,
      ...lineColumn(analysis.text, range.offset),
    };
  });
}
