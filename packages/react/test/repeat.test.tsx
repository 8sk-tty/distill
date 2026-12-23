// m6.md 3.2, the renderer contracts of `repeat`: what each replica of an inline repeat reads and
// writes, and that no two replicas share a key. The Renderer is mounted on the small DOM of
// fake-dom.ts. A custom or table template shows the rows: a chart has no layout there. A custom
// template is told apart by its title (the replica's value): its `block.id` is the repeat's.
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import { act, useContext, useEffect, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { z } from "zod";
import { Repeat, replicaColumns } from "../src/blocks/repeat/index.tsx";
import { useFetchedRows } from "../src/data/index.tsx";
import { interpolate, messages } from "../src/i18n/index.ts";
import { PrintColumnWidth } from "../src/internal/print-width.ts";
import { defineBlock } from "../src/index.ts";
import { useRenderContext } from "../src/renderer/context.ts";
import { SlideScopeContext } from "../src/renderer/slide-scope.ts";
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
  contains: {
    configurable: true,
    value(this: FakeElement, node: unknown) {
      return node === this || this.find((el) => el === node).length > 0;
    },
  },
  getRootNode: {
    configurable: true,
    value(this: FakeElement) {
      return this.ownerDocument;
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
    if (data) seen.set(block.title ?? block.id, data);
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
    expect(salesOf("East")).toEqual([100, 101, 102]);
    expect(salesOf("West")).toEqual([200, 201, 202]);
    expect(salesOf("North")).toEqual([300, 301, 302]);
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
    expect(salesOf("East")).toEqual([102, 101]);
    expect(salesOf("North")).toEqual([302, 301]);
    const data = seen.get("East")!;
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
    expect(salesOf("East")).toEqual([101]);
    expect(salesOf("West")).toEqual([201]);
  });

  test("`values` picks and orders them, `max` cuts them", async () => {
    seen.clear();
    const view = await mount({
      document: doc([repeatOf(probeTemplate, { values: ["North", "East", "West"], max: 2 })]),
      blocks: [Probe],
    });
    expect(view.blockIds()).toEqual(["root", "rep", "rep#1", "rep#2"]);
    expect(salesOf("North")).toEqual([300, 301, 302]);
    expect(salesOf("East")).toEqual([100, 101, 102]);
  });

  for (const mode of ["report", "slides"] as const) {
    test(`are drawn in ${mode} mode`, async () => {
      seen.clear();
      const view = await mount({ document: doc([repeatOf(probeTemplate)]), blocks: [Probe], mode });
      expect(view.blockIds()).toEqual(expect.arrayContaining(["rep#1", "rep#2", "rep#3"]));
      expect(salesOf("West")).toEqual([200, 201, 202]);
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

// ---------------------------------------------------------------------------
// The view itself (m6.md 3.2): layout, titles, omitted values, url / ref, visibility, ids.

const titlesOf = (view: { element: FakeElement }) =>
  view.element
    .find((el) => (el.getAttribute("data-distill-block") ?? "").startsWith("rep#"))
    .map((el) => el.find((c) => c.tagName === "H3" || c.tagName === "H4")[0]?.textContent);
const group = (view: { element: FakeElement }) =>
  view.element.find((el) => el.getAttribute("role") === "group")[0];

describe("columns", () => {
  test("wide takes `columns`, medium at most 2, narrow 1, report print at most 3", () => {
    const columns = (n: number, tier: "wide" | "medium" | "narrow", target: "screen" | "print") =>
      replicaColumns(n, tier, target);
    expect(columns(4, "wide", "screen")).toBe(4);
    expect(columns(4, "medium", "screen")).toBe(2);
    expect(columns(1, "medium", "screen")).toBe(1);
    expect(columns(4, "narrow", "screen")).toBe(1);
    expect(columns(4, "wide", "print")).toBe(3);
    expect(columns(2, "wide", "print")).toBe(2);
  });
});

describe("columns on slides", () => {
  // the slide planner divides the replica rows by `columns ?? 3`: any other number clips replicas
  for (const target of ["screen", "print"] as const)
    for (const [columns, used] of [
      [5, 5],
      [undefined, 3],
    ] as const)
      test(`${target}: \`columns\` ${columns ?? "not written"} gives ${used}, with no cap`, async () => {
        const block = repeatOf(tableTemplate);
        const view = await mount({
          document: doc([{ ...block, props: { ...block.props, columns } }]),
          mode: "slides",
          target,
        });
        const grids = (view.element as unknown as FakeElement)
          .find((el) => el.style.gridTemplateColumns !== undefined)
          .map((el) => el.style.gridTemplateColumns);
        expect(grids).toContain(`repeat(${used}, minmax(0, 1fr))`);
      });
});

describe("the view of a repeat", () => {
  test("is a group named by the repeat's title, with the title as its heading", async () => {
    const view = await mount({
      document: doc([{ ...repeatOf(tableTemplate), title: "By region" }]),
    });
    expect(group(view)?.getAttribute("aria-label")).toBe("By region");
    expect(view.text().indexOf("By region")).toBeLessThan(view.text().indexOf("East"));
  });

  test("each replica is titled by its value, in the format of the column", async () => {
    const dated = {
      type: "inline",
      columns: [
        { key: "day", label: "Day", type: "date" },
        { key: "sales", label: "Sales", type: "number" },
      ],
      rows: [{ day: "2026-01-05", sales: 1 }],
    };
    const view = await mount({
      document: doc(
        [
          {
            ...repeatOf({ ...tableTemplate, title: "unused" }),
            props: { by: "day", template: tableTemplate },
          },
        ],
        {
          datasets: { d: dated },
        },
      ),
    });
    expect(titlesOf(view)).toEqual(["Jan 5, 2026"]);
    expect(view.text()).not.toContain("unused");
  });

  test("values past `max` are one note and one diagnostic", async () => {
    const view = await mount({
      document: doc([repeatOf(probeTemplate, { max: 2 })]),
      blocks: [Probe],
    });
    expect(view.text()).toContain("1 more rows");
    expect(view.diagnostics().map((d) => [d.code, d.blockId, d.severity])).toEqual([
      ["repeat_truncated", "rep", "warning"],
    ]);
  });

  test("nothing is said when every value is drawn", async () => {
    const view = await mount({ document: doc([repeatOf(probeTemplate)]), blocks: [Probe] });
    expect(view.text()).not.toContain("more rows");
  });
});

const URL_DATA = { type: "url", url: "https://example.com/api/a.json", columns: COLUMNS };
const REF_DATA = { type: "ref", sourceKey: "s", columns: COLUMNS };
const tableTemplate = { id: "t", type: "table", props: {} };
const withData = (dataset: object, repeat: object) => ({
  ...doc([repeat]),
  datasets: { d: dataset },
});
const access = (urlHandler: any) => ({ urlHandler, allowedUrls: ["https://example.com/api/"] });
const resolver = () =>
  mock(async (request: any) => {
    const value = request.filters.at(-1).conditions[0].value;
    const rows = ROWS.filter((row) => row.region === value);
    return { rows, total: rows.length };
  });

describe("a repeat of a url dataset", () => {
  test("fetches once, then draws a replica per value, all ready", async () => {
    seen.clear();
    const urlHandler = mock(async () => ({ rows: ROWS }));
    const view = await mount({
      document: withData(URL_DATA, repeatOf(probeTemplate)),
      blocks: [Probe],
      ...access(urlHandler),
    });
    expect(urlHandler).toHaveBeenCalledTimes(1);
    expect(view.blockIds()).toEqual(["root", "rep", "rep#1", "rep#2", "rep#3"]);
    expect(salesOf("West")).toEqual([200, 201, 202]);
    expect(view.ready).toEqual([0]);
  });

  test("shows loading while the rows are on their way, and does not know how many", async () => {
    const view = await mount({
      document: withData(URL_DATA, repeatOf(tableTemplate)),
      ...access(mock(() => new Promise(() => {}))),
    });
    expect(view.blockIds()).toEqual(["root", "rep", "rep"]);
    expect(view.ready).toEqual([]);
  });

  test("a failed fetch is one error of the repeat", async () => {
    const view = await mount({
      document: withData(URL_DATA, repeatOf(tableTemplate)),
      ...access(async () => {
        throw new Error("down");
      }),
    });
    expect(view.blockIds()).toEqual(["root", "rep", "rep"]);
    expect(view.ready).toEqual([1]);
    expect(view.events.filter((e) => e.kind === "resolver").map((e: any) => e.blockId)).toEqual([
      "rep",
    ]);
  });
});

describe("a repeat of a ref dataset", () => {
  const repeat = repeatOf(
    { ...tableTemplate, print: { maxRows: 7 } },
    { values: ["East", "West"] },
  );

  test("asks once per replica with the `repeat:` filter", async () => {
    const s = resolver();
    const view = await mount({ document: withData(REF_DATA, repeat), resolvers: { s } });
    expect(s.mock.calls.map(([r]: any) => [r.purpose, r.filters.at(-1)])).toEqual(
      ["East", "West"].map((value) => [
        "screen",
        { id: "repeat:rep", type: "select", conditions: [{ field: "region", op: "eq", value }] },
      ]),
    );
    expect(titlesOf(view)).toEqual(["East", "West"]);
    expect(view.ready).toEqual([0]);
  });

  test("print cuts each replica at the template's `maxRows`", async () => {
    const short = repeatOf(
      { ...tableTemplate, print: { maxRows: 2 } },
      { values: ["East", "West"] },
    );
    const view = await mount({
      document: withData(REF_DATA, short),
      resolvers: { s: resolver() },
      target: "print",
    });
    expect(view.text()).toContain("101");
    expect(view.text()).not.toContain("102");
    expect(view.text()).not.toContain("202");
    expect(view.text().match(/1 more rows/g)).toHaveLength(2);
  });

  test("a resolver failure names the repeat, never the replica", async () => {
    const view = await mount({
      document: withData(REF_DATA, repeat),
      resolvers: {
        s: async () => {
          throw new Error("down");
        },
      },
    });
    expect(view.events.filter((e) => e.kind === "resolver").map((e: any) => e.blockId)).toEqual([
      "rep",
      "rep",
    ]);
  });

  test("rows that do not fit their columns are reported for the repeat", async () => {
    const view = await mount({
      document: withData(REF_DATA, repeat),
      resolvers: { s: async () => ({ rows: [{ region: "East", sales: "x" }], total: 1 }) },
    });
    const ids = view.diagnostics().map((d) => d.blockId);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids)).toEqual(new Set(["rep"]));
  });
});

describe("a custom template", () => {
  test("its component gets the repeat's id", async () => {
    const got: string[] = [];
    const Id = defineBlock({
      name: "x:probe",
      props: z.object({}),
      component: ({ block }) => {
        got.push(block.id);
        return null;
      },
    });
    await mount({ document: doc([repeatOf(probeTemplate)]), blocks: [Id] });
    expect(new Set(got)).toEqual(new Set(["rep"]));
  });

  test("an error while it draws names the repeat", async () => {
    const errors = spyOn(console, "error").mockImplementation(() => {});
    try {
      const Boom = defineBlock({
        name: "x:probe",
        props: z.object({}),
        component: () => {
          throw new Error("boom");
        },
      });
      const view = await mount({ document: doc([repeatOf(probeTemplate)]), blocks: [Boom] });
      expect(view.events.filter((e) => e.kind === "render").map((e: any) => e.blockId)).toEqual([
        "rep",
        "rep",
        "rep",
      ]);
    } finally {
      errors.mockRestore();
    }
  });
});

describe("only the replicas that are seen are drawn", () => {
  /** The replica numbers inside the window. */
  const inView = new Set<number>();
  const observers = new Set<FakeIntersectionObserver>();
  class FakeIntersectionObserver {
    private target: FakeElement | undefined;
    constructor(private readonly callback: (entries: { isIntersecting: boolean }[]) => void) {
      observers.add(this);
    }
    observe(target: FakeElement) {
      this.target = target;
      // As in a browser: one notification comes by itself, a moment later (here still inside `act`).
      queueMicrotask(() => this.notify());
    }
    notify() {
      if (!this.target || !observers.has(this)) return;
      const n = Number(this.target.getAttribute("data-ds-replica"));
      this.callback([{ isIntersecting: inView.has(n) }]);
    }
    disconnect() {
      observers.delete(this);
    }
  }
  const scrollTo = async (...n: number[]) => {
    inView.clear();
    for (const i of n) inView.add(i);
    await act(async () => {
      for (const observer of Array.from(observers)) observer.notify();
      await tick(32);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      await tick(32);
    });
  };

  beforeEach(() => {
    inView.clear();
    observers.clear();
    Object.assign(globalThis, { IntersectionObserver: FakeIntersectionObserver });
  });
  afterEach(() => {
    Reflect.deleteProperty(globalThis, "IntersectionObserver");
  });

  const REGIONS = ["East", "West", "North"];

  test("ready waits for the drawn ones and not for the others", async () => {
    inView.add(1);
    const s = resolver();
    const held: (() => void)[] = [];
    const view = await mount({
      document: withData(REF_DATA, repeatOf(tableTemplate, { values: REGIONS, columns: 1 })),
      resolvers: {
        s: (request: any) =>
          new Promise((resolve) => {
            held.push(() => resolve(s(request)));
          }),
      },
    });
    expect(view.blockIds()).toEqual(["root", "rep", "rep#1", "rep#2"]);
    expect(view.ready).toEqual([]);
    await act(async () => {
      for (const release of held) release();
      await new Promise((resolve) => setTimeout(resolve, 150));
      await tick(32);
    });
    expect(view.ready).toEqual([0]);
    expect(s).toHaveBeenCalledTimes(2);
  });

  test("one that was never seen sends no request; scrolling to it draws it, and it stays", async () => {
    const s = resolver();
    const view = await mount({
      document: withData(REF_DATA, repeatOf(tableTemplate, { values: REGIONS, columns: 1 })),
      resolvers: { s },
    });
    expect(view.blockIds()).toEqual(["root", "rep"]);
    expect(view.ready).toEqual([0]);
    expect(s).toHaveBeenCalledTimes(0);
    await scrollTo(3);
    expect(view.blockIds()).toEqual(["root", "rep", "rep#2", "rep#3"]);
    expect(s).toHaveBeenCalledTimes(2);
    await scrollTo(1);
    expect(view.blockIds()).toEqual(["root", "rep", "rep#1", "rep#2", "rep#3"]);
    expect(s).toHaveBeenCalledTimes(3);
  });

  test("a filter change asks only for the replicas already drawn", async () => {
    inView.add(1);
    const s = resolver();
    const filters = [
      {
        id: "month",
        type: "select",
        label: "Month",
        options: ["m1", "m2", "m3"],
        bindings: [{ dataset: "d", field: "month" }],
      },
    ];
    const document = {
      ...withData(REF_DATA, repeatOf(tableTemplate, { values: REGIONS, columns: 1 })),
      filters,
    };
    const element = dom.document.createElement("div");
    dom.document.body.appendChild(element);
    const root = createRoot(element as unknown as Element);
    roots.push(root);
    const show = async (month: string) => {
      await act(async () => {
        root.render(
          <DistillRenderer
            document={document}
            resolvers={{ s }}
            state={{ switch: {}, sort: {}, filters: month ? { month } : {} }}
          />,
        );
        await tick(32);
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 150));
        await tick(32);
      });
    };
    await show("");
    expect(s).toHaveBeenCalledTimes(2);
    await show("m2");
    expect(s).toHaveBeenCalledTimes(4);
    expect((s.mock.calls[3]![0] as any).filters.map((f: any) => f.id)).toEqual([
      "month",
      "repeat:rep",
    ]);
  });

  test("print draws all of them, seen or not", async () => {
    const s = resolver();
    await mount({
      document: withData(REF_DATA, repeatOf(tableTemplate, { values: ["East", "West"] })),
      resolvers: { s },
      target: "print",
    });
    expect(s.mock.calls.map(([r]: any) => r.purpose)).toEqual(["print", "print"]);
  });

  test("slides are drawn whole", async () => {
    const view = await mount({
      document: doc([repeatOf(probeTemplate)]),
      blocks: [Probe],
      mode: "slides",
    });
    expect(view.blockIds()).toEqual(expect.arrayContaining(["rep#1", "rep#2", "rep#3"]));
  });
});

