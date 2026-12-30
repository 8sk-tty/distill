import {
  compareSemver,
  safeParseDocument,
  type Diagnostic,
  type ParseOptions,
} from "@8sk-tty/distill-schema";
import { newestFeatures } from "@8sk-tty/distill-schema/internal";

export interface Advisory {
  /** `missing`: no `minRenderer` key. `too_low`: there is one, but it is too old or unreadable. */
  code: "min_renderer_missing" | "min_renderer_too_low";
  message: string;
  /** The first version of the renderer that shows everything in the document. */
  recommended: string;
  /** What needs that version. Features that an older one already shows are left out. */
  features: string[];
}

/** The outcome for one input; `--json` prints these as they are. Long keys and ids are clipped. */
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

const MAX_NAME = 200;

const clip = (name: string) =>
  name.length > MAX_NAME ? `${name.slice(0, MAX_NAME).replace(/[\uD800-\uDBFF]$/, "")}…` : name;

/**
 * Keys and ids are as long as the document likes and repeat in every diagnostic about them: enough
 * of them make the output too large to write, and the other files would go unreported.
 */
function clipNames(d: Diagnostic): Diagnostic {
  const path = d.path.map((part) => (typeof part === "string" ? clip(part) : part));
  return { ...d, path, ...(d.blockId === undefined ? {} : { blockId: clip(d.blockId) }) };
}

const isCustom = (d: Diagnostic) => d.code === "unknown_custom_block";

// `declared` comes from the parsed document: the parser drops a `minRenderer` it cannot read.
function advise(
  input: unknown,
  declared: string | undefined,
  rendererVersion: string | undefined,
): Advisory[] {
  const newest = newestFeatures(input);
  if (newest === undefined) return [];
  const { version: recommended, features } = newest;
  if (declared !== undefined && compareSemver(declared, recommended) >= 0) return [];
  // Only an object can use a feature.
  const present = Object.hasOwn(input as object, "minRenderer");
  let problem = "";
  if (declared !== undefined) problem = ` (the declared "${declared}" is lower)`;
  else if (present) problem = " (the declared value cannot be read)";
  let message = `"minRenderer": "${recommended}" is recommended${problem}: this document uses features that older renderers cannot show (${features.join(", ")})`;
  // Without the flag, following the advice would fail with `renderer_too_old`.
  if (rendererVersion !== undefined && compareSemver(rendererVersion, recommended) < 0)
    message += `. Then also pass --renderer-version ${recommended}, because this check compares against ${rendererVersion}`;
  const code = present ? "min_renderer_too_low" : "min_renderer_missing";
  return [{ code, message, recommended, features }];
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
  const reported = parsed.diagnostics.map(clipNames);
  const diagnostics = reported.filter((d) => !isCustom(d));
  return {
    file,
    valid: parsed.success && diagnostics.every((d) => d.severity !== "error"),
    diagnostics,
    unchecked: reported.filter(isCustom),
    advisories: parsed.success
      ? advise(input, parsed.document.minRenderer, options.rendererVersion)
      : [],
  };
}
