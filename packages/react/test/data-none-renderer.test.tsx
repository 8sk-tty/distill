// rc.2 design 3.1 through the Renderer: a `ref` dataset with `paging: "none"` shows what the same
// document with a `url` dataset shows. The Renderer is mounted on the small DOM of fake-dom.ts.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { safeParseDocument, type Block } from "@8sk-tty/distill-schema";
import { getMessages } from "../src/i18n/index.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import { detectMissingResolver } from "../src/renderer/request.ts";
import type { DistillErrorEvent, DistillRendererProps, Row } from "../src/types.ts";
import { tick } from "./data-helpers.ts";
import { FakeElement, installFakeDom, type FakeDom } from "./fake-dom.ts";

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;
const roots: Root[] = [];
/** The names of the files saved. */
const saved: string[] = [];
let createObjectURL: { mockRestore(): void };

/** What charts, the slides stage and a download need, beyond the fake DOM. */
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
  contains: { configurable: true, value: () => false },
  getRootNode: { configurable: true, value: () => dom.document },
  scrollIntoView: { configurable: true, value: () => {} },
  append: {
    configurable: true,
    value(this: FakeElement, child: FakeElement) {
      this.appendChild(child);
    },
  },
  remove: {
    configurable: true,
    value(this: FakeElement) {
      this.parentNode?.removeChild(this);
    },
  },
  click: {
    configurable: true,
    value(this: FakeElement & { download?: string }) {
      saved.push(this.download ?? "");
    },
  },
};

beforeAll(async () => {
  dom = installFakeDom();
  Object.defineProperties(FakeElement.prototype, LAYOUT);
  Object.assign(globalThis.ResizeObserver.prototype, { unobserve() {} });
  Object.assign(globalThis, {
    CSS: { escape: (text: string) => text },
    IntersectionObserver: class {
      constructor(private readonly callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        this.callback([{ isIntersecting: true }]);
      }
      disconnect() {}
    },
  });
  createObjectURL = spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
  createRoot = (await import("react-dom/client")).createRoot;
});
afterAll(() => {
  for (const key of Object.keys(LAYOUT)) Reflect.deleteProperty(FakeElement.prototype, key);
  Reflect.deleteProperty(globalThis, "CSS");
  Reflect.deleteProperty(globalThis, "IntersectionObserver");
  createObjectURL.mockRestore();
  dom.restore();
});
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  saved.length = 0;
});

const en = getMessages("en");
const COLUMNS = [
  { key: "region", label: "Region", type: "string" },
  { key: "sales", label: "Sales", type: "number" },
];
const ROWS: Row[] = [
  { region: "Southeast", sales: 20 },
  { region: "Northwest", sales: 40 },
];
const URL_ = "https://example.com/api/sales.json";
const URL_DATASET = { type: "url", url: URL_, columns: COLUMNS };
const NONE_DATASET = { type: "ref", sourceKey: "sales", paging: "none", columns: COLUMNS };

const chart = {
  id: "chart",
  type: "chart",
  title: "Sales chart",
  dataset: "api",
  props: { chartType: "bar", x: "region", series: [{ field: "sales" }] },
};
const table = { id: "t", type: "table", title: "Sales table", dataset: "api" };
const insight = {
  id: "ins",
  type: "insight",
  title: "Insight",
  props: {
    summary: "Southeast sold 99.",
    claims: [{ dataset: "api", where: { region: "Southeast" }, field: "sales", value: 99 }],
  },
};
const repeat = (values?: string[]) => ({
  id: "rep",
  type: "repeat",
  title: "By region",
  dataset: "api",
  props: {
    by: "region",
    ...(values ? { values } : {}),
    template: { id: "one", type: "table" },
  },
});

const grid = (children: object[]) => ({ id: "root", type: "grid", children });
const doc = (dataset: object, children: object[], extra: object = {}) => ({
  version: "1",
  meta: { title: "Whole", locale: "en-US" },
  datasets: { api: dataset },
  root: grid(children),
  ...extra,
});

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
  const render = async (next: DistillRendererProps) => {
    await act(async () => {
      root.render(
        <DistillRenderer
          onReady={({ errors }) => ready.push(errors)}
          onError={(event) => events.push(event)}
          {...next}
        />,
      );
      await tick(32);
    });
    await sleep(150);
  };
  await render(props);
  const press = async (label: string) => {
    const [button] = element.find((el) => el.tagName === "BUTTON" && el.textContent === label);
    const key = Object.keys(button!).find((k) => k.startsWith("__reactProps"))!;
    await act(async () => {
      (button as unknown as Record<string, { onClick(): void }>)[key]!.onClick();
      await tick(32);
    });
    await sleep(150);
  };
  return {
    element,
    ready,
    events,
    press,
    render,
    text: () => element.textContent,
    drawings: () => element.find((el) => el.tagName === "svg").length,
    diagnostics: () => events.flatMap((e) => (e.kind === "diagnostics" ? e.diagnostics : [])),
  };
}

