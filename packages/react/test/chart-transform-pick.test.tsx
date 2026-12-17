// M3 D1 round 3: `transform.pick` narrows `state.columns` to what a table shows, but a chart reads its
// x and series fields from the rows, so the labels, types and formats of the columns `pick` left out
// must still reach it (`allColumnsOf`). A chart with `pick: ["month"]` and two series keeps the series
// names ("売上", "原価"), not the raw keys.
import { describe, expect, test } from "bun:test";
import type { Transform } from "@8sk-tty/distill-schema";
import { renderToString } from "react-dom/server";
import { Chart } from "../src/blocks/chart/index.tsx";
import { createFormatters, getMessages } from "../src/i18n/index.ts";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import type { BlockComponentProps } from "../src/types.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";
import { legendButtons, monthColumns, monthRows } from "./chart-render-helper.tsx";
import { harness, inlineEntry, request } from "./data-helpers.ts";

const props = { chartType: "bar", x: "month", series: [{ field: "sales" }, { field: "cost" }] };

function renderPicked(transform: Transform): string {
  const h = harness({ datasets: { t: inlineEntry(monthRows, monthColumns) } });
  const consumer = h.store.createConsumer(request({ datasetKey: "t", transform }));
  const data = consumer.read("screen", 500);
  if (!data) throw new Error("no state");
  const locale = "ja-JP";
  const env = {
    width: { kind: "grid", span: 12 },
    scrollElement: undefined,
    messages: getMessages(locale),
    ...ENV_V03_DEFAULTS,
    hiddenSeries: [],
    setHiddenSeries: () => {},
    palette: undefined,
  } as never;
  const p: BlockComponentProps<unknown> = {
    block: { id: "c1", type: "chart", dataset: "t", props },
    data,
    mode: "report",
    target: "screen",
    tier: "wide",
    format: createFormatters({ locale, meta: { title: "t" } as never }),
    reportSettled: () => {},
  };
  return renderToString(
    <BlockEnvironmentContext.Provider value={env}>
      <Chart {...p} />
    </BlockEnvironmentContext.Provider>,
  );
}

describe("a chart whose transform picks columns", () => {
  test("without pick: the series are named by their column labels", () => {
    const names = legendButtons(renderPicked({})).map((b) => b.name);
    expect(names).toEqual(["売上 の表示を切り替え", "原価 の表示を切り替え"]);
  });

  test("pick that leaves the series out: the series keep their column labels", () => {
    const names = legendButtons(renderPicked({ pick: ["month"] })).map((b) => b.name);
    expect(names).toEqual(["売上 の表示を切り替え", "原価 の表示を切り替え"]);
  });

  test("pick that leaves the x column out: the chart is the same as without pick", () => {
    const picked = renderPicked({ pick: ["sales", "cost"] });
    expect(legendButtons(picked)).toEqual(legendButtons(renderPicked({})));
  });
});
