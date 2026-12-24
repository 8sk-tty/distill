// A chart and a table on `url` datasets in a browser: the retry of a failed chart, and slides whose url
// is refused; and a print tree with a custom block that waits for its rows. Spec: e2e/tests/chart-url-retry.spec.ts.
// URL: /chart-url.html (a dev-server page like cross-filter.html; it is not in the build's inputs).
// The host's `urlHandler` calls `fetch`, so the spec answers (and counts) the calls with `page.route`.
// Default: a dashboard with one bar chart. `?slot=error`: a `blockError` slot with its own button.
// `?mode=slides`: a deck with a table and a chart. `?allowed=none`: `allowedUrls` is empty.
// `?custom=1`: `target="print"` with a custom block without `async` in place of the chart.
// `?repeat=1`: a `repeat` of the dataset (a table per region) in place of the chart. Spec: e2e/tests/repeat.spec.ts.
// `window.__goToSlide(n)` calls the Renderer's handle.
import {
  DistillRenderer,
  defineBlock,
  type DistillHandle,
  type DistillSlots,
  type UrlRequest,
  type UrlResult,
} from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";
import { createRoot } from "react-dom/client";
import { z } from "zod";

declare global {
  interface Window {
    __goToSlide: (index: number) => void;
  }
}

const params = new URLSearchParams(location.search);
const slides = params.get("mode") === "slides";

const PREFIX = "https://data.example.test/api/";
const chart = {
  id: "chart",
  type: "chart",
  title: "Sales by region",
  dataset: "api",
  props: { chartType: "bar", x: "region", series: [{ field: "sales", label: "Sales" }] },
};
const table = { id: "table", type: "table", title: "Sales table", dataset: "api" };
const custom = params.get("custom") === "1";
const repeat = {
  id: "repeat",
  type: "repeat",
  title: "Sales per region",
  dataset: "api",
  props: { by: "region", template: { id: "t", type: "table" } },
};
const probe = { id: "probe", type: "custom", name: "x:rows", dataset: "api", props: {} };
const Rows = defineBlock({
  name: "x:rows",
  props: z.object({}),
  component: ({ data }) => (
    <p data-testid="rows">
      {data?.status} {data && "rows" in data ? data.rows.length : ""}
    </p>
  ),
});

const doc = {
  version: "1",
  meta: { title: "url", locale: "en-US" },
  datasets: {
    api: {
      type: "url",
      url: `${PREFIX}sales.json`,
      columns: [
        { key: "region", label: "Region", type: "string" },
        { key: "sales", label: "Sales", type: "number" },
      ],
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: params.has("repeat")
      ? [repeat]
      : custom
        ? [probe]
        : slides
          ? [table, chart]
          : [chart],
  },
};

const urlHandler = async ({ url }: UrlRequest): Promise<UrlResult> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as UrlResult;
};

const slots: DistillSlots | undefined =
  params.get("slot") === "error"
    ? {
        blockError: ({ retry }) => (
          <div>
            <p>The host could not load this.</p>
            {retry && (
              <button type="button" onClick={retry}>
                Ask again
              </button>
            )}
          </div>
        ),
      }
    : undefined;

createRoot(document.getElementById("root")!).render(
  <DistillRenderer
    ref={(handle: DistillHandle | null) => {
      window.__goToSlide = (index) => handle?.goToSlide(index);
    }}
    document={doc}
    mode={slides ? "slides" : "dashboard"}
    urlHandler={urlHandler}
    {...(custom ? { blocks: [Rows], target: "print" as const } : {})}
    allowedUrls={params.get("allowed") === "none" ? [] : [PREFIX]}
    {...(slots ? { slots } : {})}
  />,
);
