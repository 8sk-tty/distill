// Watches the custom blocks a plan did not wait for, each in a stage of its own so that one that
// never settles holds back no other. From the moment a watched block settles until its height has
// been handed over, readiness is held, so that `ready` is not told for a plan about to be replaced.
// The hold fails open: whatever keeps the height from arriving (a hidden deck, a tab that runs no
// animation frames), it is released after a short bound and before the ready timeout, so that it is
// never counted as an error. `ready` may then come before the late re-plan.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { SectionNumbers } from "../containers/section-numbering.ts";
import type { ReadinessEnv } from "../ready/controller.ts";
import { useReadinessHold } from "../ready/index.tsx";
import { MeasureStage, type MeasureRequest } from "./measure.tsx";

/** How long one watched block may hold readiness, from its settling to its height. */
export const HOLD_BOUND_MS = 2000;

/** The last moment a hold taken at `now` may last to; none once `holdBefore` has passed. */
export function holdEnd(now: number, holdBefore: number): number | undefined {
  return now < holdBefore ? Math.min(now + HOLD_BOUND_MS, holdBefore) : undefined;
}

type Clock = Pick<ReadinessEnv, "now" | "setTimeout" | "clearTimeout">;

const browserClock: Clock = {
  now: () => performance.now(),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** Calls `release` at `until`, by a timer: a hidden tab runs no animation frames. */
export function releaseAt(until: number, release: () => void, clock = browserClock): () => void {
  const timer = clock.setTimeout(release, Math.max(0, until - clock.now()));
  return () => clock.clearTimeout(timer);
}

function Watch({
  request,
  numbers,
  holdBefore,
  onSettled,
}: {
  request: MeasureRequest;
  numbers: SectionNumbers;
  holdBefore: number;
  onSettled(values: ReadonlyMap<string, number>): void;
}): ReactNode {
  // Fixed at mount: a later plan with the same key watches the same block.
  const [requests] = useState(() => [{ ...request, noWait: false }]);
  // Set once: a released hold is never taken again, however often the block settles.
  const [until, setUntil] = useState<number>();
  const [released, setReleased] = useState(false);
  // Not after the ready timeout is all but over: no hold could end ahead of it, to go uncounted.
  const onSettling = useCallback(() => {
    const end = holdEnd(performance.now(), holdBefore);
    if (end !== undefined) setUntil((held) => held ?? end);
  }, [holdBefore]);
  useEffect(() => {
    if (until !== undefined) return releaseAt(until, () => setReleased(true));
  }, [until]);
  useReadinessHold("slides:plan", until !== undefined && !released);
  return (
    <MeasureStage
      requests={requests}
      numbers={numbers}
      background
      onSettling={onSettling}
      onMeasured={onSettled}
    />
  );
}

export function LateWatchers({
  requests,
  numbers,
  holdBefore,
  onBatch,
}: {
  requests: readonly MeasureRequest[];
  numbers: SectionNumbers;
  /** `performance.now()` from which a settled block no longer holds readiness. */
  holdBefore: number;
  /** The heights of the blocks that settled in the same frame, together. */
  onBatch(settled: ReadonlyMap<string, number>): void;
}): ReactNode {
  const [arrived, setArrived] = useState<ReadonlyMap<string, number>>(new Map());
  const onSettled = useCallback(
    (values: ReadonlyMap<string, number>) => setArrived((prev) => new Map([...prev, ...values])),
    [],
  );
  useEffect(() => {
    if (arrived.size === 0) return;
    const frame = requestAnimationFrame(() => {
      setArrived(new Map());
      onBatch(arrived);
    });
    return () => cancelAnimationFrame(frame);
  }, [arrived, onBatch]);
  return requests.map((r) => (
    <Watch
      key={r.key}
      request={r}
      numbers={numbers}
      holdBefore={holdBefore}
      onSettled={onSettled}
    />
  ));
}
