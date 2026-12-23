// m6.md 3.2, the renderer contracts of `repeat`: what each replica of an inline repeat reads and
// writes, and that no two replicas share a key. The Renderer is mounted on the small DOM of
// fake-dom.ts. A custom or table template shows the rows: a chart has no layout there.
import { afterAll, afterEach, beforeAll, describe, expect, mock, spyOn, test } from "bun:test";
import { act, useEffect } from "react";
import type { Root } from "react-dom/client";
import { z } from "zod";
import { Repeat } from "../src/blocks/repeat/index.tsx";
import { useFetchedRows } from "../src/data/index.tsx";
import { interpolate, messages } from "../src/i18n/index.ts";
import { defineBlock } from "../src/index.ts";
import { useRenderContext } from "../src/renderer/context.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import type {
  BlockClickEvent,
  DatasetState,
  DistillErrorEvent,
  DistillRendererProps,
  DistillState,
} from "../src/types.ts";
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
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    await tick(32);
  });
  const diagnostics = () => events.flatMap((e) => (e.kind === "diagnostics" ? e.diagnostics : []));
  const blockIds = () =>
    element
      .find((el) => el.hasAttribute("data-distill-block"))
      .map((el) => el.getAttribute("data-distill-block"));
  return { element, ready, events, diagnostics, blockIds, text: () => element.textContent };
}

const COLUMNS = [
  { key: "region", label: "Region", type: "string" },
  { key: "month", label: "Month", type: "string" },
  { key: "sales", label: "Sales", type: "number" },
  { key: "cost", label: "Cost", type: "number" },
];
const ROWS = ["East", "West", "North"].flatMap((region, r) =>
  ["m1", "m2", "m3"].map((month, m) => ({
    region,
    month,
    sales: (r + 1) * 100 + m,
    cost: (r + 1) * 10 + m,
  })),
);
const inline = { type: "inline", columns: COLUMNS, rows: ROWS };

const doc = (children: object[], extra: object = {}) => ({
  version: "1",
  meta: { title: "Repeat", locale: "en-US" },
  datasets: { d: inline },
  root: { id: "root", type: "grid", children },
  ...extra,
});

const probeTemplate = { id: "cell", type: "custom", name: "x:probe", props: {} };
const repeatOf = (template: object, props: object = {}, id = "rep") => ({
  id,
  type: "repeat",
  dataset: "d",
  props: { by: "region", template, ...props },
});

/** The last data each block id got. */
const seen = new Map<string, DatasetState>();
const Probe = defineBlock({
  name: "x:probe",
  props: z.object({}),
  component: ({ data, block }) => {
    if (data) seen.set(block.id, data);
    return null;
  },
});
const probeBlock = { id: "cell", type: "custom", name: "x:probe", props: {} };
const Probe2 = defineBlock({ name: "x:other", props: z.object({}), component: () => null });
const rowsOf = (id: string) => {
  const data = seen.get(id);
  return data && data.kind !== "ref" ? data.rows : undefined;
};
const salesOf = (id: string) => rowsOf(id)?.map((r) => r.sales);

