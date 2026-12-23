// A chart on a `url` dataset through the real DistillRenderer (m5.md 3.6, 3.4): the loading, empty and
// error slots, and the retry of a failed one (the button, the focus and the announcement). Mounted on the
// small DOM of fake-dom.ts; e2e/tests/chart-url-retry.spec.ts presses the button with a real keyboard.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { getMessages } from "../src/i18n/index.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import type { DistillRendererProps, UrlResult } from "../src/types.ts";
import { tick } from "./data-helpers.ts";
import { FakeElement, installFakeDom, type FakeDom } from "./fake-dom.ts";

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;
const roots: Root[] = [];

/** What charts and the retry's focus handling read, beyond the fake DOM. */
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
  offsetWidth: {
    configurable: true,
    get(this: FakeElement) {
      return this.box.width;
    },
  },
  getElementsByClassName: {
    configurable: true,
    value(this: FakeElement, name: string) {
      return this.find((el) => (el.getAttribute("class") ?? "").split(" ").includes(name));
    },
  },
  getClientRects: { configurable: true, value: () => [] },
  getRootNode: {
    configurable: true,
    value(this: FakeElement) {
      return this.ownerDocument;
    },
  },
  contains: {
    configurable: true,
    value(this: FakeElement, node: FakeElement | null) {
      for (let at = node; at; at = at.parentNode) if (at === this) return true;
      return false;
    },
  },
  focus: {
    configurable: true,
    value(this: FakeElement) {
      this.ownerDocument!.activeElement = this;
    },
  },
};

beforeAll(async () => {
  dom = installFakeDom();
  Object.defineProperties(FakeElement.prototype, LAYOUT);
  Object.assign(globalThis.ResizeObserver.prototype, { unobserve() {} });
  Object.assign(globalThis, { CSS: { escape: (text: string) => text } });
  createRoot = (await import("react-dom/client")).createRoot;
});
afterAll(() => {
  for (const key of Object.keys(LAYOUT)) Reflect.deleteProperty(FakeElement.prototype, key);
  Reflect.deleteProperty(globalThis, "CSS");
  dom.restore();
});
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  dom.document.activeElement = null;
});

const { error: ERROR, loading: LOADING, empty: EMPTY, retry: RETRY } = getMessages("en");
const ALLOWED = ["https://example.com/api/"];
const ROWS = [{ region: "East", sales: 10 }];

const sleep = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await tick(32);
  });

const chartDoc = {
  version: "1",
  meta: { title: "Url", locale: "en-US" },
  datasets: {
    api: {
      type: "url",
      url: "https://example.com/api/sales.json",
      columns: [
        { key: "region", label: "Region", type: "string" },
        { key: "sales", label: "Sales", type: "number" },
      ],
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "chart",
        type: "chart",
        title: "Sales chart",
        dataset: "api",
        props: { chartType: "bar", x: "region", series: [{ field: "sales" }] },
      },
    ],
  },
};

/** A `urlHandler` whose calls the test answers one by one. */
function controlled() {
  const calls: { resolve(value: UrlResult): void; reject(error: Error): void }[] = [];
  const urlHandler = () =>
    new Promise<UrlResult>((resolve, reject) => {
      calls.push({ resolve, reject });
    });
  return { calls, urlHandler };
}

async function mount(props: Partial<DistillRendererProps>) {
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  await act(async () => {
    root.render(<DistillRenderer document={chartDoc} allowedUrls={ALLOWED} {...props} />);
    await tick(32);
  });
  await sleep(150);
  const block = () => element.find((el) => el.getAttribute("data-distill-block") === "chart")[0]!;
  const chart = () => block().find((el) => el.hasAttribute("data-distill-chart"))[0]!;
  const buttons = (label: string) =>
    block().find((el) => el.tagName === "BUTTON" && el.textContent === label);
  const live = () =>
    block().find(
      (el) =>
        el.tagName === "SPAN" &&
        el.getAttribute("aria-live") === "polite" &&
        el.getAttribute("class") === "ds:sr-only",
    );
  const drawn = () => block().find((el) => (el.getAttribute("class") ?? "").includes("recharts"));
  const rerender = async (next: Partial<DistillRendererProps>) => {
    await act(async () => {
      root.render(
        <DistillRenderer document={chartDoc} allowedUrls={ALLOWED} {...props} {...next} />,
      );
      await tick(32);
    });
    await sleep(150);
  };
  return { element, block, chart, buttons, live, drawn, rerender, text: () => block().textContent };
}

