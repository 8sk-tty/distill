// m6.md 3.3 through the Renderer: the claim badge of an insight and the check of `url` datasets. The
// Renderer is mounted on the small DOM of fake-dom.ts. Keyboard, pointer, restore and the print routes
// need a real browser: e2e/tests/claims.spec.ts.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { act, StrictMode } from "react";
import type { Root } from "react-dom/client";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import type { DistillErrorEvent, DistillRendererProps, UrlResult } from "../src/types.ts";
import { tick } from "./data-helpers.ts";
import { FakeElement, installFakeDom, type FakeDom } from "./fake-dom.ts";

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;
const roots: Root[] = [];

const LAYOUT: PropertyDescriptorMap = {
  children: {
    configurable: true,
    get(this: FakeElement) {
      return this.childNodes.filter((c) => c instanceof FakeElement);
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

async function mount(props: DistillRendererProps, { strict = false } = {}) {
  const events: DistillErrorEvent[] = [];
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  const render = async (next: DistillRendererProps) => {
    const view = <DistillRenderer onError={(event) => events.push(event)} {...next} />;
    await act(async () => {
      root.render(strict ? <StrictMode>{view}</StrictMode> : view);
      await tick(32);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      await tick(32);
    });
  };
  await render(props);
  const claims = () =>
    events
      .flatMap((e) => (e.kind === "diagnostics" ? e.diagnostics : []))
      .filter((d) => d.code.startsWith("claim_"));
  const badges = () => element.find((el) => el.hasAttribute("data-distill-claim-badge"));
  const details = () =>
    element.find((el) => el.getAttribute("role") === "tooltip").map((el) => el.textContent);
  return { element, render, claims, badges, details };
}

const COLUMNS = [
  { key: "region", label: "Region", type: "string" },
  {
    key: "rate",
    label: "Growth",
    type: "number",
    format: { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 },
  },
];
const ROWS = [
  { region: "East", rate: 0.091 },
  { region: "West", rate: 0.2 },
];
const URL_ = "https://example.com/api/sales.json";
const ALLOWED = ["https://example.com/api/"];

const claim = (over: object = {}) => ({
  text: "East growth",
  dataset: "d",
  where: { region: "East" },
  field: "rate",
  value: 0.124,
  ...over,
});
const insight = (claims: object[], props: object = {}) => ({
  id: "ins",
  type: "insight",
  title: "Insight",
  props: { summary: "East grew 12.4%.", claims, ...props },
});
const chart = {
  id: "chart",
  type: "chart",
  title: "Growth",
  dataset: "d",
  props: { chartType: "bar", x: "region", series: [{ field: "rate" }] },
};
const inline = { type: "inline", columns: COLUMNS, rows: ROWS };
const url = { type: "url", url: URL_, columns: COLUMNS };
const doc = (dataset: object, children: object[]) => ({
  version: "1",
  meta: { title: "Claims", locale: "en-US" },
  datasets: { d: dataset },
  root: { id: "root", type: "grid", children },
});

const handler = () => {
  const calls: unknown[] = [];
  return {
    calls,
    urlHandler: (request: unknown): Promise<UrlResult> => {
      calls.push(request);
      return Promise.resolve({ rows: ROWS });
    },
  };
};

describe("the claim badge", () => {
  test("a mismatch shows the badge with the claim text and both values in the column's format", async () => {
    const view = await mount({
      document: doc(inline, [insight([claim()])]),
      showClaimWarnings: true,
    });
    expect(view.badges()).toHaveLength(1);
    expect(view.badges()[0]!.textContent).toContain("Check the figures");
    expect(view.details()).toEqual(["East growth: text says 12.4%, data has 9.1%"]);
  });

  test("without showClaimWarnings there is no badge, and the diagnostic is still sent once", async () => {
    const view = await mount({ document: doc(inline, [insight([claim()])]) });
    expect(view.badges()).toHaveLength(0);
    expect(view.claims().map((d) => d.code)).toEqual(["claim_mismatch"]);
  });

  test("an inline claim the parser reported is not reported again", async () => {
    const view = await mount(
      { document: doc(inline, [insight([claim()])]), showClaimWarnings: true },
      { strict: true },
    );
    expect(view.claims().map((d) => d.code)).toEqual(["claim_mismatch"]);
  });

  test("a claim without text is named by the field and the row's conditions", async () => {
    const view = await mount({
      document: doc(inline, [insight([claim({ text: undefined })])]),
      showClaimWarnings: true,
    });
    expect(view.details()).toEqual(["Growth (Region = East): text says 12.4%, data has 9.1%"]);
  });

  test("strings from the document are drawn as text, placeholders included", async () => {
    const view = await mount({
      document: doc(inline, [insight([claim({ text: "<b>{actual}</b>" })])]),
      showClaimWarnings: true,
    });
    expect(view.details()).toEqual(["<b>{actual}</b>: text says 12.4%, data has 9.1%"]);
    expect(view.element.find((el) => el.tagName === "B")).toHaveLength(0);
  });

  test("lists every mismatched claim and no other one", async () => {
    const claims = [
      claim(),
      claim({ text: "West growth", where: { region: "West" }, value: 0.2 }),
      claim({ text: "North growth", where: { region: "North" } }),
      claim({ text: "West again", where: { region: "West" }, value: 0.3 }),
    ];
    const view = await mount({ document: doc(inline, [insight(claims)]), showClaimWarnings: true });
    expect(view.badges()).toHaveLength(1);
    expect(view.details()).toEqual([
      "East growth: text says 12.4%, data has 9.1%West again: text says 30.0%, data has 20.0%",
    ]);
  });

  test("no badge when the numbers match or no row is found", async () => {
    for (const c of [claim({ value: 0.091 }), claim({ where: { region: "North" } })]) {
      const view = await mount({ document: doc(inline, [insight([c])]), showClaimWarnings: true });
      expect(view.badges()).toHaveLength(0);
    }
  });

  test("values that the column's format writes alike are shown as raw numbers", async () => {
    const view = await mount({
      document: doc(inline, [insight([claim({ value: 0.09104 })])]),
      showClaimWarnings: true,
    });
    expect(view.details()).toEqual(["East growth: text says 0.09104, data has 0.091"]);
  });

  test("a render that changes nothing about the claims reads no row again", async () => {
    const props: DistillRendererProps = {
      document: doc(inline, [insight([claim()])]),
      showClaimWarnings: true,
    };
    const view = await mount(props);
    const hasOwn = Object.hasOwn;
    let reads = 0;
    Object.hasOwn = (object: object, key: PropertyKey) => {
      if (hasOwn(object, "region") && hasOwn(object, "rate")) reads += 1;
      return hasOwn(object, key);
    };
    try {
      await view.render({ ...props });
      await view.render({ ...props });
    } finally {
      Object.hasOwn = hasOwn;
    }
    expect(reads).toBe(0);
    expect(view.badges()).toHaveLength(1);
  });

  test("an edited insight is not compared", async () => {
    const view = await mount({
      document: doc(inline, [insight([claim()], { reviewStatus: "edited" })]),
      showClaimWarnings: true,
    });
    expect(view.badges()).toHaveLength(0);
    expect(view.claims()).toEqual([]);
  });
});

describe("claims on a url dataset", () => {
  test("are not compared, and nothing is fetched, when no block reads the dataset", async () => {
    const h = handler();
    const view = await mount({
      document: doc(url, [insight([claim()])]),
      allowedUrls: ALLOWED,
      urlHandler: h.urlHandler,
      showClaimWarnings: true,
    });
    expect(h.calls).toHaveLength(0);
    expect(view.badges()).toHaveLength(0);
    expect(view.claims()).toEqual([]);
  });

  test("are compared once another block has fetched the rows", async () => {
    const h = handler();
    const view = await mount(
      {
        document: doc(url, [chart, insight([claim()])]),
        allowedUrls: ALLOWED,
        urlHandler: h.urlHandler,
        showClaimWarnings: true,
      },
      { strict: true },
    );
    expect(h.calls).toHaveLength(1);
    expect(view.details()).toEqual(["East growth: text says 12.4%, data has 9.1%"]);
    expect(view.claims()).toMatchObject([
      {
        code: "claim_mismatch",
        severity: "warning",
        blockId: "ins",
        path: ["root", "children", 1, "props", "claims", 0],
      },
    ]);
  });

  test("are reported once per document when the insight is drawn again, with or without the badge", async () => {
    const props: DistillRendererProps = {
      document: doc(url, [chart, insight([claim()])]),
      allowedUrls: ALLOWED,
      urlHandler: handler().urlHandler,
    };
    const view = await mount(props);
    await view.render({ ...props, mode: "report" });
    await view.render({ ...props, mode: "dashboard", showClaimWarnings: true });
    expect(view.badges()).toHaveLength(1);
    expect(view.claims().map((d) => d.code)).toEqual(["claim_mismatch"]);
  });

  test("an edited insight reports nothing", async () => {
    const view = await mount({
      document: doc(url, [chart, insight([claim()], { reviewStatus: "edited" })]),
      allowedUrls: ALLOWED,
      urlHandler: handler().urlHandler,
      showClaimWarnings: true,
    });
    expect(view.badges()).toHaveLength(0);
    expect(view.claims()).toEqual([]);
  });
});

describe("many insights of one document", () => {
  // Counted through getters, so that the test does not depend on the load of the machine.
  const reads = async (insights: number) => {
    let count = 0;
    const rows = Array.from({ length: 50 }, (_, i) =>
      Object.defineProperty({ rate: 0.091 } as Record<string, unknown>, "region", {
        enumerable: true,
        get: () => (count++, `r${i}`),
      }),
    );
    const view = await mount({
      document: doc(url, [
        chart,
        ...Array.from({ length: insights }, (_, i) => ({
          ...insight([claim({ where: { region: "r7" } })]),
          id: `ins${i}`,
        })),
      ]),
      allowedUrls: ALLOWED,
      urlHandler: () => Promise.resolve({ rows }) as Promise<UrlResult>,
      showClaimWarnings: true,
    });
    expect(view.badges()).toHaveLength(insights);
    return count;
  };

  test("read the rows once, however many insights compare with them", async () => {
    expect(await reads(12)).toBe(await reads(1));
  });
});
