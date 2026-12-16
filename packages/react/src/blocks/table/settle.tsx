import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { Messages } from "../../internal/contracts.ts";
import type { SettleStatus } from "../../types.ts";
import { SETTLED_ATTR } from "./constants.ts";
import { nextLatch } from "./logic.ts";

/**
 * Root element of the table content. Reports the settle status from an effect (never during
 * render) and exposes it as `data-distill-settled`.
 *
 * The latch stores the first final status, not a "has reported" flag: StrictMode (and a new
 * readiness generation) re-run the effect with the refs intact, and the status must reach the
 * re-registered handle again. A latched status is FINAL until `resetKey` (value inputs) changes:
 * it is always re-reported, and the attribute always mirrors it. (A table that recovered through a
 * row retry therefore still counts as "error": the readiness contract has no rule for clearing one.)
 *
 * What re-triggers the report is wider than what resets the latch: the frame registers the block
 * with `[block, data, width, mode, target, tier]`, and a new generation resets a block whose inputs
 * changed. So the (idempotent) report is repeated whenever `data` or `width` changes identity.
 */
export function TableRoot({
  next,
  resetKey,
  data,
  width,
  reportSettled,
  messages,
  children,
}: {
  next: SettleStatus | undefined;
  resetKey: string;
  /** Readiness compares the block's inputs by identity: a new `data` / `width` is reported again. */
  data: unknown;
  width: unknown;
  reportSettled(status: SettleStatus): void;
  /** For the announcement after a retry (ref tables only). */
  messages?: Pick<Messages, "loading" | "error"> | undefined;
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const latch = useRef<{ key: string; status: SettleStatus } | null>(null);
  useEffect(() => {
    if (latch.current && latch.current.key !== resetKey) {
      latch.current = null;
      rootRef.current?.removeAttribute(SETTLED_ATTR);
    }
    const status = nextLatch(latch.current?.status, next);
    if (status === undefined) return;
    latch.current = { key: resetKey, status };
    rootRef.current?.setAttribute(SETTLED_ATTR, status);
    reportSettled(status);
  }, [reportSettled, resetKey, next, data, width]);
  const retry = useRetryAnnouncement(rootRef, data, messages);
  // Only a ref table can fail after it was drawn (m3.md 3.19): the others get no live region.
  if (!retry) return <div ref={rootRef}>{children}</div>;
  return (
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- delegation only: the click bubbles up from a retry <button>, which a key press activates too; the root itself is not a control
    <div ref={rootRef} tabIndex={-1} className="ds:outline-none" onClick={retry.onClick}>
      {children}
      <span aria-live="polite" className="ds:sr-only">
        {retry.note}
      </span>
    </div>
  );
}

/** What a retry button carries: the table finds it by this, so `parts.tsx` and the cards need no callback. */
const RETRY_BUTTON = "[data-distill-retry]";
/** Rows and blocks that are waiting (`aria-busy`) and rows whose page failed: what a retry leaves behind. */
const WAITING = '[aria-busy="true"]';
const FAILED_ROW = '[data-distill-row-state="failed"]';

/**
 * Retry of a ref table (m3.md 3.19): a press on a retry button (whole-table failure or one failed
 * page) keeps the focus in the table and announces the way to the result with `aria-live="polite"`.
 * The pressed button leaves the DOM as soon as the rows load again, and the focus would fall back to
 * the page, so the click (which has already called `retry()` when it reaches the root) moves the focus
 * to the table's root. The note says "loading" until nothing waits any more, then "could not be
 * displayed" when a failure is left, or nothing when the rows arrived. Returns undefined for a dataset
 * that cannot be retried.
 */
function useRetryAnnouncement(
  rootRef: { current: HTMLDivElement | null },
  data: unknown,
  messages: Pick<Messages, "loading" | "error"> | undefined,
): { note: string; onClick(event: MouseEvent<HTMLElement>): void } | undefined {
  const ref = isRef(data);
  const [note, setNote] = useState("");
  // `data` of the press: the note is judged on the first state after it, never on the stale failure.
  const pressed = useRef<{ data: unknown } | null>(null);
  useEffect(() => {
    const press = pressed.current;
    const root = rootRef.current;
    if (!press || !root || !messages || press.data === data) return;
    const status = (data as { status?: string }).status;
    if (status === "loading" || root.querySelector(WAITING)) {
      setNote(messages.loading);
      return;
    }
    pressed.current = null;
    setNote(status === "error" || root.querySelector(FAILED_ROW) ? messages.error : "");
  }, [data, messages, rootRef]);
  if (!ref) return undefined;
  return {
    note,
    onClick(event) {
      if (!(event.target instanceof Element) || !event.target.closest(RETRY_BUTTON)) return;
      rootRef.current?.focus({ preventScroll: true });
      pressed.current = { data };
      if (messages) setNote(messages.loading);
    },
  };
}

function isRef(data: unknown): boolean {
  return typeof data === "object" && data !== null && (data as { kind?: unknown }).kind === "ref";
}
