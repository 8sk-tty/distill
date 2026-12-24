// Watches the custom blocks a plan did not wait for, each in a stage of its own so that one that
// never settles holds back no other.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { SectionNumbers } from "../containers/section-numbering.ts";
import { MeasureStage, type MeasureRequest } from "./measure.tsx";

function Watch({
  request,
  numbers,
  onSettled,
}: {
  request: MeasureRequest;
  numbers: SectionNumbers;
  onSettled(values: ReadonlyMap<string, number>): void;
}): ReactNode {
  // Fixed at mount: a later plan with the same key watches the same block.
  const [requests] = useState(() => [{ ...request, noWait: false }]);
  return <MeasureStage requests={requests} numbers={numbers} background onMeasured={onSettled} />;
}

export function LateWatchers({
  requests,
  numbers,
  onBatch,
}: {
  requests: readonly MeasureRequest[];
  numbers: SectionNumbers;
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
      // One that arrived since this frame was asked for stays for the next.
      setArrived((prev) => new Map([...prev].filter(([key]) => !arrived.has(key))));
      onBatch(arrived);
    });
    return () => cancelAnimationFrame(frame);
  }, [arrived, onBatch]);
  return requests.map((r) => (
    <Watch key={r.key} request={r} numbers={numbers} onSettled={onSettled} />
  ));
}