/** The props that answer each kind of dataset with `rows`, counting the calls. */
function answers(rows: Row[] = ROWS) {
  const calls = { url: 0, none: 0, other: 0 };
  return {
    calls,
    url: {
      allowedUrls: ["https://example.com/api/"],
      urlHandler: async () => {
        calls.url++;
        return { rows };
      },
    },
    none: {
      rowsResolvers: {
        sales: async () => {
          calls.none++;
          return { rows };
        },
      },
      resolvers: {
        sales: async () => {
          calls.other++;
          return { rows: [], total: 0 };
        },
      },
    },
  };
}

/** The same blocks over the url dataset and over the "none" one. */
async function both(
  children: object[],
  props: Partial<DistillRendererProps> = {},
  extra: object = {},
) {
  const given = answers();
  const url = await mount({ document: doc(URL_DATASET, children, extra), ...given.url, ...props });
  await sleep(150);
  const none = await mount({
    document: doc(NONE_DATASET, children, extra),
    ...given.none,
    ...props,
  });
  await sleep(150);
  return { url, none, calls: given.calls };
}

const MODES = [
  ["dashboard", { mode: "dashboard" }],
  ["report", { mode: "report" }],
  ["slides", { mode: "slides" }],
  ["print", { mode: "report", target: "print" }],
] as const;

describe('paging: "none" shows what url shows', () => {
  for (const [name, props] of MODES) {
    test(`${name}: chart, table and claims, with one call`, async () => {
      const { url, none, calls } = await both([chart, table, insight], {
        ...props,
        showClaimWarnings: true,
      });
      expect(none.text()).toBe(url.text());
      expect(none.drawings()).toBe(url.drawings());
      expect(none.drawings()).toBeGreaterThan(0);
      expect(none.text()).toContain("Northwest");
      // Slides and print draw no claim badge, for either dataset.
      if (name === "dashboard" || name === "report") expect(none.text()).toContain("data has 20");
      expect(none.diagnostics().map((d) => d.code)).toEqual(url.diagnostics().map((d) => d.code));
      expect(none.ready).toEqual(url.ready);
      expect(calls).toEqual({ url: 1, none: 1, other: 0 });
    });

    test(`${name}: a repeat without values leaves the pending state`, async () => {
      const { url, none, calls } = await both([repeat()], props);
      expect(none.text()).toBe(url.text());
      expect(none.text()).toContain("Northwest");
      expect(none.text()).not.toContain(en.loading);
      expect(calls).toEqual({ url: 1, none: 1, other: 0 });
    });

    test(`${name}: a repeat with values shows only its own rows`, async () => {
      const { url, none, calls } = await both([repeat(["Northwest"])], props);
      expect(none.text()).toBe(url.text());
      expect(none.text()).toContain("Northwest");
      expect(none.text()).not.toContain("Southeast");
      expect(calls).toEqual({ url: 1, none: 1, other: 0 });
    });
  }

  test("a filter is applied to the loaded rows", async () => {
    const filter = {
      id: "region",
      type: "select",
      label: "Region",
      options: ["Southeast", "Northwest"],
      defaultValue: "Northwest",
      bindings: [{ dataset: "api", field: "region" }],
    };
    const { url, none } = await both([table], {}, { filters: [filter] });
    expect(none.text()).toBe(url.text());
    expect(none.text()).not.toContain("Southeast20");
  });

  test("the loaded rows are sorted the same way", async () => {
    const sorted = { ...table, props: { defaultSort: [{ field: "sales", dir: "desc" }] } };
    const { url, none } = await both([sorted]);
    expect(none.text()).toBe(url.text());
    expect(none.text()).toContain("Northwest40Southeast20");
  });

  test("a filter without options is filter_binding_invalid, as for url", async () => {
    const filter = {
      id: "region",
      type: "select",
      label: "Region",
      bindings: [{ dataset: "api", field: "region" }],
    };
    const { url, none } = await both([table], {}, { filters: [filter] });
    expect(none.diagnostics().map((d) => d.code)).toContain("filter_binding_invalid");
    expect(none.diagnostics().map((d) => d.code)).toEqual(url.diagnostics().map((d) => d.code));
  });

  test("rows over limits are cut the same way", async () => {
    const { url, none } = await both([table, chart], { limits: { maxRowsPerDataset: 1 } });
    expect(none.text()).toBe(url.text());
    expect(none.text()).not.toContain("Northwest");
    expect(none.diagnostics().map((d) => d.code)).toContain("dataset_rows_truncated");
  });
});

