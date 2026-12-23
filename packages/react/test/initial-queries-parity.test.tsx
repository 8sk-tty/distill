// m5.md 6: what `getInitialQueries` lists for a server is what the Renderer asks its resolvers for on
// the first draw. The Renderer is mounted on the small DOM of fake-dom.ts with resolvers that log their
// calls, and both lists are compared by `queryKey`.
import { readFileSync } from "node:fs";
import { defineSchemaBlock, getInitialQueries, safeParseDocument } from "@8sk-tty/distill-schema";
import { queryKey } from "@8sk-tty/distill-schema/internal";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { z } from "zod";
import manifest from "../../../samples/manifest.json";
import { isPending } from "../../../samples/pending.ts";
import { defineBlock } from "../src/index.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import type { CursorResolver, DistillState, Resolver, ResolverQuery } from "../src/types.ts";
import { makeRows, ORDER_COLUMNS, tick } from "./data-helpers.ts";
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

type Mode = "dashboard" | "report" | "slides";
const MODES: readonly Mode[] = ["dashboard", "report", "slides"];

interface Doc {
  datasets?: Record<string, { type?: string; sourceKey?: string; paging?: string }>;
}

const Custom = defineBlock({ name: "x:list", props: z.object({}), component: () => null });

/** The keys of what the Renderer asked its resolvers for on the first draw. */
async function rendered(document: Doc, mode: Mode, state?: Partial<DistillState>) {
  const log: string[] = [];
  const resolvers: Record<string, Resolver> = {};
  const cursorResolvers: Record<string, CursorResolver> = {};
  for (const ds of Object.values(document.datasets ?? {})) {
    if (ds.type !== "ref" || ds.sourceKey === undefined) continue;
    if (ds.paging === "cursor") {
      cursorResolvers[ds.sourceKey] = async () => ({
        rows: makeRows(0, 3),
        total: 3,
        nextCursor: null,
      });
    } else {
      resolvers[ds.sourceKey] = async (query: ResolverQuery) => {
        log.push(queryKey(query));
        return { rows: makeRows(0, 3), total: 3 };
      };
    }
  }
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  await act(async () => {
    root.render(
      <DistillRenderer
        document={document}
        mode={mode}
        blocks={[Custom]}
        resolvers={resolvers}
        cursorResolvers={cursorResolvers}
        {...(state && { defaultState: state })}
        onError={() => {}}
        readyTimeout={20}
      />,
    );
    await tick(32);
  });
  // A slides deck draws its pages once its custom blocks are measured: after half of readyTimeout
  if (mode === "slides")
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      await tick(32);
    });
  return [...new Set(log)].sort();
}

const listed = (document: Doc, mode: Mode, state?: Partial<DistillState>) =>
  getInitialQueries(document, { mode, ...(state && { state }) })
    .map((q) => queryKey(q))
    .sort();

describe("every sample", () => {
  // `clean/m6-repeat` and `clean/m6-repeat-ref` are skipped while the manifest calls them pending
  // (slides does not draw a repeat yet).
  const samples = Object.entries(manifest)
    .filter(([category]) => category !== "props")
    .flatMap(([category, entries]) => Object.keys(entries).map((name) => `${category}/${name}`))
    .filter((sample) => !isPending(manifest, sample));

  for (const sample of samples) {
    const file = new URL(`../../../samples/${sample}.json`, import.meta.url);
    const document = JSON.parse(readFileSync(file, "utf8")) as Doc;
    for (const mode of MODES) {
      test(`${sample} (${mode})`, async () => {
        expect(await rendered(document, mode)).toEqual(listed(document, mode));
      });
    }
  }
});

// What the samples do not hold, in one document
const orders = (sourceKey: string) => ({ type: "ref", sourceKey, columns: ORDER_COLUMNS });
const [first, second] = ORDER_COLUMNS as [(typeof ORDER_COLUMNS)[number], { key: string }];
const table = (id: string, dataset: string, extra: object = {}) => ({
  id,
  type: "table",
  title: id,
  dataset,
  ...extra,
});

