// The onBlockEdit host of the e2e page (editable=1). Apart from main.tsx so a unit test can run it without a browser.
import type { BlockEdit } from "@8sk-tty/distill";
import { applyBlockEdit } from "@8sk-tty/distill-schema";

/** One edit the host received; `ok` is false when it rejected (`reason` says why). */
export type EditRecord = { edit: BlockEdit; ok: boolean; reason?: string };

export interface EditHostOptions {
  /** The document the page shows. The host moves it to each edited document at once. */
  shown: { current: unknown };
  /** Called with each edited document (the page puts it in state; React renders it later). */
  onApplied: (document: unknown) => void;
  /** Answer this long after the edit arrives (editDelayMs). */
  delayMs: number;
  /** Reject on purpose (editFail=1). */
  fail: boolean;
  /** Every edit, in the order it was decided. */
  log: EditRecord[];
}

/**
 * Applies each edit to the document the page shows, or fails on purpose. `shown.current` moves before `onApplied`
 * is called: edits that overlap (a delay, a second click) read it after the delay, and React re-renders later, so
 * a second edit must start from the first one's result and not from the document before it.
 */
export function makeEditHost({ shown, onApplied, delayMs, fail, log }: EditHostOptions) {
  return async (edit: BlockEdit): Promise<void> => {
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    if (fail) {
      log.push({ edit, ok: false, reason: "editFail" });
      throw new Error("e2e: the edit host failed on purpose (editFail=1)");
    }
    const result = applyBlockEdit(shown.current, edit);
    log.push({ edit, ok: result.ok, ...(result.ok ? {} : { reason: result.reason }) });
    if (!result.ok) throw new Error(`e2e: applyBlockEdit refused the edit: ${result.reason}`);
    shown.current = result.document;
    onApplied(result.document);
  };
}
