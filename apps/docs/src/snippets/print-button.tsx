import { useRef } from "react";
import { DistillRenderer, useDistillPrint, type DistillHandle } from "@8sk-tty/distill";

export function ReportWithButton({ document }: { document: unknown }) {
  const ref = useRef<DistillHandle>(null);
  const { print, status } = useDistillPrint(ref);
  return (
    <>
      <button type="button" disabled={status !== "idle"} onClick={() => void print()}>
        印刷
      </button>
      <DistillRenderer ref={ref} document={document} mode="report" />
    </>
  );
}
