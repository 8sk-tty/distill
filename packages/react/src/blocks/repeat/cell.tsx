/**
 * One place in a repeat's grid (m6.md 3.2, S16). On screen a replica is mounted only once it has
 * come into view; until then a placeholder of fixed height stands for it, so it asks for nothing
 * and the ready count does not wait for it. Once seen it stays mounted, so its state and focus
 * survive scrolling. Print (and slides) mount every replica without counting as seen. Without
 * IntersectionObserver (server, old host) every replica is mounted, and hydration keeps that.
 */
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ATTR } from "../../internal/contracts.ts";
import { useReadinessHold } from "../../ready/index.tsx";

const PLACEHOLDER_HEIGHT = 240;

const canObserve = () => typeof IntersectionObserver !== "undefined";
const never = () => () => {};

export function Cell({
  holdKey,
  n,
  whole,
  keepTogether,
  children,
}: {
  holdKey: string;
  n: number;
  /** Mounted whether seen or not. */
  whole: boolean;
  keepTogether: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const observes = useSyncExternalStore(never, canObserve, () => false);
  const [seen, setSeen] = useState(!observes);
  // Ready waits for the first answer of the observer: a visible replica must register first.
  const [answered, setAnswered] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (seen || !element || !canObserve()) return;
    const observer = new IntersectionObserver((entries) => {
      setAnswered(true);
      if (entries.some((e) => e.isIntersecting)) setSeen(true);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [seen]);
  const mounted = seen || whole;
  useReadinessHold(holdKey, !mounted && !answered);
  return (
    <div
      ref={ref}
      data-ds-replica={n}
      {...(keepTogether ? { [ATTR.break]: "avoid" } : {})}
      style={{ minWidth: 0 }}
    >
      {mounted ? children : <div style={{ height: PLACEHOLDER_HEIGHT }} />}
    </div>
  );
}
