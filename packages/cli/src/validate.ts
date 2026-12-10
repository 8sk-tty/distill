import {
  compareSemver,
  safeParseDocument,
  type Diagnostic,
  type ParseOptions,
} from "@8sk-tty/distill-schema";
import { findV02Features, V02_MIN_RENDERER, type V02Feature } from "./v02-features.ts";

export interface Advisory {
  code: "min_renderer_missing";
  message: string;
  recommended: string;
  features: V02Feature[];
}

/** The outcome for one input; `--json` prints these as they are. */
export interface FileResult {
  file: string;
  valid: boolean;
  /** What `safeParseDocument` reports, except the entries moved to `unchecked`. */
  diagnostics: Diagnostic[];
  /** Custom blocks: the CLI cannot register them, so their props are not validated. */
  unchecked: Diagnostic[];
  /** Recommendations of the CLI itself. They never make a document invalid. */
  advisories: Advisory[];
  /** Set when there was no document to validate. */
  error?: { code: "unreadable_file" | "invalid_json"; message: string };
}

export function failure(
  file: string,
  code: NonNullable<FileResult["error"]>["code"],
  message: string,
): FileResult {
  return {
    file,
    valid: false,
    diagnostics: [],
    unchecked: [],
    advisories: [],
    error: { code, message },
  };
}

const isCustom = (d: Diagnostic) => d.code === "unknown_custom_block";

function advise(input: unknown, rendererVersion: string | undefined): Advisory[] {
  if ((input as { minRenderer?: unknown }).minRenderer !== undefined) return [];
  const features = findV02Features(input);
  if (features.length === 0) return [];
  let message = `Add "minRenderer": "${V02_MIN_RENDERER}": this document uses features that older renderers cannot show (${features.join(", ")})`;
  // Without the flag, following the advice would fail with `renderer_too_old`.
  if (rendererVersion !== undefined && compareSemver(rendererVersion, V02_MIN_RENDERER) < 0)
    message += `. Then also pass --renderer-version ${V02_MIN_RENDERER}, because this check compares against ${rendererVersion}`;
  return [{ code: "min_renderer_missing", message, recommended: V02_MIN_RENDERER, features }];
}

export function validate(
  file: string,
  content: string,
  options: Pick<ParseOptions, "strict" | "rendererVersion">,
): FileResult {
  let input: unknown;
  try {
    // Some editors and exporters start a UTF-8 file with a byte order mark.
    input = JSON.parse(content.replace(/^\u{feff}/u, ""));
  } catch (error) {
    return failure(file, "invalid_json", `not valid JSON: ${(error as Error).message}`);
  }

  const parsed = safeParseDocument(input, options);
  const diagnostics = parsed.diagnostics.filter((d) => !isCustom(d));
  return {
    file,
    valid: parsed.success && diagnostics.every((d) => d.severity !== "error"),
    diagnostics,
    unchecked: parsed.diagnostics.filter(isCustom),
    advisories: parsed.success ? advise(input, options.rendererVersion) : [],
  };
}