describe("the replicas of an inline repeat", () => {
  test("each gets the rows of its value, under its own block id, and all are ready", async () => {
    seen.clear();
    const view = await mount({ document: doc([repeatOf(probeTemplate)]), blocks: [Probe] });
    expect(view.blockIds()).toEqual(["root", "rep", "rep#1", "rep#2", "rep#3"]);
    expect(salesOf("rep#1")).toEqual([100, 101, 102]);
    expect(salesOf("rep#2")).toEqual([200, 201, 202]);
    expect(salesOf("rep#3")).toEqual([300, 301, 302]);
    expect(view.ready).toEqual([0]);
    expect(view.diagnostics()).toEqual([]);
  });

  test("an authored block id that looks like a replica's stays apart from it", async () => {
    seen.clear();
    const authored = { id: "rep#1", type: "custom", name: "x:probe", dataset: "d", props: {} };
    const view = await mount({
      document: doc([repeatOf(probeTemplate), authored]),
      blocks: [Probe],
    });
    const ids = view.blockIds();
    expect(new Set(ids).size).toBe(ids.length);
    expect(rowsOf("rep#1")).toHaveLength(9);
  });

  test("the template's transform runs per replica: limit counts each, pick may leave out `by`", async () => {
    seen.clear();
    const template = {
      ...probeTemplate,
      transform: { sort: [{ field: "sales", dir: "desc" }], limit: 2, pick: ["month", "sales"] },
    };
    await mount({ document: doc([repeatOf(template)]), blocks: [Probe] });
    expect(salesOf("rep#1")).toEqual([102, 101]);
    expect(salesOf("rep#3")).toEqual([302, 301]);
    const data = seen.get("rep#1")!;
    expect(data.kind !== "ref" && data.columns.map((c) => c.key)).toEqual(["month", "sales"]);
  });

  test("document filters apply to each replica as to a normal block", async () => {
    seen.clear();
    const filters = [
      {
        id: "month",
        type: "select",
        label: "Month",
        bindings: [{ dataset: "d", field: "month" }],
        defaultValue: "m2",
      },
    ];
    await mount({ document: doc([repeatOf(probeTemplate)], { filters }), blocks: [Probe] });
    expect(salesOf("rep#1")).toEqual([101]);
    expect(salesOf("rep#2")).toEqual([201]);
  });

  test("`values` picks and orders them, `max` cuts them", async () => {
    seen.clear();
    const view = await mount({
      document: doc([repeatOf(probeTemplate, { values: ["North", "East", "West"], max: 2 })]),
      blocks: [Probe],
    });
    expect(view.blockIds()).toEqual(["root", "rep", "rep#1", "rep#2"]);
    expect(salesOf("rep#1")).toEqual([300, 301, 302]);
    expect(salesOf("rep#2")).toEqual([100, 101, 102]);
  });

  for (const mode of ["report", "slides"] as const) {
    test(`are drawn in ${mode} mode`, async () => {
      seen.clear();
      const view = await mount({ document: doc([repeatOf(probeTemplate)]), blocks: [Probe], mode });
      expect(view.blockIds()).toEqual(expect.arrayContaining(["rep#1", "rep#2", "rep#3"]));
      expect(salesOf("rep#2")).toEqual([200, 201, 202]);
    });
  }

  test("React sees no duplicate key, table or chart", async () => {
    const errors = spyOn(console, "error");
    try {
      const chart = {
        id: "c",
        type: "chart",
        props: { chartType: "line", x: "month", series: [{ field: "sales" }, { field: "cost" }] },
      };
      const table = { id: "t", type: "table", props: {} };
      const view = await mount({
        document: doc([repeatOf(chart), repeatOf(table, {}, "tables")]),
      });
      expect(view.blockIds()).toEqual(
        expect.arrayContaining(["rep#1", "rep#3", "tables#1", "tables#3"]),
      );
      expect(errors.mock.calls.filter((c) => String(c[0]).includes("same key"))).toEqual([]);
    } finally {
      errors.mockRestore();
    }
  });
});

describe("the state of one replica", () => {
  const table = { id: "t", type: "table", props: {} };
  const chart = {
    id: "c",
    type: "chart",
    props: { chartType: "bar", x: "month", series: [{ field: "sales" }, { field: "cost" }] },
  };
  const element = (view: { element: FakeElement }, id: string) =>
    view.element.find((el) => el.getAttribute("data-distill-block") === id)[0]!;
  const reactProps = (el: FakeElement) =>
    (el as unknown as Record<string, any>)[
      Object.keys(el).find((k) => k.startsWith("__reactProps"))!
    ];
  const toggles = (view: { element: FakeElement }, id: string) =>
    element(view, id).find((el) => el.hasAttribute("aria-pressed"));
  const pressed = (view: { element: FakeElement }, id: string) =>
    toggles(view, id).map((el) => el.getAttribute("aria-pressed"));
  const click = async (el: FakeElement) => {
    await act(async () => {
      reactProps(el).onClick({ preventDefault() {}, stopPropagation() {} });
      await tick(32);
    });
  };

  test("hiding a series in one replica leaves the others alone", async () => {
    const states: DistillState[] = [];
    const view = await mount({
      document: doc([repeatOf(chart)]),
      onStateChange: (s) => states.push(s),
    });
    await click(toggles(view, "rep#2")[0]!);
    expect(states.at(-1)?.repeat).toEqual({ rep: { "2": { hiddenSeries: ["sales"] } } });
    expect(states.at(-1)?.hiddenSeries).toBeUndefined();
    expect(pressed(view, "rep#2")).not.toEqual(pressed(view, "rep#1"));
    expect(pressed(view, "rep#1")).toEqual(pressed(view, "rep#3"));
  });

  test("a controlled `state.repeat` sorts one replica only", async () => {
    const view = await mount({
      document: doc([repeatOf(table)]),
      state: {
        switch: {},
        sort: {},
        repeat: { rep: { "2": { sort: [{ field: "sales", dir: "desc" }] } } },
      },
    });
    const text = (id: string) => element(view, id).textContent;
    expect(text("rep#2").indexOf("202")).toBeLessThan(text("rep#2").indexOf("200"));
    expect(text("rep#1").indexOf("100")).toBeLessThan(text("rep#1").indexOf("102"));
  });

  test("unknown ids and numbers are dropped silently; unknown series are reported", async () => {
    const states: DistillState[] = [];
    const view = await mount({
      document: doc([repeatOf(chart)]),
      defaultState: {
        switch: {},
        sort: {},
        repeat: {
          gone: { "1": { hiddenSeries: ["sales"] } },
          rep: { "4": { hiddenSeries: ["sales"] }, "1": { hiddenSeries: ["nope", "cost"] } },
        },
      },
      onStateChange: (s) => states.push(s),
    });
    expect(view.diagnostics().map((d) => [d.code, d.path])).toEqual([
      ["series_state_invalid", ["state", "repeat", "rep", "1", "hiddenSeries"]],
    ]);
    await click(toggles(view, "rep#2")[0]!);
    // As with `hiddenSeries`, a change builds on the state as given: the entries that do not fit
    // stay in it and are dropped again where it is read.
    expect(states.at(-1)?.repeat?.rep?.["2"]).toEqual({ hiddenSeries: ["sales"] });
  });
});

