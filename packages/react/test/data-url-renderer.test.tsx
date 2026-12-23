// m5.md 3.6 through the Renderer: what the blocks and the slides deck do with a `url` dataset that is
// loading, failed, refused or has no handler. The Renderer is mounted on the small DOM of fake-dom.ts,
// so the requests are the ones the frame builds (a store test that builds them by hand cannot tell).
// Also, for `url` and `ref` datasets: Ctrl+P keeps the subscription, and a custom block waits for ready.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { z } from "zod";
import { defineBlock } from "../src/index.ts";
import { getMessages } from "../src/i18n/index.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import type {
  DatasetState,
  DistillErrorEvent,
  DistillRendererProps,
  UrlResult,
} from "../src/types.ts";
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

const chartDoc = doc([
  {
    id: "chart",
    type: "chart",
    title: "Sales chart",
    dataset: "api",
    props: { chartType: "bar", x: "region", series: [{ field: "sales" }] },
  },
]);

describe("a chart on a url dataset", () => {
  test("shows its skeleton while loading: not ready, no error", async () => {
    const call = deferred();
    const view = await mount({
      document: chartDoc,
      allowedUrls: ALLOWED,
      urlHandler: () => call.promise,
    });
    expect(view.text()).not.toContain(ERROR);
    expect(view.ready).toEqual([]);
    expect(view.element.find((el) => el.hasAttribute("data-distill-ready"))).toHaveLength(0);

    await act(async () => {
      call.resolve({ rows: [{ region: "East", sales: 10 }] });
      await tick(32);
    });
    await sleep(150);
    expect(view.text()).not.toContain(ERROR);
    // A chart never settles on the fake DOM (it has no layout): e2e/tests/next-url-dataset.spec.ts
    // checks the ready mark. Here it is enough that the rows are drawn.
    expect(
      view.element.find((el) => (el.getAttribute("class") ?? "").includes("recharts")),
    ).not.toHaveLength(0);
  });

  test("a failed call is an error that settles as one", async () => {
    const view = await mount({
      document: chartDoc,
      allowedUrls: ALLOWED,
      urlHandler: async () => {
        throw new Error("boom");
      },
    });
    expect(view.text()).toContain(ERROR);
    expect(view.ready).toEqual([1]);
  });
});

describe("a custom block on a url dataset", () => {
  const seen: (DatasetState | undefined)[] = [];
  const Probe = defineBlock({
    name: "x:probe",
    props: z.object({}),
    component: ({ data }) => {
      seen.push(data);
      return null;
    },
  });
  const probeDoc = doc([
    { id: "probe", type: "custom", name: "x:probe", dataset: "api", props: {} },
  ]);
  const shape = () => {
    const data = seen.at(-1);
    return data && [data.kind, data.kind === "ref" ? undefined : data.status];
  };

  for (const [name, settle, status] of [
    ["loading", () => new Promise<never>(() => {}), "loading"],
    ["failed", () => Promise.reject(new Error("boom")), "error"],
  ] as const) {
    test(`gets a print-shaped ${name} state`, async () => {
      seen.length = 0;
      await mount({
        document: probeDoc,
        blocks: [Probe],
        allowedUrls: ALLOWED,
        urlHandler: settle,
      });
      expect(shape()).toEqual(["print", status]);
    });
  }
});

describe("retry for a custom block on a failed url dataset", () => {
  const seen: { data: DatasetState | undefined; target: string }[] = [];
  const Probe = defineBlock({
    name: "x:probe",
    props: z.object({}),
    component: ({ data, target }) => {
      seen.push({ data, target });
      return null;
    },
  });
  const probe = { id: "probe", type: "custom", name: "x:probe", dataset: "api", props: {} };
  const retryOf = (data: DatasetState | undefined) =>
    data?.kind === "print" ? data.retry : undefined;
  const failingOnce = () => {
    let calls = 0;
    return async () => {
      if (++calls === 1) throw new Error("boom");
      return { rows: [{ region: "East", sales: 10 }] };
    };
  };
  const failing = () => Promise.reject(new Error("boom"));

  for (const mode of ["dashboard", "slides"] as const) {
    test(`${mode}: data.retry() asks again and the block gets the rows`, async () => {
      seen.length = 0;
      await mount({
        document: doc([probe]),
        mode,
        blocks: [Probe],
        allowedUrls: ALLOWED,
        urlHandler: failingOnce(),
      });
      await sleep(150);
      const retry = retryOf(seen.at(-1)?.data);
      expect(typeof retry).toBe("function");
      await act(async () => {
        retry?.();
        await tick(32);
      });
      await sleep(150);
      const data = seen.at(-1)?.data;
      expect(data?.kind === "inline" ? data.rows : data?.status).toEqual([
        { region: "East", sales: 10 },
      ]);
    });
  }

  for (const [name, props] of [
    ["the print tree", { target: "print" }],
    ["the page preview", { mode: "report", pagePreview: true }],
  ] as const) {
    test(`${name} has no retry`, async () => {
      seen.length = 0;
      await mount({
        document: doc([probe]),
        blocks: [Probe],
        allowedUrls: ALLOWED,
        urlHandler: failing,
        ...props,
      });
      await sleep(300);
      const printed = seen.filter(
        ({ data, target }) => target === "print" && data?.status === "error",
      );
      expect(printed.length).toBeGreaterThan(0);
      expect(printed.filter(({ data }) => retryOf(data))).toEqual([]);
    });
  }
});

