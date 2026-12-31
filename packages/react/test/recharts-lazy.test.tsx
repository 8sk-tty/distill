// The built-in chart before Recharts is read and when it cannot be read (docs/design/v1/m10-rc7.md 2). Everywhere else
// it is read before the tests start (`helpers/load-charts.ts`).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { act, StrictMode, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { rechartsPart } from "../src/blocks/chart/recharts-lazy.ts";
import { type ChartAdapterProps, DistillRenderer, rechartsAdapter } from "../src/index.ts";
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
beforeEach(() => {
  reads = [];
  Object.assign(
    rechartsPart,
    createLazyPart(
      "chart drawing",
      () =>
        new Promise((resolve, reject) => {
          reads.push({
            answer: () => resolve(Drawn as never),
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
    drawn: () => element.find((el) => el.hasAttribute("data-drawn")).length,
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
  children: [chart],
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
