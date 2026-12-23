// The slide overview on a `url` dataset (m4.md 3.5, m5.md 3.6): a thumbnail draws the slide without a
// request to the host. The Renderer is mounted on the small DOM of fake-dom.ts, and the overview is
// opened with the deck's own button.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { z } from "zod";
import { defineBlock } from "../src/index.ts";
import { getMessages } from "../src/i18n/index.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import type { DistillErrorEvent, DistillRendererProps, UrlResult } from "../src/types.ts";
import { tick } from "./data-helpers.ts";
import { FakeElement, installFakeDom, type FakeDom } from "./fake-dom.ts";

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;
const roots: Root[] = [];

/** What charts and the slides measuring stage read, beyond the fake DOM. */
const LAYOUT: PropertyDescriptorMap = {
  children: {
    configurable: true,
    get(this: FakeElement) {
      return this.childNodes.filter((c) => c instanceof FakeElement);
    },
  },
  options: {
    configurable: true,
    get(this: FakeElement) {
      return this.find((el) => el.tagName === "OPTION");
    },
  },
  getElementsByClassName: {
    configurable: true,
    value(this: FakeElement, name: string) {
      return this.find((el) => (el.getAttribute("class") ?? "").split(" ").includes(name));
    },
  },
  offsetWidth: {
    configurable: true,
    get(this: FakeElement) {
      return this.box.width;
    },
  },
  getClientRects: { configurable: true, value: () => [] },
  focus: { configurable: true, value: () => {} },
  // closing and focus return of the overview ask it
  contains: { configurable: true, value: () => false },
  scrollIntoView: { configurable: true, value: () => {} },
};

beforeAll(async () => {
  dom = installFakeDom();
  Object.defineProperties(FakeElement.prototype, LAYOUT);
  Object.assign(globalThis.ResizeObserver.prototype, { unobserve() {} });
  Object.assign(globalThis, {
    CSS: { escape: (text: string) => text },
    // every thumbnail is in view
    IntersectionObserver: class {
      constructor(private readonly callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        this.callback([{ isIntersecting: true }]);
      }
      disconnect() {}
    },
  });
  createRoot = (await import("react-dom/client")).createRoot;
});
afterAll(() => {
  for (const key of Object.keys(LAYOUT)) Reflect.deleteProperty(FakeElement.prototype, key);
  Reflect.deleteProperty(globalThis, "CSS");
  Reflect.deleteProperty(globalThis, "IntersectionObserver");
  dom.restore();
});
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
});

const ERROR = getMessages("en").error;
const COLUMNS = [
  { key: "region", label: "Region", type: "string" },
  { key: "sales", label: "Sales", type: "number" },
];
const URL_ = "https://example.com/api/sales.json";
const ALLOWED = ["https://example.com/api/"];

const sleep = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await tick(32);
  });

async function mount(props: DistillRendererProps) {
  const ready: number[] = [];
  const events: DistillErrorEvent[] = [];
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  await act(async () => {
    root.render(
      <DistillRenderer
        onReady={({ errors }) => ready.push(errors)}
        onError={(event) => events.push(event)}
        {...props}
      />,
    );
    await tick(32);
  });
  await sleep(150);
  const diagnostics = () => events.flatMap((e) => (e.kind === "diagnostics" ? e.diagnostics : []));
  return { element, ready, diagnostics, text: () => element.textContent };
}

const deferred = () => {
  let resolve!: (value: UrlResult) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<UrlResult>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};

const urlDataset = { type: "url", url: URL_, columns: COLUMNS };
const doc = (children: object[], datasets: object = { api: urlDataset }) => ({
  version: "1",
  meta: { title: "Url", locale: "en-US" },
  datasets,
  root: { id: "root", type: "grid", children },
});

const LOADING = getMessages("en").loading;

const local = { type: "inline", columns: COLUMNS, rows: [{ region: "Northwest", sales: 3 }] };
/** Two slides: the deck shows the first, the url blocks are on the second. */
const deck = (second: object) =>
  doc(
    [
      {
        id: "s1",
        type: "section",
        title: "First",
        children: [{ id: "first", type: "table", title: "Local", dataset: "local" }],
      },
      { id: "s2", type: "section", title: "Second", children: [second] },
    ],
    { api: urlDataset, local },
  );
const chart = {
  id: "chart",
  type: "chart",
  title: "Sales chart",
  dataset: "api",
  props: { chartType: "bar", x: "region", series: [{ field: "sales" }] },
};
const custom = defineBlock({
  name: "x:rows",
  props: z.object({}),
  component: () => <p>custom drawn</p>,
});
const customBlock = {
  id: "c",
  type: "custom",
  name: "x:rows",
  title: "Custom",
  dataset: "api",
  props: {},
};

type View = Awaited<ReturnType<typeof mount>>;

async function openOverview(view: View) {
  const [button] = view.element.find(
    (el) => el.tagName === "BUTTON" && el.textContent === getMessages("en").slideOverview,
  );
  const props = Object.entries(button!).find(([key]) => key.startsWith("__reactProps"))![1] as {
    onClick(): void;
  };
  await act(async () => {
    props.onClick();
    await tick(32);
  });
  await sleep(150);
  return view.element.find((el) => el.getAttribute("data-distill-slide-overview") !== null)[0]!;
}

describe("the slide overview and a url dataset", () => {
  for (const [name, block, extra] of [
    ["chart", chart, {}],
    ["custom block", customBlock, { blocks: [custom] }],
  ] as const) {
    test(`a thumbnail of a ${name} asks the host for nothing and shows "not loaded"`, async () => {
      let calls = 0;
      const view = await mount({
        document: deck(block),
        mode: "slides",
        allowedUrls: ALLOWED,
        urlHandler: () => {
          calls++;
          return deferred().promise;
        },
        slots: { blockError: ({ children }) => <div>host error slot{children}</div> },
        ...extra,
      });
      expect(calls).toBe(0);
      const overview = await openOverview(view);
      expect(calls).toBe(0);
      expect(overview.textContent).toContain(LOADING);
      expect(overview.textContent).not.toContain("host error slot");
    });
  }

  test("rows the slide already has are not drawn in its thumbnail, as for a ref dataset", async () => {
    let calls = 0;
    const view = await mount({
      document: doc([customBlock]),
      mode: "slides",
      allowedUrls: ALLOWED,
      blocks: [custom],
      urlHandler: async () => {
        calls++;
        return { rows: [{ region: "Southeast", sales: 7 }] };
      },
    });
    expect(view.text()).toContain("custom drawn");
    const overview = await openOverview(view);
    expect(calls).toBe(1);
    expect(overview.textContent).toContain(LOADING);
    expect(overview.textContent).not.toContain("custom drawn");
  });

  test("a URL that is not allowed keeps its own fallback in the thumbnail", async () => {
    let calls = 0;
    const view = await mount({
      document: deck(chart),
      mode: "slides",
      allowedUrls: [],
      urlHandler: async () => {
        calls++;
        return { rows: [] };
      },
    });
    const overview = await openOverview(view);
    expect(calls).toBe(0);
    expect(overview.textContent).toContain(ERROR);
  });
});