async function click(button: FakeElement) {
  const props = Object.entries(button).find(([key]) => key.startsWith("__reactProps"))![1] as {
    onClick(): void;
  };
  await act(async () => {
    props.onClick();
    await tick(32);
  });
  await sleep(50);
}

/** `blur` as React delivers it to the root; the fake DOM dispatches no events. */
async function blur(element: FakeElement) {
  const props = Object.entries(element).find(([key]) => key.startsWith("__reactProps"))![1] as {
    onBlur(event: unknown): void;
  };
  await act(async () => {
    props.onBlur({ target: element, currentTarget: element, relatedTarget: null });
    await tick(32);
  });
}

async function answer(run: () => void) {
  await act(async () => {
    run();
    await tick(32);
  });
  await sleep(150);
}

describe("retry of a chart whose url dataset failed", () => {
  test("loading, failed, retried and ready; the focus stays in the chart and the result is said", async () => {
    const api = controlled();
    const view = await mount({ urlHandler: api.urlHandler });
    expect(view.buttons(RETRY)).toHaveLength(0);
    await answer(() => api.calls[0]!.reject(new Error("boom")));
    expect(view.text()).toContain(ERROR);
    const [button] = view.buttons(RETRY);
    expect(button).toBeDefined();

    (button as unknown as HTMLElement).focus();
    await click(button!);
    expect(api.calls).toHaveLength(2);
    expect(view.buttons(RETRY)).toHaveLength(0);
    expect(dom.document.activeElement === view.chart()).toBe(true);
    expect(view.chart().getAttribute("tabindex")).toBe("-1");
    expect(view.live().map((el) => el.textContent)).toEqual([LOADING]);

    await answer(() => api.calls[1]!.resolve({ rows: ROWS }));
    expect(view.drawn()).not.toHaveLength(0);
    expect(view.live().map((el) => el.textContent)).toEqual([""]);
  });

  test("a retry that fails again brings the button back, usable", async () => {
    const api = controlled();
    const view = await mount({ urlHandler: api.urlHandler });
    await answer(() => api.calls[0]!.reject(new Error("boom")));
    await click(view.buttons(RETRY)[0]!);
    await answer(() => api.calls[1]!.reject(new Error("boom")));
    expect(view.live().map((el) => el.textContent)).toEqual([ERROR]);
    await click(view.buttons(RETRY)[0]!);
    expect(api.calls).toHaveLength(3);
    await answer(() => api.calls[2]!.resolve({ rows: ROWS }));
    expect(view.drawn()).not.toHaveLength(0);
  });

  test("the focus is left alone when it was not in the block", async () => {
    const api = controlled();
    const view = await mount({ urlHandler: api.urlHandler });
    await answer(() => api.calls[0]!.reject(new Error("boom")));
    for (const elsewhere of [dom.document.body, dom.document.documentElement]) {
      (elsewhere as unknown as HTMLElement).focus();
      await click(view.buttons(RETRY)[0]!);
      expect(dom.document.activeElement === elsewhere).toBe(true);
      expect(view.chart().hasAttribute("tabindex")).toBe(false);
      await answer(() => api.calls.at(-1)!.reject(new Error("boom")));
    }
  });

  test("the retry a custom blockError slot calls is announced and keeps the focus in the chart", async () => {
    const api = controlled();
    let retry: (() => void) | undefined;
    const view = await mount({
      urlHandler: api.urlHandler,
      slots: {
        blockError: (error) => {
          retry = error.retry;
          return (
            <button type="button" onClick={error.retry}>
              again
            </button>
          );
        },
      },
    });
    await answer(() => api.calls[0]!.reject(new Error("boom")));
    expect(typeof retry).toBe("function");
    const [button] = view.buttons("again");
    (button as unknown as HTMLElement).focus();
    await click(button!);
    expect(api.calls).toHaveLength(2);
    expect(dom.document.activeElement === view.chart()).toBe(true);
    expect(view.live().map((el) => el.textContent)).toEqual([LOADING]);
    await answer(() => api.calls[1]!.reject(new Error("boom")));
    expect(view.live().map((el) => el.textContent)).toEqual([ERROR]);
    expect(view.buttons("again")).toHaveLength(1);
    await click(view.buttons("again")[0]!);
    expect(api.calls).toHaveLength(3);
  });

  test("the print tree has no retry button", async () => {
    const view = await mount({
      target: "print",
      urlHandler: () => Promise.reject(new Error("boom")),
    });
    await sleep(300);
    expect(view.element.textContent).toContain(ERROR);
    expect(
      view.element.find((el) => el.tagName === "BUTTON" && el.textContent === RETRY).length,
    ).toBe(0);
  });

  test("the pages of the page preview have no retry button", async () => {
    const view = await mount({
      mode: "report",
      pagePreview: true,
      urlHandler: () => Promise.reject(new Error("boom")),
    });
    await sleep(300);
    const [pages] = view.element.find((el) => el.hasAttribute("data-distill-preview-content"));
    expect(pages?.textContent).toContain(ERROR);
    expect(pages!.find((el) => el.tagName === "BUTTON" && el.textContent === RETRY).length).toBe(0);
  });
});

