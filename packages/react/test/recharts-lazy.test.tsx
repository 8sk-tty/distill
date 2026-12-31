// The built-in chart before Recharts is read and when it cannot be read (docs/design/v1/m10-rc7.md 2). Everywhere else
// it is read before the tests start (`helpers/load-charts.ts`).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { act, StrictMode, type ReactNode, useEffect } from "react";
import type { Root } from "react-dom/client";
import { getMessages } from "../src/i18n/index.ts";
import { rechartsPart } from "../src/blocks/chart/recharts-lazy.ts";
import {
  type ChartAdapter,
  type ChartAdapterProps,
  type DistillErrorEvent,
  DistillRenderer,
  rechartsAdapter,
} from "../src/index.ts";
import { createLazyPart } from "../src/lazy/lazy-part.ts";
import { installFakeDom, type FakeDom } from "./fake-dom.ts";

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;
const loaded = { ...rechartsPart };
beforeAll(async () => {
  dom = installFakeDom();
  createRoot = (await import("react-dom/client")).createRoot;
});
afterAll(() => {
  Object.assign(rechartsPart, loaded);
  dom.restore();
});

/** The reads asked for so far, each answered by the test. */
let reads: { answer(): void; refuse(): void }[] = [];
const roots: Root[] = [];
const Drawn = () => <svg data-drawn="" />;
/** As the real chart does in a document: tells its block that it is drawn. */
function DrawnAndSettled({ onSettled }: ChartAdapterProps) {
  useEffect(() => onSettled("success"), [onSettled]);
  return <Drawn />;
}
let chartComponent: (props: ChartAdapterProps) => ReactNode;
beforeEach(() => {
  reads = [];
  chartComponent = Drawn;
  Object.assign(
    rechartsPart,
    createLazyPart(
      "chart drawing",
      () =>
        new Promise((resolve, reject) => {
          reads.push({
            answer: () => resolve(chartComponent as never),
            refuse: () => reject(new Error("404")),
          });
        }),
    ),
  );
});
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
});

