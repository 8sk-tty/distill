/**
 * What the polite live region of a cross-filter chart says (design v1/m5.md 3.4): a value is
 * announced only while the filter contains it. The hook is mounted on the small DOM of fake-dom.ts.
 */
import { safeParseDocument } from "@8sk-tty/distill-schema";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { useMarkClick } from "../src/blocks/chart/use-mark-click.ts";
import { getMessages } from "../src/i18n/index.ts";
import type { RenderContextValue } from "../src/internal/contracts.ts";
import { RenderContext } from "../src/renderer/context.ts";
import { installFakeDom, type FakeDom } from "./fake-dom.ts";

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;
let root: Root | undefined;

beforeAll(async () => {
  dom = installFakeDom();
  createRoot = (await import("react-dom/client")).createRoot;
});
afterAll(() => dom.restore());
afterEach(() => act(() => root?.unmount()));

const input = {
  version: "1",
  meta: { title: "t" },
  datasets: {
    d: {
      type: "inline",
      columns: [{ key: "region", label: "Region", type: "string" }],
      rows: [{ region: "East" }, { region: "West" }],
    },
  },
  filters: [
    {
      id: "region",
      type: "select",
      label: "Region",
      bindings: [{ dataset: "d", field: "region" }],
    },
  ],
  root: {
    id: "g",
    type: "grid",
    children: [{ id: "c", type: "chart", dataset: "d", props: { chartType: "bar" } }],
  },
};
const parsed = safeParseDocument(input);
if (!parsed.success) throw new Error("the fixture does not parse");
const { document } = parsed;
const rows = [{ region: "East" }, { region: "West" }];
const props = { crossFilter: { filter: "region" } };
const messages = getMessages("en-US");

/** A chart block whose host holds the filter value: `show` is what the host now renders. */
function mount() {
  let latest!: ReturnType<typeof useMarkClick>;
  const writes: unknown[] = [];
  function Probe() {
    latest = useMarkClick("c", props, "region", rows);
    return null;
  }
  root = createRoot(dom.document.createElement("div") as unknown as Element);
  const show = (value: string | undefined) => {
    const context = {
      document,
      target: "screen",
      messages,
      state: { switch: {}, sort: {}, filters: value === undefined ? {} : { region: value } },
      setFilter: (_id: string, next: unknown) => writes.push(next),
      report: () => {},
    } as unknown as RenderContextValue;
    act(() =>
      root!.render(
        <RenderContext.Provider value={context}>
          <Probe />
        </RenderContext.Provider>,
      ),
    );
  };
  const click = (row: number) =>
    act(() => latest.props.onMarkClick!({ row: rows[row]!, field: "region" }));
  show(undefined);
  return { show, click, writes, status: () => latest.status };
}

describe("the cross-filter status", () => {
  test("waits for the filter to contain the value: a rejected change is not announced", () => {
    const chart = mount();
    chart.click(0);
    expect(chart.writes).toEqual(["East"]);
    expect(chart.status()).toBe("");
    chart.show("East");
    expect(chart.status()).toContain("East");
  });

  test("is cleared when the filter changes elsewhere, and does not come back by itself", () => {
    const chart = mount();
    chart.click(0);
    chart.show("East");
    chart.show(undefined);
    expect(chart.status()).toBe("");
    // the filter bar, not this chart
    chart.show("East");
    expect(chart.status()).toBe("");
  });

  test("the same value applied again is announced again", () => {
    const chart = mount();
    chart.click(0);
    chart.show("East");
    chart.show("West");
    expect(chart.status()).toBe("");
    chart.click(0);
    chart.show("East");
    expect(chart.status()).toContain("East");
  });

  test("a value the host never took is dropped when the filter moves on", () => {
    const chart = mount();
    chart.click(0);
    chart.show("West");
    chart.show("East");
    expect(chart.status()).toBe("");
  });
});
