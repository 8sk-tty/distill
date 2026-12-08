import { useEffect, useRef, type ReactNode } from "react";
import type { SettleStatus } from "../../types.ts";
import { SETTLED_ATTR } from "./constants.ts";

/**
 * Root element of the table content. Reports the settle status from an effect (never during
 * render) and exposes it as `data-distill-settled`.
 *
 * The latch stores the first final status, not a "has reported" flag: StrictMode (and a new
 * readiness generation) re-run the effect with the refs intact, and the status must reach the
 * re-registered handle again. The latch resets only when `resetKey` (value inputs) changes.
 */
export function TableRoot({
  next,
  resetKey,
  reportSettled,
  children,
}: {
  next: SettleStatus | undefined;
  resetKey: string;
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
    if (!latch.current && next !== undefined) latch.current = { key: resetKey, status: next };
    const latched = latch.current;
    if (!latched) return;
    rootRef.current?.setAttribute(SETTLED_ATTR, latched.status);
    reportSettled(latched.status);
  }, [reportSettled, resetKey, next]);
  return <div ref={rootRef}>{children}</div>;
}