describe("a table in a replica", () => {
  const totals = {
    id: "t",
    type: "table",
    props: {
      totalRow: { label: "Everything", values: { sales: 1809 } },
      groupBy: { field: "month", subtotals: [{ group: "m9", values: { sales: 7777 } }] },
    },
  };

  for (const mode of ["dashboard", "slides"] as const)
    test(`shows no total or subtotal of the whole dataset (${mode})`, async () => {
      const alone = await mount({ document: doc([{ ...totals, dataset: "d" }]), mode });
      // On slides the lone table runs on to a second slide, which has the total.
      if (mode === "dashboard") expect(alone.text()).toContain("Everything");
      expect(alone.diagnostics().map((d) => d.code)).toContain("table_subtotal_unmatched");

      const view = await mount({ document: doc([repeatOf(totals)]), mode });
      expect(view.blockIds()).toContain("rep#3");
      expect(view.text()).not.toContain("Everything");
      expect(view.text()).not.toContain("1,809");
      expect(view.diagnostics().map((d) => d.code)).not.toContain("table_subtotal_unmatched");
    });

  test("a click names the repeat and the replica, not the id made for it", async () => {
    const clicks: BlockClickEvent[] = [];
    const view = await mount({
      document: doc([repeatOf({ id: "t", type: "table", props: {} })]),
      onBlockClick: (event) => clicks.push(event),
    });
    const second = view.element.find((el) => el.getAttribute("data-distill-block") === "rep#2")[0]!;
    const row = second
      .find((el) => el.getAttribute("tabindex") === "0" || el.getAttribute("tabIndex") === "0")
      .map(
        (el) =>
          (el as unknown as Record<string, any>)[
            Object.keys(el).find((k) => k.startsWith("__reactProps"))!
          ],
      )
      .find((props) => props.onKeyDown !== undefined);
    row.onKeyDown({ key: "Enter", target: row, currentTarget: row, preventDefault() {} });
    expect(clicks).toHaveLength(1);
    expect(clicks[0]).toMatchObject({
      kind: "table_row",
      blockId: "rep",
      row: { region: "West", month: "m1" },
      repeat: { index: 2, value: "West" },
    });
  });
});

describe("a repeat this renderer does not draw yet", () => {
  for (const [name, dataset] of [
    ["ref", { type: "ref", sourceKey: "s", columns: COLUMNS }],
    ["url", { type: "url", url: "https://example.com/api/a.json", columns: COLUMNS }],
  ] as const) {
    test(`of a ${name} dataset shows the fallback and asks for nothing`, async () => {
      let calls = 0;
      const call = async () => {
        calls += 1;
        return { rows: [], total: 0 };
      };
      const view = await mount({
        document: {
          ...doc([repeatOf({ id: "t", type: "table", props: {} }, { values: ["East"] })]),
          datasets: { d: dataset },
        },
        blocks: [Probe],
        resolvers: { s: call },
        urlHandler: call,
        allowedUrls: ["https://example.com/api/"],
      });
      expect(view.blockIds()).toEqual(["root"]);
      expect(view.text()).toContain("not supported");
      expect(view.diagnostics().map((d) => d.code)).toEqual(["unsupported_block"]);
      expect(calls).toBe(0);
    });
  }
});

