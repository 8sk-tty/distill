// Chart cross-filter and chart `onBlockClick` in a browser. Spec: e2e/tests/cross-filter.spec.ts.
// URL: /cross-filter.html (a dev-server page like bare-blocks.html; it is not in the build's inputs).
// Default: samples/clean/m5-cross-filter.json, uncontrolled, with `onBlockClick`.
// `?palette=colorblind|grayscale`: the palette preset.
// `?state=controlled`: the host holds the state and never changes it. `?handler=none`: no `onBlockClick`.
// `?state=held`: the host holds the state, applies the changes, and takes filters from `window.__setFilters`.
// `?doc=dense`: points closer than their 24 px targets, charts with reference lines and annotations, two bubbles
// (`?dx=` apart on the x axis) and a negative stack with a thin segment.
// `?slots=shown|throw`: the four state slots, drawn or throwing. `?target=print`: the print tree.
// `?doc=types`: one chart of each type with no filter, and an empty chart.
// `?doc=twice`: one column drawn by two series, a bar and a line.
// `?doc=series`: one bar chart whose series `window.__setSeries` replaces, as a document update.
// `window.__crossFilter` records what the host is told.
import { DistillRenderer, type DistillSlots, type DistillState } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import sample from "../../../../samples/clean/m5-cross-filter.json";

declare global {
  interface Window {
    __crossFilter: {
      clicks: { blockId: string; field: string | undefined; row: unknown; native: string }[];
      states: unknown[];
      errors: string[];
    };
    __setFilters: (filters: DistillState["filters"]) => void;
    __setSeries: (series: { field: string; label: string }[]) => void;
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

const names = [column("name", "string"), column("v", "number")];
const marked = {
  referenceLines: [
    { value: 50, label: "Goal" },
    { axis: "x", value: "b", label: "Change" },
  ],
  annotations: [
    { x: "a", text: "Band note" },
    { x: "b", series: "v", text: "Point note" },
  ],
};
const bubbleGap = Number(params.get("dx") ?? 40);

const dense = {
  version: "1",
  meta: { title: "dense" },
  datasets: {
    many: dataset(
      names,
      Array.from({ length: 200 }, (_, i) => ({ name: `p${i}`, v: 50 + (i % 2) })),
    ),
    // two far corners give the axes their span; the ten points between them are 8 units apart
    cloud: dataset(
      [column("x", "number"), column("y", "number")],
      [
        { x: 0, y: 0 },
        { x: 1000, y: 1000 },
        ...Array.from({ length: 10 }, (_, i) => ({ x: 500 + i * 8, y: 500 })),
      ],
    ),
    bubbles: dataset(
      [column("x", "number"), column("y", "number"), column("size", "number")],
      [
        { x: 0, y: 0, size: 0 },
        { x: 1000, y: 1000, size: 0 },
        { x: 500, y: 500, size: 100 },
        { x: 500 + bubbleGap, y: 500, size: 1 },
      ],
    ),
    losses: dataset(
      [column("name", "string"), column("a", "number"), column("b", "number")],
      [
        { name: "one", a: -50, b: -0.5 },
        { name: "two", a: -40, b: -20 },
      ],
    ),
    few: dataset(names, [
      { name: "a", v: 100 },
      { name: "b", v: 60 },
      { name: "c", v: 30 },
    ]),
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      chart("dense-line", "many", { chartType: "line", ...xy("name", "v") }),
      chart("dense-scatter", "cloud", { chartType: "scatter", ...xy("x", "y") }),
      chart("notes", "few", { chartType: "bar", ...xy("name", "v"), ...marked }),
      chart("bubbles", "bubbles", { chartType: "scatter", size: "size", ...xy("x", "y") }),
      chart("losses", "losses", {
        chartType: "bar",
        stacked: true,
        x: "name",
        series: [
          { field: "a", label: "a" },
          { field: "b", label: "b" },
        ],
      }),
      chart("steps", "few", {
        chartType: "waterfall",
        ...xy("name", "v"),
        annotations: [{ x: "b", series: "v", text: "Step note" }],
      }),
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

const twice = {
  version: "1",
  meta: { title: "twice" },
  datasets: {
    s: dataset(names, [
      { name: "a", v: 100 },
      { name: "b", v: 60 },
    ]),
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      chart("twice", "s", {
        chartType: "bar",
        x: "name",
        series: [
          { field: "v", label: "Sales" },
          { field: "v", label: "Trend", type: "line" },
        ],
      }),
    ],
  },
};

const seriesDoc = (series: { field: string; label: string }[]) => ({
  version: "1",
  meta: { title: "series" },
  datasets: {
    s: dataset(
      [column("name", "string"), column("v", "number"), column("w", "number")],
      [
        { name: "a", v: 100, w: 40 },
        { name: "b", v: 60, w: 80 },
      ],
    ),
  },
  root: {
    id: "root",
    type: "grid",
    children: [chart("moved", "s", { chartType: "bar", x: "name", series })],
  },
});

const held: DistillState = { switch: {}, sort: {}, filters: {} };

const documents: Record<string, unknown> = { types, dense, twice };

function Page() {
  const [state, setState] = useState<DistillState>(held);
  useEffect(() => {
    window.__setFilters = (filters) => setState((s) => ({ ...s, filters }));
  }, []);
  const [moved, setMoved] = useState(() =>
    seriesDoc([
      { field: "v", label: "Sales" },
      { field: "w", label: "Cost" },
    ]),
  );
  useEffect(() => {
    window.__setSeries = (series) => setMoved(seriesDoc(series));
  }, []);
  const hosted = params.get("state");
  const palette = params.get("palette");
  return (
    <DistillRenderer
      document={
        params.get("doc") === "series" ? moved : (documents[params.get("doc") ?? ""] ?? sample)
      }
      mode="dashboard"
      locale="ja-JP"
      {...(palette === "colorblind" || palette === "grayscale" ? { palette } : {})}
      {...(params.get("target") === "print" ? { target: "print" as const } : {})}
      {...(hosted === "controlled" ? { state: held } : {})}
      {...(hosted === "held" ? { state } : {})}
      {...(slots ? { slots } : {})}
      onStateChange={(next) => {
        window.__crossFilter.states.push(next.filters ?? {});
        if (hosted === "held") setState(next);
      }}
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
    />
  );
}

createRoot(document.getElementById("root")!).render(<Page />);