function mount(node: ReactNode) {
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  const render = (next: ReactNode) => act(() => root.render(next));
  render(node);
  return {
    render,
    count: (text: string) => element.textContent.split(text).length - 1,
    drawn: () => element.find((el) => el.hasAttribute("data-drawn")).length,
    failed: () => element.find((el) => el.getAttribute("data-distill-status") === "error").length,
  };
}
const answer = (n: number) => act(async () => reads[n]!.answer());
/** Refuses the read and the one that follows by itself: the attempt fails. */
async function failAttempt() {
  const n = reads.length - 1;
  await act(async () => reads[n]!.refuse());
  await act(async () => reads[n + 1]!.refuse());
}
/** Longer than the "fonts + 2 frames" gate. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 80)));

const Component = rechartsAdapter.component;
const alone = (onSettled: (status: string) => void) => (
  <Component {...({ onSettled } as unknown as ChartAdapterProps)} />
);

describe("the component where a host draws it alone", () => {
  test("draws nothing and settles nothing until Recharts is read", async () => {
    const settled: string[] = [];
    const view = mount(alone((s) => settled.push(s)));
    expect(view.drawn()).toBe(0);
    expect(reads).toHaveLength(1);
    await answer(0);
    expect(view.drawn()).toBe(1);
    expect(settled).toEqual([]);
  });

  test("a failed read settles with an error and does not throw into the host's app", async () => {
    const settled: string[] = [];
    const view = mount(alone((s) => settled.push(s)));
    await failAttempt();
    expect(settled).toEqual(["error"]);
    expect(view.drawn()).toBe(0);
    expect(reads).toHaveLength(2);
  });

  test("StrictMode's second effect pass joins the running read", () => {
    mount(<StrictMode>{alone(() => {})}</StrictMode>);
    expect(reads).toHaveLength(1);
  });

  test("a chart that appears after a failure tries again, and its success draws the failed one too", async () => {
    const first = mount(alone(() => {}));
    await failAttempt();
    const settled: string[] = [];
    const second = mount(alone((s) => settled.push(s)));
    expect(reads).toHaveLength(3);
    expect(settled).toEqual([]);
    await answer(2);
    expect([first.drawn(), second.drawn()]).toEqual([1, 1]);
  });
});

const documentOf = (children: unknown[]) => ({
  version: "1",
  meta: { title: "t" },
  datasets: {
    d: {
      type: "inline",
      columns: [
        { key: "a", label: "A", type: "string" },
        { key: "b", label: "B", type: "number" },
      ],
      rows: [{ a: "x", b: 2 }],
    },
  },
  root: { id: "root", type: "grid", children },
});
const chart = {
  id: "c1",
  type: "chart",
  dataset: "d",
  props: { chartType: "bar", x: "a", series: [{ field: "b" }] },
};
const closed = {
  id: "s1",
  type: "section",
  title: "S",
  props: { collapsible: true, defaultOpen: false },
  children: [{ ...chart, id: "c0" }],
};

describe("onReady", () => {
  function renderer(children: unknown[]) {
    const ready: number[] = [];
    const view = mount(
      <DistillRenderer
        document={documentOf(children)}
        onReady={({ errors }) => ready.push(errors)}
      />,
    );
    return { ready, view };
  }

  test("waits for Recharts when the only chart is in a closed section", async () => {
    const { ready, view } = renderer([closed]);
    expect(reads).toHaveLength(1);
    await settle();
    expect(view.drawn()).toBe(0);
    expect(ready).toEqual([]);
    await answer(0);
    await settle();
    expect(ready).toEqual([0]);
  });

  test("a document without a chart asks for nothing and waits for nothing", async () => {
    const { ready } = renderer([{ id: "m", type: "markdown", props: { content: "t" } }]);
    await settle();
    expect(reads).toHaveLength(0);
    expect(ready).toEqual([0]);
  });
});

describe("a failure or a late read in a document", () => {
  type Told = { code: string; blockId?: string | undefined; path: string };
  function renderer(
    children: unknown[],
    props: { readyTimeout?: number; chartAdapters?: ChartAdapter[] } = {},
  ) {
    chartComponent = DrawnAndSettled;
    const ready: number[] = [];
    const told: Told[] = [];
    const onError = (event: DistillErrorEvent) => {
      if (event.kind === "render") told.push({ code: "render", blockId: event.blockId, path: "" });
      if (event.kind !== "diagnostics") return;
      for (const d of event.diagnostics)
        told.push({ code: d.code, blockId: d.blockId, path: d.path.join(".") });
    };
    const node = (list: unknown[]) => (
      <DistillRenderer
        document={documentOf(list)}
        onReady={({ errors }) => ready.push(errors)}
        onError={onError}
        {...props}
      />
    );
    const view = mount(node(children));
    return { ready, told, view, show: (list: unknown[]) => view.render(node(list)) };
  }
  const codes = (told: Told[]) => told.map((t) => `${t.code} ${t.blockId ?? t.path}`).sort();
  const second = { ...chart, id: "c2" };
  const text = { id: "m", type: "markdown", props: { content: "t" } };

  test("each chart on screen shows its fallback, and is the error", async () => {
    const { ready, told, view } = renderer([chart, second, closed, text]);
    await failAttempt();
    await settle();
    expect([view.drawn(), view.failed()]).toEqual([0, 2]);
    expect(codes(told)).toEqual([
      "chart_adapter_error c1",
      "chart_adapter_error c2",
      "render c1",
      "render c2",
    ]);
    expect(ready).toEqual([2]);
  });

  test("with every chart in a closed section, the document tells it once and counts one error", async () => {
    const { ready, told } = renderer([closed, text]);
    await failAttempt();
    await settle();
    expect(codes(told)).toEqual(["chart_adapter_error root"]);
    expect(ready).toEqual([1]);
  });

  test("the automatic second read leaves no trace when it succeeds", async () => {
    const { ready, told, view } = renderer([chart]);
    await act(async () => reads[0]!.refuse());
    await settle();
    expect(ready).toEqual([]);
    await answer(1);
    await settle();
    expect([view.drawn(), told, ready]).toEqual([1, [], [0]]);
  });

  test("a later success redraws every chart that failed", async () => {
    const { ready, told, view, show } = renderer([chart, second]);
    await failAttempt();
    await settle();
    expect([view.failed(), ready]).toEqual([2, [2]]);
    const before = told.length;
    show([chart, second, text]); // another document: another wait, which asks again
    expect(reads).toHaveLength(3);
    await answer(2);
    await settle();
    expect([view.drawn(), view.failed()]).toEqual([2, 0]);
    expect(told).toHaveLength(before);
    expect(ready).toEqual([2, 0]);
  });

  test("a success brought by a chart elsewhere on the page redraws the ones that failed here", async () => {
    const { view } = renderer([chart]);
    await failAttempt();
    await settle();
    mount(alone(() => {}));
    await answer(2);
    expect([view.drawn(), view.failed()]).toEqual([1, 0]);
  });

  test("a chart that failed for its own data stays as it is after a later success", async () => {
    const throwing: ChartAdapter = {
      ...rechartsAdapter,
      name: "host",
      component: () => {
        throw new Error("host");
      },
    };
    const { told, view } = renderer([chart], { chartAdapters: [throwing] });
    await settle();
    const before = codes(told);
    expect(view.failed()).toBe(1);
    mount(alone(() => {}));
    await answer(reads.length - 1);
    await settle();
    expect([view.failed(), codes(told)]).toEqual([1, before]);
  });

  test("a late read times out each chart that waits for it, and draws them when it comes", async () => {
    const { ready, told, view } = renderer([chart, second], { readyTimeout: 30 });
    await settle();
    await settle();
    expect(codes(told)).toEqual(["ready_timeout c1", "ready_timeout c2"]);
    expect(ready).toEqual([2]);
    await answer(0);
    await settle();
    expect(view.drawn()).toBe(2);
    expect(ready).toEqual([2]);
  });

  test("a late read with every chart in a closed section times out once, at the document", async () => {
    const { ready, told } = renderer([closed], { readyTimeout: 30 });
    await settle();
    await settle();
    expect(codes(told)).toEqual(["ready_timeout root"]);
    expect(ready).toEqual([1]);
    await failAttempt();
    await settle();
    expect(codes(told)).toEqual(["ready_timeout root"]);
  });
});

describe("after a failure, a new wait for `onReady` starts another attempt", () => {
  const document = documentOf([chart, closed]);
  const state = { switch: {}, sort: {} };
  const report = { document, state, mode: "report" as const };

  test.each([
    ["the same props", {}, 2],
    ["the state of the display", { state: { ...state, hiddenSeries: { c1: ["b"] } } }, 3],
    ["`pagePreview`", { pagePreview: true }, 3],
  ])("%s", async (_name, change, expected) => {
    chartComponent = DrawnAndSettled;
    const view = mount(<DistillRenderer {...report} />);
    await failAttempt();
    await settle();
    view.render(<DistillRenderer {...report} {...change} />);
    await settle();
    expect(reads).toHaveLength(expected);
  });
});

describe("Ctrl+P before Recharts is read", () => {
  const NOT_LOADED = getMessages("en").chartPrintNotLoaded;
  const browserPrint = async (event: "beforeprint" | "afterprint") => {
    await act(async () => {
      globalThis.dispatchEvent(new Event(event));
    });
    await settle();
  };
  const open = (chartAdapters?: ChartAdapter[]) => {
    chartComponent = DrawnAndSettled;
    return mount(
      <DistillRenderer
        document={documentOf([chart, closed])}
        locale="en"
        {...(chartAdapters && { chartAdapters })}
      />,
    );
  };

  test("a note stands for each chart, also one that only paper shows; the charts are drawn after the print", async () => {
    const view = open();
    expect(view.count(NOT_LOADED)).toBe(0);
    await browserPrint("beforeprint");
    expect(view.count(NOT_LOADED)).toBe(2);
    await browserPrint("afterprint");
    expect(view.count(NOT_LOADED)).toBe(0);
    await answer(0);
    expect([view.drawn(), reads.length]).toEqual([1, 1]);
  });

  test("once it is read, the print shows the charts", async () => {
    const view = open();
    await answer(0);
    await browserPrint("beforeprint");
    expect([view.count(NOT_LOADED), view.drawn()]).toEqual([0, 2]);
    await browserPrint("afterprint");
  });

  test("after a failure the print asks for nothing; closing it starts another attempt", async () => {
    const view = open();
    await failAttempt();
    await browserPrint("beforeprint");
    expect(reads).toHaveLength(2);
    expect(view.count(NOT_LOADED)).toBe(1); // the chart in the closed section; the other shows its fallback
    await browserPrint("afterprint");
    expect(reads).toHaveLength(3);
  });

  test("a host's component around the built-in chart prints the note too, while Recharts is read and after a failure", async () => {
    const wrapped: ChartAdapter = {
      ...rechartsAdapter,
      name: "host",
      component: (props) => <Component {...props} />,
    };
    const view = open([wrapped]);
    await browserPrint("beforeprint");
    expect([view.count(NOT_LOADED), reads.length]).toEqual([2, 1]);
    await browserPrint("afterprint");
    expect(view.count(NOT_LOADED)).toBe(0);
    await failAttempt();
    await browserPrint("beforeprint");
    // the chart in the closed section; the other shows its fallback
    expect([view.count(NOT_LOADED), view.failed(), reads.length]).toEqual([1, 1, 2]);
    await browserPrint("afterprint");
  });

  test("the note settles a chart inside a host's component: the print does not wait until the timeout", async () => {
    const wrapped: ChartAdapter = {
      ...rechartsAdapter,
      name: "host",
      component: (props) => <Component {...props} />,
    };
    const codes: string[] = [];
    const view = mount(
      <DistillRenderer
        document={documentOf([chart])}
        locale="en"
        readyTimeout={30}
        chartAdapters={[wrapped]}
        onError={(e) => {
          if (e.kind === "diagnostics") codes.push(...e.diagnostics.map((d) => d.code));
        }}
      />,
    );
    await browserPrint("beforeprint");
    await settle();
    expect([view.count(NOT_LOADED), codes]).toEqual([1, []]);
    await browserPrint("afterprint");
  });

  test("a host's own chart is printed as it is", async () => {
    const own: ChartAdapter = { ...rechartsAdapter, name: "host", component: DrawnAndSettled };
    const view = open([own]);
    await browserPrint("beforeprint");
    expect([view.count(NOT_LOADED), view.drawn()]).toEqual([0, 2]);
    await browserPrint("afterprint");
  });
});