describe("a url table after a successful retry", () => {
  test("a later change of view does not bring back the live region of that press", async () => {
    // The fake observer reports no size: this one does, so the resize below changes the tier.
    const resizers = new Set<() => void>();
    const Observer = globalThis.ResizeObserver;
    let width = 390;
    globalThis.ResizeObserver = class {
      private readonly run: () => void;
      constructor(callback: ResizeObserverCallback) {
        const entry = () => ({ contentRect: { width, height: 800 } }) as ResizeObserverEntry;
        this.run = () => callback([entry()], this);
      }
      observe() {
        resizers.add(this.run);
      }
      unobserve() {}
      disconnect() {
        resizers.delete(this.run);
      }
    };
    dom.resize(width, 800);
    try {
      let calls = 0;
      // the retry a `blockError` slot is given: a press without a click
      let press: (() => void) | undefined;
      const view = await mount({
        slots: {
          blockError: ({ retry, children }) => {
            press = retry;
            return <>{children}</>;
          },
        },
        document: doc([
          { id: "t", type: "table", title: "T", dataset: "api", props: { mobile: "cards" } },
        ]),
        allowedUrls: ALLOWED,
        urlHandler: async () => {
          if (++calls === 1) throw new Error("boom");
          return { rows: [{ region: "East", sales: 10 }] };
        },
      });
      const block = () =>
        view.element.find((el) => el.getAttribute("data-distill-block") === "t")[0]!;
      const live = () =>
        block().find(
          (el) =>
            el.getAttribute("aria-live") === "polite" && el.getAttribute("class") === "ds:sr-only",
        );
      await act(async () => {
        press?.();
        await tick(32);
      });
      await sleep(150);
      const cards = () => block().find((el) => el.hasAttribute("data-distill-card"));
      expect(cards().length).toBeGreaterThan(0);
      await act(async () => {
        width = 1200;
        dom.resize(width, 800);
        for (const run of resizers) run();
        await tick(32);
      });
      await sleep(150);
      expect(cards()).toHaveLength(0);
      expect(live()).toHaveLength(0);
    } finally {
      dom.resize(600, 400);
      globalThis.ResizeObserver = Observer;
    }
  });
});

describe("a slides deck with a url table that cannot be fetched", () => {
  const deck = doc(
    [
      { id: "bad", type: "table", title: "Refused table", dataset: "api" },
      { id: "good", type: "table", title: "Good table", dataset: "local" },
    ],
    {
      api: urlDataset,
      local: { type: "inline", columns: COLUMNS, rows: [{ region: "Northwest", sales: 3 }] },
    },
  );
  const cases = [
    [
      "outside allowedUrls",
      { allowedUrls: [], urlHandler: async () => ({ rows: [] }) },
      "url_not_allowed",
    ],
    ["without urlHandler", { allowedUrls: ALLOWED }, "url_handler_missing"],
  ] as const;

  for (const [name, access, code] of cases) {
    test(`${name}: the other slides are drawn, the table shows its fallback, ready settles`, async () => {
      const view = await mount({ document: deck, mode: "slides", readyTimeout: 100, ...access });
      await sleep(150);
      expect(view.text()).toContain("Northwest");
      expect(view.text()).toContain("Refused table");
      expect(view.ready).toHaveLength(1);
      expect(view.diagnostics().map((d) => d.code)).toContain(code);
    });
  }
});

describe("diagnostics", () => {
  const table = doc([{ id: "t", type: "table", title: "T", dataset: "api" }]);

  test("url_handler_missing is a warning (m5.md 3.6)", async () => {
    const view = await mount({ document: table, allowedUrls: ALLOWED });
    const found = view.diagnostics().find((d) => d.code === "url_handler_missing");
    expect(found?.severity).toBe("warning");
  });
});