describe("a repeat divided over slides", () => {
  // the slides deck sets this scope for each part of a divided repeat
  const part = { rows: [1, 3] as const, last: false };
  const lookup = (node: { block?: unknown }) =>
    (node.block as { id?: string } | undefined)?.id === "rep" ? part : undefined;

  test("draws the replicas of its range only", async () => {
    const element = dom.document.createElement("div");
    dom.document.body.appendChild(element);
    const root = createRoot(element as unknown as Element);
    roots.push(root);
    await act(async () => {
      root.render(
        <SlideScopeContext.Provider value={lookup as any}>
          <DistillRenderer document={doc([repeatOf(probeTemplate)])} blocks={[Probe]} />
        </SlideScopeContext.Provider>,
      );
      await tick(32);
    });
    const drawn = (element as unknown as FakeElement)
      .find((el) => el.hasAttribute("data-ds-replica"))
      .map((el) => el.getAttribute("data-ds-replica"));
    expect(drawn).toEqual(["2", "3"]);
  });
});

describe("the CSV of a replica", () => {
  test("asks for that replica's rows", async () => {
    const saved: string[] = [];
    // What a download needs beyond the fake DOM
    Object.defineProperties(FakeElement.prototype, {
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
    });
    const url = spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
    const s = resolver();
    try {
      const view = await mount({
        document: withData(REF_DATA, repeatOf(tableTemplate, { values: ["East", "West"] })),
        resolvers: { s },
        csvExport: true,
      });
      const buttons = view.element.find(
        (el) => el.tagName === "BUTTON" && /CSV/.test(el.textContent),
      );
      expect(buttons).toHaveLength(2);
      const props = Object.keys(buttons[1]!).find((k) => k.startsWith("__reactProps"))!;
      await act(async () => {
        (buttons[1] as any)[props].onClick({ preventDefault() {}, stopPropagation() {} });
        await tick(32);
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
      expect((s.mock.calls.at(-1)![0] as any).filters.at(-1)).toMatchObject({
        id: "repeat:rep",
        conditions: [{ field: "region", op: "eq", value: "West" }],
      });
      expect(saved).toEqual(["West.csv"]);
    } finally {
      for (const key of ["append", "remove", "click"])
        Reflect.deleteProperty(FakeElement.prototype, key);
      url.mockRestore();
    }
  });

  test("an inline replica's file holds its rows only", async () => {
    let text = "";
    Object.defineProperties(FakeElement.prototype, {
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
      click: { configurable: true, value() {} },
    });
    const url = spyOn(URL, "createObjectURL").mockImplementation((blob: any) => {
      void blob.text().then((t: string) => (text = t));
      return "blob:test";
    });
    try {
      const view = await mount({
        document: doc([repeatOf(tableTemplate, { values: ["East", "West"] })]),
        csvExport: true,
      });
      const buttons = view.element.find(
        (el) => el.tagName === "BUTTON" && /CSV/.test(el.textContent),
      );
      const props = Object.keys(buttons[1]!).find((k) => k.startsWith("__reactProps"))!;
      await act(async () => {
        (buttons[1] as any)[props].onClick({ preventDefault() {}, stopPropagation() {} });
        await tick(32);
      });
      expect(text).toContain("West");
      expect(text).not.toContain("East");
    } finally {
      for (const key of ["append", "remove", "click"])
        Reflect.deleteProperty(FakeElement.prototype, key);
      url.mockRestore();
    }
  });
});

describe("the printed width of a replica", () => {
  const widths: (number | undefined)[] = [];
  const widthProbe = defineBlock({
    name: "x:probe",
    props: z.object({}),
    component: function WidthProbe() {
      widths.push(useContext(PrintColumnWidth));
      return null;
    },
  });
  const drawnWidths = async (children: object[], extra: object = {}) => {
    widths.length = 0;
    await mount({
      document: doc(children),
      blocks: [widthProbe],
      mode: "report",
      target: "print",
      ...extra,
    });
    return [...new Set(widths)];
  };

  test.each([
    [undefined, 223],
    [1, 702],
    [2, 343],
  ])("a full-width repeat of %p columns gives each %ipx", async (columns, width) => {
    expect(await drawnWidths([repeatOf(probeTemplate, { columns })])).toEqual([width]);
  });

  test("a half-width repeat divides its own width", async () => {
    const half = { ...repeatOf(probeTemplate, { columns: 2 }), layout: { colSpan: 6 } };
    expect(await drawnWidths([half])).toEqual([163]);
  });

  test("a repeat in a stack's column divides what the stack leaves it", async () => {
    const stack = {
      id: "row",
      type: "stack",
      props: { direction: "horizontal" },
      children: [
        repeatOf(probeTemplate, { columns: 2 }, "a"),
        repeatOf(probeTemplate, { columns: 2 }, "b"),
        repeatOf(probeTemplate, { columns: 2 }, "c"),
      ],
    };
    // three columns of 223px, then two replicas in each
    expect(await drawnWidths([stack])).toEqual([103]);
  });

  test("on screen no width is given", async () => {
    expect(await drawnWidths([repeatOf(probeTemplate)], { target: "screen" })).toEqual([undefined]);
  });
});

describe("the pending block of a url repeat", () => {
  const titledTemplate = { id: "t", type: "table", title: "Template title", props: {} };
  const pending = (repeat: object, extra: object = {}) =>
    mount({
      document: withData(URL_DATA, repeat),
      ...access(mock(() => new Promise(() => {}))),
      ...extra,
    });

  test("is titled by the repeat, never by the template", async () => {
    const view = await pending({ ...repeatOf(titledTemplate), title: "By region" });
    expect(view.text()).toContain("By region");
    expect(view.text()).not.toContain("Template title");
  });

  test("has no title when the repeat has none", async () => {
    const view = await pending(repeatOf(titledTemplate));
    expect(view.text()).not.toContain("Template title");
  });

  /** The DOM ids of blocks (`<prefix>-b<n>`) in the page. */
  const blockIds = (view: { element: FakeElement }) =>
    view.element
      .find((el) => /-b\d+$/.test(el.getAttribute("id") ?? ""))
      .map((el) => el.getAttribute("id"));

  test("does not repeat the DOM id of the repeat, loading or failed", async () => {
    const loading = blockIds(await pending(repeatOf(titledTemplate)));
    expect(loading.length).toBeGreaterThan(0);
    expect(loading).toEqual([...new Set(loading)]);
    const failed = await pending(
      repeatOf(titledTemplate),
      access(mock(() => Promise.reject(new Error("no")))),
    );
    expect(blockIds(failed)).toHaveLength(loading.length);
  });

  test("offers no CSV export", async () => {
    const view = await pending(repeatOf(tableTemplate), { csvExport: true });
    expect(view.text()).not.toContain("Export CSV");
  });
});

const headings = (view: { element: FakeElement }) =>
  view.element.find((el) => el.tagName === "H3" || el.tagName === "H4").map((el) => el.textContent);
const titleParts = (view: { element: FakeElement }) =>
  view.element.find((el) => el.hasAttribute("data-ds-block-title"));

test("a titled repeat in a switch printed whole says its title once", async () => {
  const root = {
    id: "sw",
    type: "switch",
    props: { control: "tabs", printAs: "all" },
    children: [
      { ...repeatOf(tableTemplate, {}, "a"), title: "Regions A" },
      { ...repeatOf(tableTemplate, {}, "b"), title: "Regions B" },
    ],
  };
  const view = await mount({ document: { ...doc([]), root }, target: "print" });
  expect(view.text().split("Regions A").length - 1).toBe(1);
  expect(view.text().split("Regions B").length - 1).toBe(1);
});

describe("the slots of a replica are told the repeat's id", () => {
  const got: Record<string, string[]> = {};
  const record = (slot: string) =>
    function Recorder({ id, children }: { id: string; children?: ReactNode }) {
      (got[slot] ??= []).push(id);
      return <>{children}</>;
    };
  const slots = {
    blockHeader: record("header"),
    blockLoading: record("loading"),
    blockEmpty: record("empty"),
    blockError: record("error"),
  };
  const resolvers: Record<string, any> = {
    loading: () => new Promise(() => {}),
    empty: async () => ({ rows: [], total: 0 }),
    error: async () => {
      throw new Error("no");
    },
  };

  test.each([
    ["header", "empty"],
    ["loading", "loading"],
    ["empty", "empty"],
    ["error", "error"],
  ])("the %s slot", async (slot, answer) => {
    for (const key of Object.keys(got)) delete got[key];
    const errors = spyOn(console, "error").mockImplementation(() => {});
    try {
      await mount({
        document: withData(
          REF_DATA,
          repeatOf(tableTemplate, { values: ["East", "West"] }, "rep#x"),
        ),
        resolvers: { s: resolvers[answer] },
        slots: slots as any,
      });
      expect([...new Set(got[slot])]).toEqual(["rep#x"]);
    } finally {
      errors.mockRestore();
    }
  });

  test("a slot that throws is one `slot_error` for the repeat", async () => {
    const errors = spyOn(console, "error").mockImplementation(() => {});
    try {
      const view = await mount({
        document: doc([repeatOf(tableTemplate)]),
        slots: {
          blockHeader: () => {
            throw new Error("boom");
          },
        },
      });
      const found = view.diagnostics().filter((d) => d.code === "slot_error");
      expect(found.map((d) => [d.blockId, d.path])).toEqual([
        ["rep", ["slots", "blockHeader", "rep"]],
      ]);
    } finally {
      errors.mockRestore();
    }
  });
});

describe("a repeat with no replica", () => {
  const none = messages.en.empty;
  const nulls = { ...inline, rows: ROWS.map((row) => ({ ...row, region: null })) };
  const views: [string, object][] = [
    ["screen", { target: "screen" }],
    ["print", { target: "print" }],
    ["slides", { mode: "slides" }],
  ];
  const cases = views.flatMap(([view, props]) => [
    [view, "no rows", props, { ...inline, rows: [] }] as const,
    [view, "every value null", props, nulls] as const,
  ]);

  test.each(cases)("%s, %s: says so under its title", async (_view, _why, props, dataset) => {
    const view = await mount({
      document: withData(dataset, { ...repeatOf(tableTemplate), title: "By region" }),
      ...props,
    });
    expect(view.text()).toContain(none);
    expect(view.text().indexOf("By region")).toBeLessThan(view.text().indexOf(none));
  });

  test("the blockEmpty slot wraps it, with the repeat's block", async () => {
    const view = await mount({
      document: withData({ ...inline, rows: [] }, repeatOf(tableTemplate)),
      slots: {
        blockEmpty: ({ id, type, children }) => (
          <div>
            [{id} {type}]{children}
          </div>
        ),
      },
    });
    expect(view.text()).toContain(`[rep repeat]${none}`);
  });
});

describe("the description of a repeat", () => {
  const described = { ...repeatOf(tableTemplate), title: "By region", description: "In yen" };

  test("is below the title, in the part that stays with it in print", async () => {
    const view = await mount({ document: doc([described]) });
    const part = titleParts(view).find((el) => el.textContent.includes("By region"));
    expect(part?.textContent).toBe("By regionIn yen");
  });

  test("is shown without a title too, as a card does", async () => {
    const view = await mount({ document: doc([{ ...described, title: undefined }]) });
    expect(titleParts(view).map((el) => el.textContent)).toContain("In yen");
  });

  test("is carried by the pending block, never the template's own", async () => {
    const template = { ...tableTemplate, description: "Of the template" };
    const view = await mount({
      document: withData(URL_DATA, { ...described, props: { by: "region", template } }),
      ...access(mock(() => new Promise(() => {}))),
    });
    expect(view.text()).toContain("In yen");
    expect(view.text()).not.toContain("Of the template");
  });

  test("is apart from the template's own, which every replica draws", async () => {
    const drawn = async (template: object) => {
      const view = await mount({
        document: doc([{ ...described, props: { by: "region", template } }]),
      });
      return view.text().split("Of the template").length - 1;
    };
    const count = new Set(inline.rows.map((row) => row.region)).size;
    expect(count).toBeGreaterThan(1);
    expect(await drawn({ ...tableTemplate, description: "Of the template" })).toBe(count);
    expect(await drawn(tableTemplate)).toBe(0);
  });
});

describe("replicas not yet seen", () => {
  const NAMES = Array.from({ length: 8 }, (_, i) => `r${i + 1}`);
  const many = {
    ...inline,
    rows: NAMES.map((region) => ({ region, month: "m1", sales: 1, cost: 1 })),
  };
  const inView = new Set<number>();
  const observers = new Set<Observer>();
  let answers = true;
  class Observer {
    private target: FakeElement | undefined;
    constructor(private readonly callback: (entries: { isIntersecting: boolean }[]) => void) {
      observers.add(this);
    }
    observe(target: FakeElement) {
      this.target = target;
      queueMicrotask(() => this.notify());
    }
    notify() {
      if (!answers || !this.target || !observers.has(this)) return;
      const n = Number(this.target.getAttribute("data-ds-replica"));
      this.callback([{ isIntersecting: inView.has(n) }]);
    }
    disconnect() {
      observers.delete(this);
    }
  }
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      await tick(32);
    });
  const scrollTo = async (...n: number[]) => {
    inView.clear();
    for (const i of n) inView.add(i);
    await act(async () => {
      for (const observer of Array.from(observers)) observer.notify();
      await tick(32);
    });
    await settle();
  };
  const document8 = (columns: number) => withData(many, repeatOf(tableTemplate, { columns }));
  const drawn = (view: { blockIds(): (string | null)[] }) =>
    view
      .blockIds()
      .filter((id) => id?.startsWith("rep#"))
      .map((id) => Number(id!.slice(4)));

  beforeEach(() => {
    inView.clear();
    observers.clear();
    answers = true;
    Object.assign(globalThis, { IntersectionObserver: Observer });
  });
  afterEach(() => {
    Reflect.deleteProperty(globalThis, "IntersectionObserver");
  });

  test("those up to one row from a seen one are drawn, and no further", async () => {
    dom.resize(1200, 800); // wide, so that two columns stay two
    inView.add(4);
    const view = await mount({ document: document8(2) });
    expect(drawn(view)).toEqual([2, 3, 4, 5, 6]);
    // a drawn neighbour that comes into view draws its own neighbours
    await scrollTo(6);
    expect(drawn(view)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    dom.resize(600, 240);
  });

  test("each has its title as a heading before it is drawn", async () => {
    const view = await mount({ document: document8(1) });
    expect(drawn(view)).toEqual([]);
    expect(headings(view)).toEqual(NAMES);
  });

  describe("in a hidden document", () => {
    let state = "hidden";
    const listeners = new Set<() => void>();
    beforeEach(() => {
      state = "hidden";
      listeners.clear();
      answers = false;
      Object.defineProperty(dom.document, "visibilityState", {
        configurable: true,
        get: () => state,
      });
      Object.assign(dom.document, {
        addEventListener: (type: string, listener: () => void) => {
          if (type === "visibilitychange") listeners.add(listener);
        },
        removeEventListener: (type: string, listener: () => void) => {
          if (type === "visibilitychange") listeners.delete(listener);
        },
      });
    });
    afterEach(() => {
      for (const key of ["visibilityState", "addEventListener", "removeEventListener"]) {
        Reflect.deleteProperty(dom.document, key);
      }
    });
    const show = async () => {
      state = "visible";
      answers = true;
      await act(async () => {
        for (const listener of Array.from(listeners)) listener();
        for (const observer of Array.from(observers)) observer.notify();
        await tick(32);
      });
      await settle();
    };

    test("is ready without them and without errors, and only once", async () => {
      const view = await mount({ document: document8(1), readyTimeout: 100 });
      expect(view.ready).toEqual([0]);
      expect(view.events).toEqual([]);
      inView.add(1);
      await show();
      expect(drawn(view)).toEqual([1, 2]);
      expect(view.ready).toEqual([0]);
      expect(view.events).toEqual([]);
    });
  });
});