describe("the note of a failed retry goes once the data is no longer failed", () => {
  const [chartBlock] = chartDoc.root.children;
  const pairDoc = {
    ...chartDoc,
    root: {
      ...chartDoc.root,
      children: [chartBlock, { ...chartBlock!, id: "other", title: "Other chart" }],
    },
  };
  const inlineDoc = {
    ...chartDoc,
    datasets: { api: { type: "inline", columns: chartDoc.datasets.api.columns, rows: ROWS } },
  };

  test("another chart on the same dataset retries successfully", async () => {
    const api = controlled();
    const view = await mount({ document: pairDoc, urlHandler: api.urlHandler });
    const other = () =>
      view.element.find((el) => el.getAttribute("data-distill-block") === "other")[0]!;
    await answer(() => api.calls[0]!.reject(new Error("boom")));
    await click(view.buttons(RETRY)[0]!);
    await answer(() => api.calls[1]!.reject(new Error("boom")));
    expect(view.live().map((el) => el.textContent)).toEqual([ERROR]);

    await click(other().find((el) => el.tagName === "BUTTON" && el.textContent === RETRY)[0]!);
    expect(view.live().map((el) => el.textContent)).toEqual([""]);
    await answer(() => api.calls[2]!.resolve({ rows: ROWS }));
    expect(view.drawn()).not.toHaveLength(0);
    expect(view.live().map((el) => el.textContent)).toEqual([""]);
  });

  test("the host replaces the document with a working one", async () => {
    const api = controlled();
    const view = await mount({ urlHandler: api.urlHandler });
    await answer(() => api.calls[0]!.reject(new Error("boom")));
    await click(view.buttons(RETRY)[0]!);
    await answer(() => api.calls[1]!.reject(new Error("boom")));
    const chart = view.chart();
    await view.rerender({ document: inlineDoc });
    expect(view.chart() === chart).toBe(true);
    expect(view.drawn()).not.toHaveLength(0);
    expect(view.live().map((el) => el.textContent)).toEqual([""]);
  });

  test("a ref table: the host replaces the source with a working one", async () => {
    const tableDoc = (sourceKey: string) => ({
      version: "1",
      meta: { title: "Ref", locale: "en-US" },
      datasets: { api: { type: "ref", sourceKey, columns: chartDoc.datasets.api.columns } },
      root: {
        id: "root",
        type: "grid",
        children: [{ id: "chart", type: "table", title: "Sales table", dataset: "api" }],
      },
    });
    const resolvers = {
      broken: () => Promise.reject(new Error("boom")),
      working: async () => ({ rows: ROWS, total: 1 }),
    };
    // The slot's button: its `retry` reaches the hook without the click delegation of the table root.
    const view = await mount({
      document: tableDoc("broken"),
      resolvers,
      slots: {
        blockError: ({ retry }) => (
          <button type="button" onClick={retry}>
            again
          </button>
        ),
      },
    });
    await click(view.buttons("again")[0]!);
    await sleep(150);
    expect(view.live().map((el) => el.textContent)).toContain(ERROR);
    await view.rerender({ document: tableDoc("working") });
    expect(view.text()).toContain("East");
    expect(view.live().map((el) => el.textContent)).not.toContain(ERROR);
  });
});

