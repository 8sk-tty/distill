// Chart cross-filter and chart `onBlockClick` in a browser. Spec: e2e/tests/cross-filter.spec.ts.
// URL: /cross-filter.html (a dev-server page like bare-blocks.html; it is not in the build's inputs).
// Default: samples/clean/m5-cross-filter.json, uncontrolled, with `onBlockClick`.
// `?state=controlled`: the host holds the state and never changes it. `?handler=none`: no `onBlockClick`.
// `?slots=shown|throw`: the four state slots, drawn or throwing. `?target=print`: the print tree.
// `?doc=types`: one chart of each type with no filter, and an empty chart.
// `window.__crossFilter` records what the host is told.
import { DistillRenderer, type DistillSlots, type DistillState } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import sample from "../../../../samples/clean/m5-cross-filter.json";

declare global {
  interface Window {
    __crossFilter: {
      clicks: { blockId: string; field: string | undefined; row: unknown; native: string }[];
      states: unknown[];
      errors: string[];
    };
  }
}
window.__crossFilter = { clicks: [], states: [], errors: [] };

const params = new URLSearchParams(location.search);

const column = (key: string, type: string) => ({ key, label: key, type });
const dataset = (columns: unknown[], rows: unknown[]) => ({ type: "inline", columns, rows });
const chart = (id: string, data: string, props: Record<string, unknown>) => ({
  id,
  type: "chart",
  title: id,
  dataset: data,
  props,
});
const xy = (x: string, field: string) => ({ x, series: [{ field, label: field }] });

const types = {
  version: "1",
  meta: { title: "types" },
  datasets: {
    s: dataset(
      [column("name", "string"), column("v", "number")],
      [
        { name: "a", v: 100 },
        { name: "b", v: 60 },
        { name: "c", v: 0 },
      ],
    ),
    grid: dataset(
      [column("col", "string"), column("line", "string"), column("v", "number")],
      [
        { col: "a", line: "p", v: 1 },
        { col: "b", line: "p", v: 2 },
        { col: "a", line: "q", v: 3 },
        { col: "b", line: "q", v: 4 },
      ],
    ),
    points: dataset(
      [column("x", "number"), column("y", "number")],
      [
        { x: 1, y: 2 },
        { x: 5, y: 8 },
      ],
    ),
    none: dataset([column("name", "string"), column("v", "number")], []),
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      chart("pie", "s", { chartType: "pie", ...xy("name", "v") }),
      chart("line", "s", { chartType: "line", ...xy("name", "v") }),
      chart("area", "s", { chartType: "area", ...xy("name", "v") }),
      chart("funnel", "s", { chartType: "funnel", ...xy("name", "v") }),
      chart("waterfall", "s", { chartType: "waterfall", ...xy("name", "v") }),
      chart("heatmap", "grid", { chartType: "heatmap", y: "line", ...xy("col", "v") }),
      chart("scatter", "points", { chartType: "scatter", ...xy("x", "y") }),
      chart("empty", "none", { chartType: "bar", ...xy("name", "v") }),
    ],
  },
};

const wrap = (slot: string) =>
  function Slot({ children }: { children: ReactNode }) {
    if (params.get("slots") === "throw") throw new Error(`e2e: ${slot}`);
    return <div data-testid={`slot-${slot}`}>{children}</div>;
  };
const slots: DistillSlots | undefined = params.has("slots")
  ? {
      blockHeader: wrap("header"),
      blockLoading: wrap("loading"),
      blockEmpty: wrap("empty"),
      blockError: wrap("error"),
    }
  : undefined;

const held: DistillState = { switch: {}, sort: {}, filters: {} };

createRoot(document.getElementById("root")!).render(
  <DistillRenderer
    document={params.get("doc") === "types" ? types : sample}
    mode="dashboard"
    locale="ja-JP"
    {...(params.get("target") === "print" ? { target: "print" as const } : {})}
    {...(params.get("state") === "controlled" ? { state: held } : {})}
    {...(slots ? { slots } : {})}
    onStateChange={(state) => window.__crossFilter.states.push(state.filters ?? {})}
    onError={(event) => window.__crossFilter.errors.push(event.kind)}
    {...(params.get("handler") === "none"
      ? {}
      : {
          onBlockClick: (event) => {
            if (event.kind !== "chart_mark") return;
            window.__crossFilter.clicks.push({
              blockId: event.blockId,
              field: event.field,
              row: event.row,
              native: event.native.type,
            });
          },
        })}
  />,
);
