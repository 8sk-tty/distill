// Value labels beside annotations and reference texts, on the three print routes (e2e/tests/m10-label-print.spec.ts).
// `labels-button` (screen tree + a `useDistillPrint` button), `labels-direct` (`target="print"`) and `labels-ctrlp`
// (the screen tree alone; the host declares the A4 / 12mm page, as in ../m3-sample.tsx).
import { DistillRenderer, useDistillPrint, type DistillHandle } from "@8sk-tty/distill";
import { useRef, type ReactElement } from "react";

const column = (key: string, type: "string" | "number") => ({ key, label: key, type });

const chart = (
  id: string,
  chartType: string,
  series: string[],
  note: { x: string | number; text: string },
  line: { value: number; label: string },
) => ({
  id,
  type: "chart",
  title: id,
  dataset: id === "waterfall" ? "steps" : "near",
  props: {
    chartType,
    x: chartType === "scatter" ? "n" : "x",
    series: series.map((field) => ({ field })),
    dataLabels: true,
    annotations: [note],
    referenceLines: [{ axis: "primary", ...line }],
  },
});

const doc = {
  version: "1",
  meta: { title: "Labels in print", locale: "en-US", timezone: "UTC" },
  datasets: {
    // two nearly equal series: only the first one keeps its labels
    near: {
      type: "inline",
      columns: [
        column("x", "string"),
        column("n", "number"),
        column("a", "number"),
        column("b", "number"),
      ],
      rows: [0, 1, 2, 3].map((i) => ({
        x: `M${i + 1}`,
        n: i,
        a: 1000 + i * 100,
        b: 1005 + i * 100,
      })),
    },
    steps: {
      type: "inline",
      columns: [column("x", "string"), column("a", "number")],
      rows: [1000, 200, -150, 300, 50, -50, 40, -40].map((a, i) => ({ x: `M${i + 1}`, a })),
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      chart(
        "line",
        "line",
        ["a", "b"],
        { x: "M2", text: "Campaign" },
        { value: 600, label: "Goal" },
      ),
      chart(
        "scatter",
        "scatter",
        ["a", "b"],
        { x: 1, text: "Campaign" },
        { value: 600, label: "Goal" },
      ),
      chart(
        "waterfall",
        "waterfall",
        ["a"],
        { x: "M4", text: "Campaign started" },
        { value: 1080, label: "Target value" },
      ),
    ],
  },
};

function Labels({ path }: { path: "button" | "direct" | "ctrlp" }): ReactElement {
  const ref = useRef<DistillHandle>(null);
  const { print } = useDistillPrint(ref);
  return (
    <div>
      {path === "ctrlp" ? <style>{"@page { size: 210mm 297mm; margin: 12mm; }"}</style> : null}
      {path === "button" ? (
        <button id="print-button" type="button" aria-label="Print" onClick={() => void print()} />
      ) : null}
      <DistillRenderer
        ref={ref}
        document={doc}
        mode="report"
        {...(path === "direct" ? { target: "print" as const } : {})}
      />
    </div>
  );
}

export const fixtures: Record<string, () => ReactElement> = {
  "labels-button": () => <Labels path="button" />,
  "labels-direct": () => <Labels path="direct" />,
  "labels-ctrlp": () => <Labels path="ctrlp" />,
};
