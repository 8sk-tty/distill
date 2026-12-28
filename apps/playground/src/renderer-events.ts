// What the panel shows from the renderer's `onError` (design decision: only what the parser did not already say).
import type { DistillErrorEvent, RendererDiagnosticCode } from "@8sk-tty/distill";
import { pathToText } from "./position.ts";

/** Runtime list of the renderer's own codes; the check below fails to compile when one is missing. */
const RENDERER_CODES = [
  "unsupported_mode",
  "unsupported_dataset",
  "unsupported_chart_type",
  "unsupported_control",
  "filters_ignored",
  "filter_state_unknown",
  "filter_state_invalid",
  "resolver_missing",
  "cell_type_mismatch",
  "ready_timeout",
  "unsupported_block",
  "palette_invalid",
  "message_invalid",
  "image_src_blocked",
  "image_load_failed",
  "kpi_comparisons_truncated",
  "chart_value_skipped",
  "chart_annotation_unmatched",
  "series_state_invalid",
  "section_state_invalid",
  "table_group_ref_limited",
  "table_subtotal_unmatched",
  "cursor_invalid",
  "cursor_repeated",
  "edit_handler_missing",
  "slide_block_overflow",
  "slide_template_ignored",
  "chart_adapter_error",
  "chart_option_unsupported",
  "slot_error",
  "initial_data_unused",
  "url_not_allowed",
  "url_handler_missing",
  "repeat_truncated",
  "claim_mismatch",
  "claim_row_not_found",
  "claim_invalid",
  "claim_unverifiable",
  "dataset_rows_truncated",
  "string_too_long",
  "chart_points_limit_exceeded",
  "slides_limit_exceeded",
  "markdown_too_complex",
] as const satisfies readonly RendererDiagnosticCode[];
const allRendererCodesListed: [
  Exclude<RendererDiagnosticCode, (typeof RENDERER_CODES)[number]>,
] extends [never]
  ? true
  : never = true;
void allRendererCodesListed;

const rendererCodes: ReadonlySet<string> = new Set(RENDERER_CODES);

export interface RendererEntry {
  /** Identical entries (React StrictMode re-runs effects) are shown once. */
  id: string;
  kind: DistillErrorEvent["kind"];
  /** `code` for diagnostics, the event kind otherwise */
  label: string;
  severity: "error" | "warning";
  where: string;
  message: string;
}

/** Text for a thrown value. Never throws: `String()` fails on null-prototype objects and hostile `toString`s. */
export function errorText(error: unknown): string {
  try {
    if (error instanceof Error) return error.message || error.name;
  } catch {
    // fall through
  }
  try {
    return String(error);
  } catch {
    // fall through
  }
  try {
    const json = JSON.stringify(error);
    if (json !== undefined) return json;
  } catch {
    // fall through
  }
  return "(unprintable error)";
}

/** Appends `incoming` to `prev`, keeping ids unique against `prev` and within `incoming` (ids are React keys). */
export function mergeEntries(
  prev: readonly RendererEntry[],
  incoming: readonly RendererEntry[],
): readonly RendererEntry[] {
  const seen = new Set(prev.map((e) => e.id));
  const added = incoming.filter((e) => !seen.has(e.id) && seen.add(e.id));
  return added.length === 0 ? prev : [...prev, ...added];
}

export function entriesFromEvent(event: DistillErrorEvent): RendererEntry[] {
  switch (event.kind) {
    case "diagnostics":
      return event.diagnostics
        .filter((d) => rendererCodes.has(d.code))
        .map((d) => {
          const where = [d.blockId, pathToText(d.path)]
            .filter((s) => s !== undefined && s !== "")
            .join(" · ");
          return {
            id: `diagnostics|${d.code}|${where}|${d.message}`,
            kind: "diagnostics",
            label: d.code,
            severity: d.severity,
            where,
            message: d.message,
          };
        });
    case "fatal": {
      // The parser's own messages are already in the Schema group; do not repeat them.
      const message = "document unreadable (see Schema)";
      return [
        { id: "fatal", kind: "fatal", label: "fatal", severity: "error", where: "", message },
      ];
    }
    case "render": {
      const message = errorText(event.error);
      return [
        {
          id: `render|${event.blockId}|${message}`,
          kind: "render",
          label: "render",
          severity: "error",
          where: event.blockId,
          message,
        },
      ];
    }
    case "export": {
      const message = errorText(event.error);
      return [
        {
          id: `export|${event.blockId}|${message}`,
          kind: "export",
          label: "export",
          severity: "error",
          where: event.blockId,
          message,
        },
      ];
    }
    case "resolver": {
      const message = errorText(event.error);
      return [
        {
          id: `resolver|${event.blockId}|${event.sourceKey}|${message}`,
          kind: "resolver",
          label: "resolver",
          severity: "error",
          where: `${event.blockId} · ${event.sourceKey}`,
          message,
        },
      ];
    }
  }
}