describe("a slide table on a url dataset that failed", () => {
  test("can be retried, so it has the live region a retry is announced in", async () => {
    const view = await mount({
      document: doc([{ id: "t", type: "table", title: "T", dataset: "api" }]),
      mode: "slides",
      readyTimeout: 100,
      allowedUrls: ALLOWED,
      urlHandler: async () => {
        throw new Error("boom");
      },
    });
    await sleep(150);
    expect(view.text()).toContain(ERROR);
    // The deck has live regions of its own: only the one in the table block counts.
    const [block] = view.element.find((el) => el.getAttribute("data-distill-block") === "t");
    const live = block?.find(
      (el) =>
        el.getAttribute("aria-live") === "polite" && el.getAttribute("class") === "ds:sr-only",
    );
    expect(live).toHaveLength(1);
  });
});

/** Ctrl+P on a screen tree: the events of the browser. */
const browserPrint = async (event: "beforeprint" | "afterprint") => {
  await act(async () => {
    globalThis.dispatchEvent(new Event(event));
    await tick(32);
  });
  await sleep(100);
};

const refDataset = { type: "ref", sourceKey: "sales", columns: COLUMNS };
const EAST = [{ region: "East", sales: 10 }];

/** A custom block without `async`, and what it was given. */
const probed = () => {
  const seen: { data: DatasetState | undefined; target: string }[] = [];
  const block = defineBlock({
    name: "x:probe",
    props: z.object({}),
    component: ({ data, target }) => {
      seen.push({ data, target });
      return null;
    },
  });
  const probe = { id: "probe", type: "custom", name: "x:probe", dataset: "api", props: {} };
  return { seen, block, document: (dataset: object) => doc([probe], { api: dataset }) };
};

/** One call of a resolver or a `urlHandler`, answered by the test. */
const held = (kind: "url" | "ref") => {
  const signals: AbortSignal[] = [];
  const call = deferred();
  const ask = (signal: AbortSignal) => {
    signals.push(signal);
    return call.promise;
  };
  const answer = async (ok: boolean) => {
    await act(async () => {
      if (ok) call.resolve({ rows: EAST, total: 1 } as UrlResult);
      else call.reject(new Error("boom"));
      await tick(32);
    });
    await sleep(150);
  };
  const props: Partial<DistillRendererProps> =
    kind === "url"
      ? { allowedUrls: ALLOWED, urlHandler: ({ signal }) => ask(signal) }
      : { resolvers: { sales: ({ signal }) => ask(signal) as never } };
  return { signals, answer, props, dataset: kind === "url" ? urlDataset : refDataset };
};

describe("Ctrl+P and back keeps the data subscription of a block", () => {
  for (const kind of ["url", "ref"] as const) {
    test(`${kind}: a call in flight is neither aborted nor made again`, async () => {
      const probe = probed();
      const source = held(kind);
      await mount({
        document: probe.document(source.dataset),
        blocks: [probe.block],
        ...source.props,
      });
      await browserPrint("beforeprint");
      expect(probe.seen.at(-1)?.target).toBe("print");
      await browserPrint("afterprint");
      expect(source.signals.map((s) => s.aborted)).toEqual([false]);
    });

    test(`${kind}: a failed call is not made again, and the snapshot has no retry`, async () => {
      const probe = probed();
      const source = held(kind);
      await mount({
        document: probe.document(source.dataset),
        blocks: [probe.block],
        ...source.props,
      });
      await source.answer(false);
      await browserPrint("beforeprint");
      const printed = probe.seen.filter(({ target }) => target === "print");
      expect(printed.length).toBeGreaterThan(0);
      expect(printed.filter(({ data }) => data?.kind === "print" && data.retry)).toEqual([]);
      await browserPrint("afterprint");
      expect(source.signals).toHaveLength(1);
    });
  }
});

describe("a custom block without `async` is not ready while its data is loading", () => {
  for (const kind of ["url", "ref"] as const) {
    for (const [how, ok] of [
      ["arrive", true],
      ["fail", false],
    ] as const) {
      test(`${kind}, target="print": ready once the rows ${how}`, async () => {
        const probe = probed();
        const source = held(kind);
        const view = await mount({
          document: probe.document(source.dataset),
          blocks: [probe.block],
          target: "print",
          ...source.props,
        });
        expect(view.ready).toEqual([]);
        await source.answer(ok);
        expect(view.ready).toHaveLength(1);
      });
    }
  }

  test("the readiness timeout still applies", async () => {
    const probe = probed();
    const source = held("url");
    const view = await mount({
      document: probe.document(source.dataset),
      blocks: [probe.block],
      readyTimeout: 20,
      ...source.props,
    });
    await sleep(100);
    expect(view.ready).toEqual([1]);
  });

  test("Ctrl+P on a loading screen view is not held: its snapshot may never load", async () => {
    const probe = probed();
    const source = held("url");
    const view = await mount({
      document: probe.document(source.dataset),
      blocks: [probe.block],
      ...source.props,
    });
    expect(view.ready).toEqual([]);
    await browserPrint("beforeprint");
    expect(view.ready).toEqual([0]);
  });
});