const mixed = {
  version: "1",
  meta: { title: "Parity" },
  datasets: {
    a: orders("a"),
    b: orders("b"),
    c: orders("c"),
    d: orders("d"),
    e: orders("e"),
    f: orders("f"),
  },
  filters: [
    {
      id: "one",
      type: "select",
      options: ["x", "y"],
      defaultValue: "x",
      bindings: [{ dataset: "a", field: first.key }],
    },
    { id: "two", type: "search", bindings: [{ dataset: "a", field: first.key }] },
  ],
  root: {
    id: "root",
    type: "grid",
    children: [
      table("grouped", "a", {
        props: { groupBy: { field: second.key }, defaultSort: [{ field: first.key, dir: "desc" }] },
      }),
      table("shared-1", "b"),
      table("shared-2", "b"),
      { id: "list", type: "custom", name: "x:list", dataset: "c", props: {} },
      {
        id: "sw",
        type: "switch",
        props: { control: "tabs" },
        children: [table("first", "d"), table("second", "e")],
      },
      {
        id: "closed",
        type: "section",
        title: "Closed",
        props: { collapsible: true, defaultOpen: false },
        children: [table("inside", "f")],
      },
    ],
  },
};

describe("sorts, filters, custom blocks, shared requests, switch and section", () => {
  const states: [string, Partial<DistillState> | undefined][] = [
    ["no state", undefined],
    [
      "a state",
      {
        filters: { two: "abc", one: "y" },
        sort: { grouped: [{ field: second.key, dir: "desc" }] },
        switch: { sw: "second" },
        openSections: { closed: true },
      },
    ],
  ];
  for (const mode of MODES) {
    for (const [name, state] of states) {
      test(`${mode}, ${name}`, async () => {
        const got = await rendered(mixed, mode, state);
        expect(got.length).toBeGreaterThan(0);
        // A slides deck asks for every table before it plans, but for another block only when its slide
        // is shown. The list holds every slide's (m5.md 3.5), so here the custom block's (`c`) is extra.
        const custom = (key: string) =>
          mode === "slides" && (JSON.parse(key) as string[])[0] === "c";
        expect(got).toEqual(listed(mixed, mode, state).filter((key) => !custom(key)));
        if (mode === "slides") expect(listed(mixed, mode, state).some(custom)).toBe(true);
      });
    }
  }

  test("the document parses without diagnostics", () => {
    const blocks = [defineSchemaBlock({ name: "x:list", props: z.object({}) })];
    const parsed = safeParseDocument(mixed, { blocks });
    expect(parsed.success && parsed.diagnostics).toEqual([]);
  });
});

// State a host got wrong, or wrote by hand: the Renderer and the list drop the same parts
describe("state the Renderer cleans up", () => {
  const member = (id: string, dataset: string, props: object, extra: object = {}) => ({
    id,
    type: "section",
    title: id,
    props: { collapsible: true, accordionGroup: "g", ...props },
    children: [table(id + "-table", dataset)],
    ...extra,
  });
  const accordion = {
    version: "1",
    meta: { title: "Accordion" },
    datasets: { a: orders("a"), b: orders("b"), c: orders("c") },
    root: {
      id: "root",
      type: "grid",
      children: [
        member("A", "a", {}, { visibility: ["report"] }),
        member("B", "b", { defaultOpen: false }),
        member("C", "c", { defaultOpen: true }),
      ],
    },
  };

  test("a `true` entry outside the open chain of its group", async () => {
    const state = { openSections: { A: true, B: true } };
    const got = await rendered(accordion, "dashboard", state);
    expect(got.map((key) => (JSON.parse(key) as string[])[0])).toEqual(["c"]);
    expect(got).toEqual(listed(accordion, "dashboard", state));
  });

  const malformed: [string, unknown][] = [
    ["a sort that is not a list", { sort: { grouped: {} } }],
    ["a sort of null", { sort: { grouped: [null] } }],
    ["an unknown direction", { sort: { grouped: [{ field: first.key, dir: "sideways" }] } }],
    ["state.sort is null", { sort: null }],
    ["state.switch is null", { switch: null }],
    ["state.filters is null", { filters: null }],
    ["state.openSections is null", { openSections: null }],
    ["parts that are numbers", { sort: 1, switch: 1, filters: 1, openSections: 1 }],
  ];
  for (const [name, state] of malformed) {
    for (const mode of MODES) {
      test(name + " (" + mode + ")", async () => {
        const got = await rendered(mixed, mode, state as Partial<DistillState>);
        expect(got.length).toBeGreaterThan(0);
        const custom = (key: string) =>
          mode === "slides" && (JSON.parse(key) as string[])[0] === "c";
        const list = listed(mixed, mode, state as Partial<DistillState>);
        expect(got).toEqual(list.filter((key) => !custom(key)));
      });
    }
  }
});