describe("a retry a slot kept after the dataset recovered", () => {
  test("does nothing: no note, and the focus stays where it is", async () => {
    const api = controlled();
    let kept: (() => void) | undefined;
    const view = await mount({
      urlHandler: api.urlHandler,
      slots: {
        blockError: (error) => {
          kept ??= error.retry;
          return (
            <button type="button" onClick={error.retry}>
              again
            </button>
          );
        },
      },
    });
    await answer(() => api.calls[0]!.reject(new Error("boom")));
    await click(view.buttons("again")[0]!);
    await answer(() => api.calls[1]!.resolve({ rows: ROWS }));
    const inside = view.drawn()[0]!;
    (inside as unknown as HTMLElement).focus();

    await answer(() => kept!());
    expect(api.calls).toHaveLength(2);
    expect(view.live().map((el) => el.textContent)).toEqual([""]);
    expect(dom.document.activeElement === inside).toBe(true);
    expect(view.chart().hasAttribute("tabindex")).toBe(false);
  });

  test("a ref table: nothing is said and the focus stays", async () => {
    let calls = 0;
    let kept: (() => void) | undefined;
    const view = await mount({
      document: {
        version: "1",
        meta: { title: "Ref", locale: "en-US" },
        datasets: { api: { type: "ref", sourceKey: "s", columns: chartDoc.datasets.api.columns } },
        root: {
          id: "root",
          type: "grid",
          children: [{ id: "chart", type: "table", title: "Sales table", dataset: "api" }],
        },
      },
      resolvers: {
        s: async () => {
          if (calls++ === 0) throw new Error("boom");
          return { rows: ROWS, total: 1 };
        },
      },
      slots: {
        blockError: (error) => {
          kept ??= error.retry;
          return (
            <button type="button" data-distill-retry="" onClick={error.retry}>
              again
            </button>
          );
        },
      },
    });
    await click(view.buttons("again")[0]!);
    await sleep(150);
    expect(view.text()).toContain("East");
    const before = dom.document.activeElement;
    await answer(() => kept!());
    expect(calls).toBe(2);
    expect(view.live().map((el) => el.textContent)).toEqual([""]);
    expect(dom.document.activeElement === before).toBe(true);
  });
});

describe("a kept retry acts on what the block shows now", () => {
  /** A `blockError` slot that keeps the first `retry` it was given. */
  function keeping() {
    const kept: { retry?: (() => void) | undefined } = {};
    const slots: DistillRendererProps["slots"] = {
      blockError: (error) => {
        kept.retry ??= error.retry;
        return (
          <button type="button" data-distill-retry="" onClick={error.retry}>
            again
          </button>
        );
      },
    };
    return { kept, slots };
  }

  test("a chart after the host replaced the document with one that fails too", async () => {
    const api = controlled();
    const { kept, slots } = keeping();
    const view = await mount({ urlHandler: api.urlHandler, slots });
    await answer(() => api.calls[0]!.reject(new Error("boom")));
    const nextDoc = {
      ...chartDoc,
      datasets: {
        api: { ...chartDoc.datasets.api, url: "https://example.com/api/next.json" },
      },
    };
    await view.rerender({ document: nextDoc });
    expect(api.calls).toHaveLength(2);
    await answer(() => api.calls[1]!.reject(new Error("boom")));

    await answer(() => kept.retry!());
    expect(api.calls).toHaveLength(3);
    expect(view.live().map((el) => el.textContent)).toEqual([LOADING]);
    await answer(() => api.calls[2]!.resolve({ rows: ROWS }));
    expect(view.drawn()).not.toHaveLength(0);
    expect(view.live().map((el) => el.textContent)).toEqual([""]);
  });

  test("a ref table after a sort change whose query fails too", async () => {
    const sorts: unknown[] = [];
    const { kept, slots } = keeping();
    const state = (dir?: "asc"): NonNullable<DistillRendererProps["state"]> => ({
      switch: {},
      sort: dir ? { chart: [{ field: "sales", dir }] } : {},
    });
    const view = await mount({
      document: {
        version: "1",
        meta: { title: "Ref", locale: "en-US" },
        datasets: { api: { type: "ref", sourceKey: "s", columns: chartDoc.datasets.api.columns } },
        root: {
          id: "root",
          type: "grid",
          children: [{ id: "chart", type: "table", title: "Sales table", dataset: "api" }],
        },
      },
      resolvers: {
        s: async (request) => {
          sorts.push(request.sort);
          if (sorts.length < 3) throw new Error("boom");
          return { rows: ROWS, total: 1 };
        },
      },
      state: state(),
      slots,
    });
    await view.rerender({ state: state("asc") });
    expect(sorts).toHaveLength(2);

    await answer(() => kept.retry!());
    await sleep(150);
    expect(sorts).toHaveLength(3);
    expect(sorts[2]).toEqual([{ field: "sales", dir: "asc" }]);
    expect(view.text()).toContain("East");
    expect(view.live().map((el) => el.textContent)).toEqual([""]);
  });
});

