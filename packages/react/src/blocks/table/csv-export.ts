// Saving the CSV file, reporting a failure, and the "failed" note of a table with inline data: which
// rows it belongs to and when it is announced again (ADR 0002 D-6). The DOM is passed in, so none of
// this needs a browser to be tested.
import type { DistillErrorEvent } from "../../types.ts";
import type { CsvFile } from "./csv.ts";

/** What `onError` gets when an export fails and nobody else reports it (the table stays). */
export function csvExportErrorEvent(blockId: string, error: unknown): DistillErrorEvent {
  return { kind: "export", blockId, error };
}

/**
 * Reports a failed export to the host as kind "export". The host's `onError` may throw: that must
 * neither replace the cause nor escape into a click handler or an async export.
 */
export function csvExportReporter(
  emit: (event: DistillErrorEvent) => void,
  blockId: string,
): (error: unknown) => void {
  return (error) => {
    try {
      emit(csvExportErrorEvent(blockId, error));
    } catch {
      // a throwing callback must not replace the cause
    }
  };
}

/**
 * The table with inline data: builds and saves the file. A failure goes to `onError` and comes back
 * as "failed", so the toolbar can say so on screen whether or not the host listens.
 */
export function exportInlineCsv({
  build,
  save,
  onError,
}: {
  build: () => CsvFile;
  save: (file: CsvFile) => void;
  onError: (error: unknown) => void;
}): "done" | "failed" {
  try {
    save(build());
  } catch (error) {
    onError(error);
    return "failed";
  }
  return "done";
}

/**
 * The last failed export of an inline table. `rows` is the array the click exported: the data layer
 * gives a new one when the data, the sort or the filters change, so the note is about those rows
 * only. `attempt` is the key of the note in the live region (a new one inserts the text again, so
 * a second failure is announced although the text is the same).
 */
export interface InlineFailure {
  rows: readonly unknown[];
  attempt: number;
}

/** The failure after a click: none when it worked, the next attempt on the same rows when not. */
export function nextInlineFailure(
  previous: InlineFailure | null,
  rows: readonly unknown[],
  outcome: "done" | "failed",
): InlineFailure | null {
  if (outcome === "done") return null;
  return { rows, attempt: previous === null ? 1 : previous.attempt + 1 };
}

/** The failure while `rows` are on screen: `null` once other rows are (nothing to say about them). */
export function inlineFailureOn(
  failure: InlineFailure | null,
  rows: readonly unknown[],
): InlineFailure | null {
  return failure !== null && failure.rows === rows ? failure : null;
}

interface LinkLike {
  href: string;
  download: string;
  click(): void;
  remove(): void;
}

/** The browser parts `downloadCsv` needs. */
export interface DownloadEnv {
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
  createLink(): LinkLike;
  append(link: LinkLike): void;
  /** Runs `fn` after the current task. */
  defer(fn: () => void): void;
}

export function downloadCsv({ filename, text }: CsvFile, env: DownloadEnv): void {
  const url = env.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  let link: LinkLike | undefined;
  try {
    link = env.createLink();
    link.href = url;
    link.download = filename;
    env.append(link);
    link.click();
    link.remove();
  } catch (error) {
    // Nothing will read the URL now: give the memory back before the error goes on.
    try {
      link?.remove();
    } catch {
      // not made, or not in the document yet
    }
    env.revokeObjectURL(url);
    throw error;
  }
  // Not at once: a browser may read the URL only after the click has returned.
  env.defer(() => env.revokeObjectURL(url));
}