describe("`when`", () => {
  const when = (op: string, value?: string) => [{ filter: "f", op, ...(value && { value }) }];
  // The first member of the group asks to be open but is hidden until the filter is set
  const member = (dataset: string, extra: object = {}) => ({
    id: `s-${dataset}`,
    type: "section",
    title: dataset,
    props: { collapsible: true, defaultOpen: true, accordionGroup: "acc" },
    children: [table(`in-${dataset}`, dataset)],
    ...extra,
  });
  const keys = ["a", "b", "c", "d", "e", "g", "h"];
  const document = {
    version: "1",
    meta: { title: "When" },
    datasets: Object.fromEntries(keys.map((key) => [key, orders(key)])),
    filters: [{ id: "f", type: "select", options: ["x", "other"], bindings: [] }],
    root: {
      id: "root",
      type: "grid",
      children: [
        table("when-set", "a", { when: when("set") }),
        table("when-unset", "b", { when: when("unset") }),
        table("when-value", "c", { when: when("eq", "x") }),
        {
          id: "sw",
          type: "switch",
          props: { control: "tabs", defaultValue: "first" },
          children: [table("first", "d", { when: when("set") }), table("second", "e")],
        },
        member("g", { when: when("set") }),
        member("h"),
      ],
    },
  };
  const cases: [string, Partial<DistillState> | undefined, string[]][] = [
    ["unset", undefined, ["b", "e", "h"]],
    ["set", { filters: { f: "other" } }, ["a", "d", "g"]],
    ["a value", { filters: { f: "x" } }, ["a", "c", "d", "g"]],
  ];
  for (const mode of MODES) {
    for (const [name, state, onDashboard] of cases) {
      test(`${mode}, ${name}`, async () => {
        const got = await rendered(document, mode, state);
        // A report and a slides deck open every section and have their own switch rules
        if (mode === "dashboard")
          expect(got.map((key) => (JSON.parse(key) as string[])[0])).toEqual(onDashboard);
        expect(got).toEqual(listed(document, mode, state));
      });
    }
  }
});

// A repeat asks once per replica (m6.md 3.2). Slides are not covered here.
describe("a ref repeat", () => {
  const document = {
    version: "1",
    meta: { title: "Repeat" },
    datasets: { a: orders("a") },
    filters: [
      {
        id: "one",
        type: "select",
        options: ["x", "y"],
        defaultValue: "x",
        bindings: [{ dataset: "a", field: second.key }],
      },
    ],
    root: {
      id: "root",
      type: "grid",
      children: [
        {
          id: "rep",
          type: "repeat",
          dataset: "a",
          props: {
            by: first.key,
            values: ["p", "q", "r"],
            max: 2,
            template: { id: "t", type: "table", print: { maxRows: 7 }, props: {} },
          },
        },
      ],
    },
  };
  const sorted: Partial<DistillState> = {
    repeat: { rep: { "2": { sort: [{ field: second.key, dir: "desc" }] } } },
  };
  for (const mode of ["dashboard", "report"] as const) {
    for (const [name, state] of [
      ["no state", undefined],
      ["one replica sorted", sorted],
    ] as const) {
      test(`${mode}, ${name}`, async () => {
        const got = await rendered(document, mode, state);
        expect(got).toHaveLength(2);
        expect(got).toEqual(listed(document, mode, state));
      });
    }
  }
});
