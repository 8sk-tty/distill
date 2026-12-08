import { useEffect, useRef, type ReactNode } from "react";
import type { SettleStatus } from "../../types.ts";
import { SETTLED_ATTR } from "./constants.ts";
import { nextLatch, shouldReport } from "./logic.ts";

/**
 * Root element of the table content. Reports the settle status from an effect (never during
 * render) and exposes it as `data-distill-settled`.
 *
 * The latch stores the first final status, not a "has reported" flag: StrictMode (and a new
 * readiness generation) re-run the effect with the refs intact, and the status must reach the
 * re-registered handle again. The latch resets only when `resetKey` (value inputs) changes.
 * "success" is final; a latched "error" upgrades to "success" when the rows recovered (row retry);
 * a latched "error" is re-reported only while the current state still shows an error
 * (`nextLatch` / `shouldReport`).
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
  children,
}: {
  next: SettleStatus | undefined;
  resetKey: string;
  /** Readiness compares the block's inputs by identity: a new `data` / `width` is reported again. */
  data: unknown;
  width: unknown;
  reportSettled(status: SettleStatus): void;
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
    latch.current = status === undefined ? null : { key: resetKey, status };
    if (!shouldReport(status, next)) return;
    rootRef.current?.setAttribute(SETTLED_ATTR, status);
    reportSettled(status);
  }, [reportSettled, resetKey, next, data, width]);
  return <div ref={rootRef}>{children}</div>;
}