describe('paging: "none": printing, CSV and failure', () => {
  test('a print tree is not ready before the rows, and asks with purpose "print"', async () => {
    let resolve!: (value: { rows: Row[] }) => void;
    const purposes: string[] = [];
    const view = await mount({
      // A table: a chart never settles on the fake DOM (no layout). The e2e spec covers charts.
      document: doc(NONE_DATASET, [table]),
      mode: "report",
      target: "print",
      rowsResolvers: {
        sales: (query) => {
          purposes.push(query.purpose);
          return new Promise((done) => {
            resolve = done;
          });
        },
      },
    });
    expect(view.ready).toEqual([]);
    await act(async () => {
      resolve({ rows: ROWS });
      await tick(32);
    });
    await sleep(150);
    expect(view.ready).toEqual([0]);
    expect(view.text()).toContain("Northwest");
    expect(purposes).toEqual(["print"]);
  });

  test("the CSV export uses the loaded rows", async () => {
    const given = answers();
    const view = await mount({
      document: doc(NONE_DATASET, [table]),
      csvExport: true,
      ...given.none,
    });
    await view.press(en.csvExport);
    expect(saved).toHaveLength(1);
    expect(given.calls).toEqual({ url: 0, none: 1, other: 0 });
  });

  test("a failed call shows the error with a retry, and reports the sourceKey", async () => {
    let fail = true;
    const view = await mount({
      document: doc(NONE_DATASET, [chart]),
      rowsResolvers: {
        sales: async () => {
          if (fail) throw new Error("boom");
          return { rows: ROWS };
        },
      },
    });
    expect(view.events.filter((e) => e.kind === "resolver")).toEqual([
      expect.objectContaining({ sourceKey: "sales" }),
    ]);
    expect(view.text()).toContain(en.error);
    fail = false;
    await view.press(en.retry);
    expect(view.text()).not.toContain(en.error);
    expect(view.drawings()).toBeGreaterThan(0);
  });

  for (const [name, props] of MODES) {
    test(`${name}: no function is resolver_missing, with no fallback`, async () => {
      let calls = 0;
      const view = await mount({
        document: doc(NONE_DATASET, [chart, table, repeat(), insight]),
        ...props,
        resolvers: {
          sales: async () => {
            calls++;
            return { rows: [], total: 0 };
          },
        },
        urlHandler: async () => {
          calls++;
          return { rows: [] };
        },
        readyTimeout: 200,
      });
      await sleep(300);
      expect(view.diagnostics().map((d) => d.code)).toContain("resolver_missing");
      expect(view.ready).toHaveLength(1);
      expect(calls).toBe(0);
    });
  }

  for (const [name, props] of MODES.slice(0, 3)) {
    test(`${name}: a function given after the first render draws the block`, async () => {
      const view = await mount({ document: doc(NONE_DATASET, [table]), ...props });
      expect(view.text()).not.toContain("Northwest");
      await view.render({ document: doc(NONE_DATASET, [table]), ...props, ...answers().none });
      expect(view.text()).toContain("Northwest");
    });
  }

  for (const paging of ["page", "cursor"]) {
    test(`a chart on a "${paging}" ref is still not drawn, and asks for nothing`, async () => {
      const given = answers();
      const dataset = { ...NONE_DATASET, paging };
      const view = await mount({ document: doc(dataset, [chart]), ...given.none });
      expect(
        view.element.find((el) => (el.getAttribute("class") ?? "").includes("recharts")),
      ).toEqual([]);
      expect(given.calls).toEqual({ url: 0, none: 0, other: 0 });
    });
  }

  test('detectMissingResolver: a "none" dataset is judged by the rowsResolvers keys', () => {
    const parsed = safeParseDocument(doc(NONE_DATASET, [table]));
    if (!parsed.success) throw new Error("fixture");
    const block = { id: "t", type: "table", dataset: "api" } as Block;
    const none = new Set<string>();
    const sales = new Set(["sales"]);
    expect(detectMissingResolver(parsed.document, block, sales, sales, none)?.sourceKey).toBe(
      "sales",
    );
    expect(detectMissingResolver(parsed.document, block, none, none, sales)).toBeUndefined();
  });

  test("opening the slide overview calls no rowsResolvers function", async () => {
    const given = answers();
    const local = { type: "inline", columns: COLUMNS, rows: [{ region: "Local", sales: 1 }] };
    const view = await mount({
      document: doc(NONE_DATASET, [], {
        datasets: { api: NONE_DATASET, local },
        root: grid([
          {
            id: "s1",
            type: "section",
            title: "First",
            children: [{ id: "first", type: "table", title: "Local", dataset: "local" }],
          } as object,
          { id: "s2", type: "section", title: "Second", children: [chart] },
        ]),
      }),
      mode: "slides",
      ...given.none,
    });
    expect(given.calls.none).toBe(0);
    await view.press(en.slideOverview);
    const [overview] = view.element.find(
      (el) => el.getAttribute("data-distill-slide-overview") !== null,
    );
    expect(overview).toBeDefined();
    expect(given.calls.none).toBe(0);
  });
});