describe("a window blur during a retry", () => {
  test("leaves the focused chart able to hold the focus; a real move still ends it", async () => {
    const api = controlled();
    const view = await mount({ urlHandler: api.urlHandler });
    await answer(() => api.calls[0]!.reject(new Error("boom")));
    (view.buttons(RETRY)[0] as unknown as HTMLElement).focus();
    await click(view.buttons(RETRY)[0]!);
    const root = view.chart();
    expect(dom.document.activeElement === root).toBe(true);

    // Another window or tab: `blur` fires, the root stays the active element.
    await blur(root);
    expect(root.getAttribute("tabindex")).toBe("-1");

    // The focus moves elsewhere: the root is no longer the active element when `blur` fires.
    dom.document.activeElement = null;
    await blur(root);
    expect(root.hasAttribute("tabindex")).toBe(false);
  });

  test("a url table keeps the handoff: the view that replaces the pressed one takes over", async () => {
    const api = controlled();
    let kept: (() => void) | undefined;
    const view = await mount({
      document: {
        ...chartDoc,
        root: {
          id: "root",
          type: "grid",
          children: [{ id: "chart", type: "table", title: "Sales table", dataset: "api" }],
        },
      },
      urlHandler: api.urlHandler,
      slots: {
        blockError: (error) => {
          kept ??= error.retry;
          return <p>host error</p>;
        },
      },
    });
    await answer(() => api.calls[0]!.reject(new Error("boom")));
    // The focus is in the table (on the host's control), so the press moves it to the root.
    const inside = view.block().find((el) => el.tagName === "P" && el.textContent === "host error");
    (inside[0] as unknown as HTMLElement).focus();
    await answer(() => kept!());
    const root = view.block().find((el) => el.getAttribute("tabindex") === "-1")[0]!;
    expect(dom.document.activeElement === root).toBe(true);

    await blur(root);
    expect(root.getAttribute("tabindex")).toBe("-1");

    // A browser drops the focus to the page when the focused root is removed.
    const remove = root.parentNode!.removeChild.bind(root.parentNode!);
    root.parentNode!.removeChild = (child) => {
      if (child === root) dom.document.activeElement = null;
      return remove(child);
    };
    await answer(() => api.calls[1]!.resolve({ rows: ROWS }));
    const next = view.block().find((el) => el.getAttribute("tabindex") === "-1")[0];
    expect(next).toBeDefined();
    expect(next).not.toBe(root);
    expect(dom.document.activeElement === next).toBe(true);
  });
});

describe("the state slots of a chart on a url dataset", () => {
  const slots: DistillRendererProps["slots"] = {
    blockLoading: () => <p>host loading</p>,
    blockEmpty: () => <p>host empty</p>,
    blockError: ({ children }) => (
      <div>
        host error
        {children}
      </div>
    ),
  };

  test("loading, then ready", async () => {
    const api = controlled();
    const view = await mount({ urlHandler: api.urlHandler, slots });
    expect(view.text()).toContain("host loading");
    await answer(() => api.calls[0]!.resolve({ rows: ROWS }));
    expect(view.text()).not.toContain("host loading");
    expect(view.drawn()).not.toHaveLength(0);
  });

  test("loading, failed, retried with the button the error slot wraps, ready", async () => {
    const api = controlled();
    const view = await mount({ urlHandler: api.urlHandler, slots });
    await answer(() => api.calls[0]!.reject(new Error("boom")));
    expect(view.text()).toContain("host error");
    await click(view.buttons(RETRY)[0]!);
    expect(api.calls).toHaveLength(2);
    expect(view.text()).toContain("host loading");
    expect(view.text()).not.toContain("host error");
    await answer(() => api.calls[1]!.resolve({ rows: ROWS }));
    expect(view.drawn()).not.toHaveLength(0);
  });

  test("an empty result", async () => {
    const view = await mount({ urlHandler: async () => ({ rows: [] }), slots });
    expect(view.text()).toContain("host empty");
    expect(view.text()).not.toContain("host loading");
    expect(view.text()).not.toContain("host error");
  });

  test("an empty result without slots says there is no data", async () => {
    const view = await mount({ urlHandler: async () => ({ rows: [] }) });
    expect(view.text()).toContain(EMPTY);
    expect(view.buttons(RETRY)).toHaveLength(0);
  });
});

