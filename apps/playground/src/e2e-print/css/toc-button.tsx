// A print button over a sample with `report.toc`, as a dashboard or a report (e2e/tests/print-copy-toc.spec.ts).
// URL: /e2e-print.html?fixture=toc-button&mode=dashboard|report
import { DistillRenderer, useDistillPrint, type DistillHandle } from "@8sk-tty/distill";
import { useRef, type ReactElement } from "react";
import { allSamples } from "../../samples.ts";

function TocButtonPage() {
  const ref = useRef<DistillHandle>(null);
  const { print } = useDistillPrint(ref);
  const mode =
    new URLSearchParams(location.search).get("mode") === "report" ? "report" : "dashboard";
  return (
    <div>
      <button id="print-button" type="button" onClick={() => void print()}>
        Print
      </button>
      <DistillRenderer ref={ref} document={allSamples["clean/m4-toc"]} mode={mode} />
    </div>
  );
}

export const fixtures: Record<string, () => ReactElement> = {
  "toc-button": () => <TocButtonPage />,
};
