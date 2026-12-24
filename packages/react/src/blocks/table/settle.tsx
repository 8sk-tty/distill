import { useCallback, useEffect, useRef, type ReactNode } from "react";
import type { Messages } from "../../internal/contracts.ts";
import type { SettleStatus } from "../../types.ts";
import { RetryPressContext } from "../../ui/block-slots.tsx";
import { useFullText } from "../../ui/full-text.ts";
import {
  RetryHandoffContext,
  type RetryHandoff,
  useRetryAnnouncement,
} from "../../ui/retry-announcement.ts";
import { SETTLED_ATTR } from "./constants.ts";
import { nextLatch } from "./logic.ts";
import { FOCUS } from "./parts.tsx";

export { RetryHandoffContext, type RetryHandoff };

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
  retryable,
  bodyRef,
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
  /** A table that offers a retry although its `data` is not of kind "ref" (a slide reads it whole). */
  retryable?: boolean | undefined;
  /** Also gets the root, which is as tall as what it draws (a `ref` table's drawn body). */
  bodyRef?: ((node: HTMLElement | null) => void) | undefined;
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const setRoot = useCallback(
    (node: HTMLDivElement | null) => {
      rootRef.current = node;
      bodyRef?.(node);
    },
    [bodyRef],
  );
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
  // Touch and pen: a press on a cut text opens it in a box (design v1/m8.md 3.10).
  useFullText(rootRef);
  const retry = useRetryAnnouncement(rootRef, data, messages, { retryable });
  // Only a ref table can fail after it was drawn (m3.md 3.19): the others get no live region.
  if (!retry) return <div ref={setRoot}>{children}</div>;
  return (
    // `ds:relative`: the sr-only note below is `position: absolute`; without a positioned parent it escapes the
    // preview pane's overflow clip and stretches the page (the playground's two-pane layout scrolled the document).
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- delegation only: the click bubbles up from a retry <button>, which a key press activates too; the root itself is not a control
    <div
      ref={setRoot}
      className={`${FOCUS} ds:relative`}
      onClick={retry.onClick}
      onBlur={retry.onBlur}
    >
      <RetryPressContext.Provider value={retry.press}>{children}</RetryPressContext.Provider>
      <span aria-live="polite" className="ds:sr-only">
        {retry.note}
      </span>
    </div>
  );
}
