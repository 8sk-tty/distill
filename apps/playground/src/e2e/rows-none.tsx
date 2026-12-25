// A chart and a sortable, filterable table on one `paging: "none"` ref: all rows come from one
// function of `rowsResolvers`. Spec: e2e/tests/rows-resolvers.spec.ts.
// URL: /rows-none.html (a dev-server page like chart-url.html; it is not in the build's inputs).
// `?mode=slides`: the same blocks in a deck. `?target=print`: the print tree.
// `window.__rowsCalls` lists the `purpose` of every call; `window.__goToSlide(n)` calls the handle.
import { DistillRenderer, type DistillHandle, type RowsResolver } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { createRoot } from "react-dom/client";

declare global {
  interface Window {
    __rowsCalls: string[];
    __goToSlide: (index: number) => void;
  }
}
window.__rowsCalls = [];

const params = new URLSearchParams(location.search);

const doc = {
  version: "1",
  meta: { title: "rows", locale: "en-US" },
  datasets: {
    api: {
      type: "ref",
      paging: "none",
      sourceKey: "sales",
      columns: [
        { key: "region", label: "Region", type: "string" },
        { key: "sales", label: "Sales", type: "number" },
      ],
    },
  },
  filters: [
    {
      id: "region",
      type: "select",
      label: "Region",
      options: ["East", "West", "North"],
      bindings: [{ dataset: "api", field: "region" }],
    },
  ],
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "chart",
        type: "chart",
        title: "Sales by region",
        dataset: "api",
        props: { chartType: "bar", x: "region", series: [{ field: "sales", label: "Sales" }] },
      },
      { id: "table", type: "table", title: "Sales table", dataset: "api" },
    ],
  },
};

const sales: RowsResolver = async ({ purpose }) => {
  window.__rowsCalls.push(purpose);
  return {
    rows: [
      { region: "East", sales: 120 },
      { region: "West", sales: 95 },
      { region: "North", sales: 140 },
    ],
  };
};

createRoot(document.getElementById("root")!).render(
  <DistillRenderer
    ref={(handle: DistillHandle | null) => {
      window.__goToSlide = (index) => handle?.goToSlide(index);
    }}
    document={doc}
    mode={params.get("mode") === "slides" ? "slides" : "dashboard"}
    {...(params.get("target") === "print" ? { target: "print" as const } : {})}
    rowsResolvers={{ sales }}
  />,
);