// The hooks the stage-1 tasks fill (claims, and drawing only some replicas).
describe("the contracts for RP and CL", () => {
  test("a repeat view given a range draws, and waits for, only those replicas", async () => {
    seen.clear();
    const Ranged = defineBlock({
      name: "x:range",
      props: z.object({}),
      component: function Block() {
        const { document } = useRenderContext();
        const node = document.root.status === "ok" ? document.root.children[1] : undefined;
        if (node?.status !== "ok") return null;
        return (
          <Repeat
            node={node}
            width={{ kind: "flow", width: "full" }}
            range={[1, 2]}
            renderReplica={(replica) => <span key={replica.path}>{replica.block.id}</span>}
          />
        );
      },
    });
    const view = await mount({
      document: doc([
        { id: "host", type: "custom", name: "x:range", props: {} },
        repeatOf(probeTemplate),
      ]),
      blocks: [Probe, Ranged],
    });
    const host = view.element.find((el) => el.getAttribute("data-distill-block") === "host")[0]!;
    expect(host.textContent).toContain("rep#2");
    expect(host.textContent).not.toContain("rep#1");
    expect(host.textContent).not.toContain("rep#3");
  });

  test("showClaimWarnings reaches the blocks, false unless asked", async () => {
    const got: unknown[] = [];
    const Reader = defineBlock({
      name: "x:probe",
      props: z.object({}),
      component: function Block() {
        got.push(useRenderContext().showClaimWarnings);
        return null;
      },
    });
    await mount({ document: doc([probeBlock]), blocks: [Reader] });
    expect(new Set(got)).toEqual(new Set([false]));
    got.length = 0;
    await mount({ document: doc([probeBlock]), blocks: [Reader], showClaimWarnings: true });
    expect(new Set(got)).toEqual(new Set([true]));
  });

  test("report() forwards a claim diagnostic of the schema through onError", async () => {
    const claim = {
      code: "claim_mismatch" as const,
      severity: "warning" as const,
      category: "semantic" as const,
      path: ["root", "children", 0],
      message: "differs",
      blockId: "cell",
    };
    const Reporter = defineBlock({
      name: "x:probe",
      props: z.object({}),
      component: function Block() {
        const { report } = useRenderContext();
        useEffect(() => report(claim), [report]);
        return null;
      },
    });
    const view = await mount({ document: doc([probeBlock]), blocks: [Reporter] });
    expect(view.diagnostics()).toEqual([claim]);
  });

  test("the claim messages exist in every locale, with the same variables", () => {
    for (const locale of ["ja", "en"] as const) {
      expect(messages[locale].claimWarning).not.toBe("");
      const detail = interpolate(messages[locale].claimDetail, {
        claim: "C",
        value: 1,
        actual: 2,
      });
      for (const part of ["C", "1", "2"]) expect(detail).toContain(part);
    }
  });

  test("the fetched rows of a url dataset are readable unfiltered, and reading never fetches", async () => {
    const got: (readonly unknown[] | undefined)[] = [];
    const Reader = defineBlock({
      name: "x:probe",
      props: z.object({}),
      component: function Block() {
        got.push(useFetchedRows("u"));
        return null;
      },
    });
    const url = { type: "url", url: "https://example.com/a.json", columns: COLUMNS };
    const urlHandler = mock(async () => ({ rows: ROWS }));
    const props = {
      blocks: [Reader, Probe2],
      urlHandler,
      allowedUrls: ["https://example.com/"],
    };
    await mount({
      ...props,
      document: doc([probeBlock], { datasets: { u: url } }),
    });
    expect(urlHandler).toHaveBeenCalledTimes(0);
    expect(got.at(-1)).toBeUndefined();

    got.length = 0;
    const filters = [
      {
        id: "month",
        type: "select",
        label: "Month",
        bindings: [{ dataset: "u", field: "month" }],
        defaultValue: "m2",
      },
    ];
    const other = { id: "other", type: "custom", name: "x:other", dataset: "u", props: {} };
    await mount({
      ...props,
      document: doc([probeBlock, other], { datasets: { u: url }, filters }),
    });
    expect(urlHandler).toHaveBeenCalledTimes(1);
    expect(got.at(-1)).toHaveLength(ROWS.length);
  });
});