const NOT_LOADED = getMessages("en").chartPrintNotLoaded;

const browserPrint = async (event: "beforeprint" | "afterprint") => {
  await act(async () => {
    globalThis.dispatchEvent(new Event(event));
    await tick(32);
  });
  await sleep(150);
};

describe("a chart whose rows are still loading in a Ctrl+P snapshot", () => {
  const skeletons = (view: { block(): FakeElement }) =>
    view.block().find((el) => el.hasAttribute("data-skeleton-lines") || isSkeleton(el));
  const isSkeleton = (el: FakeElement) =>
    (el.getAttribute("class") ?? "").includes("animate-pulse");
  const settledAs = (view: { chart(): FakeElement }) =>
    view.chart().getAttribute("data-distill-settled");

  test("says so and settles; the live chart is back after the print and draws its rows", async () => {
    const api = controlled();
    const view = await mount({ urlHandler: api.urlHandler });
    expect(skeletons(view)).not.toHaveLength(0);
    await browserPrint("beforeprint");
    expect(view.text()).toContain(NOT_LOADED);
    expect(skeletons(view)).toHaveLength(0);
    expect(settledAs(view)).toBe("success");
    await browserPrint("afterprint");
    expect(view.text()).not.toContain(NOT_LOADED);
    expect(skeletons(view)).not.toHaveLength(0);
    expect(settledAs(view)).toBeNull();
    expect(api.calls).toHaveLength(1);
    await answer(() => api.calls[0]!.resolve({ rows: ROWS }));
    expect(view.drawn()).not.toHaveLength(0);
  });

  test('a complete print (`target="print"`) keeps waiting for its rows', async () => {
    const api = controlled();
    const view = await mount({ urlHandler: api.urlHandler, target: "print" });
    expect(view.text()).not.toContain(NOT_LOADED);
    expect(skeletons(view)).not.toHaveLength(0);
    expect(settledAs(view)).toBeNull();
  });

  // A chart cannot use a `ref` dataset (the parser rejects it), so there is no chart to say anything.
  test("a chart on a `ref` dataset stays a fallback", async () => {
    const errors: string[] = [];
    const view = await mount({
      document: {
        ...chartDoc,
        datasets: { api: { type: "ref", sourceKey: "s", columns: chartDoc.datasets.api.columns } },
      },
      onError: (event) => errors.push(event.kind),
    });
    await browserPrint("beforeprint");
    expect(view.element.textContent).toContain(getMessages("en").invalidBlock);
    expect(view.element.textContent).not.toContain(NOT_LOADED);
    expect(view.element.find((el) => el.hasAttribute("data-distill-chart"))).toHaveLength(0);
    await browserPrint("afterprint");
  });
});

describe("the sr-only cross-filter status of a chart", () => {
  const filtered = {
    ...chartDoc,
    datasets: { api: { type: "inline", columns: chartDoc.datasets.api.columns, rows: ROWS } },
    filters: [
      {
        id: "region",
        type: "select",
        label: "Region",
        bindings: [{ dataset: "api", field: "region" }],
      },
    ],
    root: {
      ...chartDoc.root,
      children: [
        {
          ...chartDoc.root.children[0]!,
          props: { ...chartDoc.root.children[0]!.props, crossFilter: { filter: "region" } },
        },
      ],
    },
  };

  test("is held by the chart's root, which takes no focus ring for it", async () => {
    const view = await mount({ document: filtered });
    expect(
      view.block().find((el) => el.hasAttribute("data-distill-cross-filter-status")),
    ).toHaveLength(1);
    const classes = (view.chart().getAttribute("class") ?? "").split(" ");
    expect(classes).toContain("ds:relative");
    expect(classes).not.toContain("ds:focus-visible:outline-2");
  });
});
