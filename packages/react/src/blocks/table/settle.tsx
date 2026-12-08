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
 * "success" is final; a latched "error" upgrades to "success" only after retry() recovered the
 * range (`upgrade`); it keeps being re-reported (a plain scroll never unsettles) except while a
 * retry is pending, when the report and `data-distill-settled` are withheld (`nextLatch` /
 * `shouldReport`).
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
  retrying = false,
  upgrade = false,
  reportSettled,
  children,
}: {
  retrying?: boolean;
  upgrade?: boolean;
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
    const status = nextLatch(latch.current?.status, next, upgrade);
    latch.current = status === undefined ? null : { key: resetKey, status };
    if (status === undefined) return;
    if (!shouldReport(status, retrying)) {
      rootRef.current?.removeAttribute(SETTLED_ATTR); // the attribute shows what was reported
      return;
    }
    rootRef.current?.setAttribute(SETTLED_ATTR, status);
    reportSettled(status);
  }, [reportSettled, resetKey, next, data, width, retrying, upgrade]);
  return <div ref={rootRef}>{children}</div>;
}
