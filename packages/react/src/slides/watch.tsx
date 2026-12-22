// Watches the custom blocks a plan did not wait for, each in a stage of its own so that one that
// never settles holds back no other. From the moment a watched block settles until its height has
// been handed over, readiness is held, so that `ready` is not told for a plan about to be replaced.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { SectionNumbers } from "../containers/section-numbering.ts";
import { useReadinessHold } from "../ready/index.tsx";
import { MeasureStage, type MeasureRequest } from "./measure.tsx";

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
  const [settling, setSettling] = useState(false);
  // Not after the ready timeout is all but over: a hold taken then would be counted as an error.
  const onSettling = useCallback(() => {
    if (performance.now() < holdBefore) setSettling(true);
  }, [holdBefore]);
  useReadinessHold("slides:plan", settling);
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
