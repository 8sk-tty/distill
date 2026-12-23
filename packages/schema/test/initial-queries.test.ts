// m5.md §3.5 / §6: the queries a server can answer before the renderer asks. The parity with what the
// renderer really asks is checked in packages/react/test/initial-queries-parity.test.tsx.
import { describe, expect, test } from "bun:test";
import { getInitialQueries } from "../src/index.ts";
import { filtersKey, queryKey } from "../src/internal.ts";

const columns = [
  { key: "id", label: "ID", type: "string" },
  { key: "status", label: "Status", type: "string" },
  { key: "amount", label: "Amount", type: "number" },
];
const orders = { type: "ref", sourceKey: "orders", columns };

const table = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "table",
  dataset: "orders",
  ...extra,
});

const statusFilter = {
  id: "status",
  type: "select",
  label: "Status",
  options: ["open", "paid"],
  bindings: [{ dataset: "orders", field: "status" }],
};

const doc = (children: unknown[], extra: Record<string, unknown> = {}) => ({
  version: "1",
  meta: { title: "t", locale: "en-US", timezone: "Asia/Tokyo" },
  datasets: { orders },
  root: { id: "root", type: "grid", children },
  ...extra,
});

const statusValue = (queries: ReturnType<typeof getInitialQueries>) =>
  queries.map((q) => q.filters?.[0]?.conditions[0]?.value);

describe("getInitialQueries: tables", () => {
  test("the first page of a ref table", () => {
    expect(getInitialQueries(doc([table("t")]), { mode: "dashboard" })).toEqual([
      { datasetKey: "orders", sourceKey: "orders", page: 0, pageSize: 100, purpose: "screen" },
    ]);
  });

  test("two tables on one sourceKey with a different sort are two queries", () => {
    const out = getInitialQueries(
      doc([
        table("a", { props: { defaultSort: [{ field: "amount", dir: "desc" }] } }),
        table("b", { props: { defaultSort: [{ field: "id", dir: "asc" }] } }),
      ]),
      { mode: "dashboard" },
    );
    expect(out.map((q) => q.sort)).toEqual([
      [{ field: "amount", dir: "desc" }],
      [{ field: "id", dir: "asc" }],
    ]);
  });

  test("blocks that share one request are one query", () => {
    expect(getInitialQueries(doc([table("a"), table("b")]), { mode: "dashboard" })).toHaveLength(1);
  });

  test("the group column comes first, then the sort of the user", () => {
    const grouped = table("t", { props: { groupBy: { field: "status" } } });
    const [query] = getInitialQueries(doc([grouped]), {
      mode: "dashboard",
      state: { sort: { t: [{ field: "amount", dir: "desc" }] } },
    });
    expect(query?.sort).toEqual([
      { field: "status", dir: "asc" },
      { field: "amount", dir: "desc" },
    ]);
  });

  test("a custom block with a ref dataset asks too, with no `blocks` given", () => {
    const custom = { id: "c", type: "custom", name: "gantt", dataset: "orders" };
    expect(getInitialQueries(doc([custom]), { mode: "dashboard" })).toHaveLength(1);
    expect(
      getInitialQueries(doc([{ ...custom, visibility: ["report"] }]), { mode: "dashboard" }),
    ).toEqual([]);
  });

  test("cursor datasets and inline datasets are left out", () => {
    const datasets = {
      orders,
      stream: { type: "ref", sourceKey: "stream", paging: "cursor", columns },
      small: { type: "inline", columns, rows: [] },
    };
    const out = getInitialQueries(
      doc([table("a", { dataset: "stream" }), table("b", { dataset: "small" })], { datasets }),
      { mode: "dashboard" },
    );
    expect(out).toEqual([]);
  });

  test("a document that cannot be read gives nothing", () => {
    expect(getInitialQueries(null, { mode: "dashboard" })).toEqual([]);
    expect(getInitialQueries({ version: "9" }, { mode: "dashboard" })).toEqual([]);
  });
});

describe("getInitialQueries: filters", () => {
  const filtered = (defaultValue?: string) =>
    doc([table("t")], {
      filters: [{ ...statusFilter, ...(defaultValue ? { defaultValue } : {}) }],
    });

  test("the default value of a filter", () => {
    expect(statusValue(getInitialQueries(filtered("open"), { mode: "dashboard" }))).toEqual([
      "open",
    ]);
  });

  test("`state` wins over the default, and an empty value clears it", () => {
    const run = (status: string) =>
      statusValue(
        getInitialQueries(filtered("open"), {
          mode: "dashboard",
          state: { filters: { status } },
        }),
      );
    expect(run("paid")).toEqual(["paid"]);
    expect(run("")).toEqual([undefined]);
    // not a choice of the filter: dropped, as the renderer drops it
    expect(run("nope")).toEqual([undefined]);
  });

  test("the ref table on a cross filter gets the value, the source chart does not", () => {
    const chart = {
      id: "c",
      type: "chart",
      dataset: "byStatus",
      props: {
        kind: "bar",
        xKey: "status",
        series: [{ key: "amount" }],
        crossFilter: { filter: "status" },
      },
    };
    const document = doc([chart, table("t")], {
      datasets: { orders, byStatus: { ...orders, sourceKey: "byStatus" } },
      filters: [
        {
          ...statusFilter,
          bindings: [
            { dataset: "orders", field: "status" },
            { dataset: "byStatus", field: "status" },
          ],
        },
      ],
    });
    const got = getInitialQueries(document, {
      mode: "dashboard",
      state: { filters: { status: "paid" } },
    });
    const values = Object.fromEntries(
      got.map((q) => [q.sourceKey, q.filters?.[0]?.conditions[0]?.value]),
    );
    expect(values).toEqual({ orders: "paid", byStatus: undefined });
  });
});

describe("getInitialQueries: what is drawn", () => {
  const sortBy = (field: string) => ({ props: { defaultSort: [{ field, dir: "asc" }] } });
  const fields = (queries: ReturnType<typeof getInitialQueries>) =>
    queries.map((q) => q.sort?.[0]?.field ?? "");

  const switched = doc([
    {
      id: "sw",
      type: "switch",
      props: { control: "tabs" },
      children: [table("a", sortBy("id")), table("b", sortBy("amount"))],
    },
  ]);

  test("only the selected switch candidate (report prints them all)", () => {
    expect(fields(getInitialQueries(switched, { mode: "dashboard" }))).toEqual(["id"]);
    expect(
      fields(getInitialQueries(switched, { mode: "dashboard", state: { switch: { sw: "b" } } })),
    ).toEqual(["amount"]);
    expect(fields(getInitialQueries(switched, { mode: "slides" }))).toEqual(["id"]);
    expect(fields(getInitialQueries(switched, { mode: "report" }))).toEqual(["id", "amount"]);
  });

  test("a table hidden by `when` is left out until its condition holds", () => {
    const hidden = doc([table("t", { when: [{ filter: "status", op: "set" }] })], {
      filters: [statusFilter],
    });
    expect(getInitialQueries(hidden, { mode: "dashboard" })).toEqual([]);
    expect(
      getInitialQueries(hidden, { mode: "dashboard", state: { filters: { status: "open" } } }),
    ).toHaveLength(1);
  });

  test("a block of another mode (a print-only block) is left out", () => {
    const printOnly = doc([table("t", { visibility: ["print"] })]);
    for (const mode of ["dashboard", "report", "slides"] as const)
      expect(getInitialQueries(printOnly, { mode })).toEqual([]);
  });

  test("a table hidden only on a narrow screen stays in", () => {
    const narrow = doc([table("t", { layout: { narrow: { hidden: true } } })]);
    expect(getInitialQueries(narrow, { mode: "dashboard" })).toHaveLength(1);
  });

  const section = (props: Record<string, unknown>) =>
    doc([{ id: "s", type: "section", title: "S", props, children: [table("t")] }]);

  test("a closed section is left out, unless `openSections` or `defaultOpen` opens it", () => {
    const closed = section({ collapsible: true, defaultOpen: false });
    for (const mode of ["dashboard", "report"] as const)
      expect(getInitialQueries(closed, { mode })).toEqual([]);
    expect(
      getInitialQueries(closed, { mode: "dashboard", state: { openSections: { s: true } } }),
    ).toHaveLength(1);
    expect(
      getInitialQueries(section({ collapsible: true, defaultOpen: true }), { mode: "dashboard" }),
    ).toHaveLength(1);
    // slides open everything
    expect(getInitialQueries(closed, { mode: "slides" })).toHaveLength(1);
  });

  test("slides: the tables of every slide", () => {
    const deck = doc([
      {
        id: "one",
        type: "section",
        title: "One",
        children: [
          table("a", sortBy("id")),
          { id: "br", type: "page_break" },
          table("b", sortBy("status")),
        ],
      },
      { id: "two", type: "section", title: "Two", children: [table("c", sortBy("amount"))] },
    ]);
    expect(fields(getInitialQueries(deck, { mode: "slides" }))).toEqual(["id", "status", "amount"]);
  });
});

describe("getInitialQueries: page size", () => {
  const sized = (maxRows?: number) =>
    doc([table("t", maxRows === undefined ? {} : { print: { maxRows } })]);

  test("dashboard and report ask for 100 whatever print.maxRows says", () => {
    for (const mode of ["dashboard", "report"] as const)
      expect(getInitialQueries(sized(250), { mode })[0]?.pageSize).toBe(100);
  });

  test("slides ask for print.maxRows rows, 500 at most, first page only", () => {
    const one = (maxRows?: number) => getInitialQueries(sized(maxRows), { mode: "slides" });
    expect(one().map((q) => q.pageSize)).toEqual([500]);
    expect(one(40).map((q) => q.pageSize)).toEqual([40]);
    expect(one(5000).map((q) => [q.page, q.pageSize])).toEqual([[0, 500]]);
  });
});

describe("the key of a query", () => {
  const base = { sourceKey: "orders", page: 0, pageSize: 100 };
  const status = {
    id: "status",
    type: "select" as const,
    conditions: [{ field: "status", op: "eq" as const, value: "open" }],
  };
  const period = {
    id: "period",
    type: "date_range" as const,
    conditions: [{ field: "at", op: "range" as const, value: { gte: "a", lt: "b" } }],
  };

  test("filter order and object key order do not matter", () => {
    expect(filtersKey([status, period])).toBe(filtersKey([period, status]));
    const swapped = {
      conditions: [{ value: { lt: "b", gte: "a" }, op: "range" as const, field: "at" }],
      type: "date_range" as const,
      id: "period",
    };
    expect(queryKey({ ...base, filters: [swapped] })).toBe(
      queryKey({ filters: [period], pageSize: 100, page: 0, sourceKey: "orders" }),
    );
  });

  test("sort order, page size and source do matter", () => {
    const a = { field: "a", dir: "asc" as const };
    const b = { field: "b", dir: "asc" as const };
    expect(queryKey({ ...base, sort: [a, b] })).not.toBe(queryKey({ ...base, sort: [b, a] }));
    expect(queryKey({ ...base, pageSize: 500 })).not.toBe(queryKey(base));
    expect(queryKey({ ...base, sourceKey: "other" })).not.toBe(queryKey(base));
    expect(queryKey({ ...base, sort: [] })).toBe(queryKey(base));
  });
});

// Accordion group g: A is drawn in reports only, B is closed by default, C is open by default
const accordion = () => {
  const section = (id: string, field: string, extra: object, props: object = {}) => ({
    id,
    type: "section",
    title: id,
    props: { collapsible: true, accordionGroup: "g", ...props },
    children: [table(id + "-t", { props: { defaultSort: [{ field, dir: "asc" }] } })],
    ...extra,
  });
  return doc([
    section("A", "id", { visibility: ["report"] }),
    section("B", "status", {}, { defaultOpen: false }),
    section("C", "amount", {}, { defaultOpen: true }),
  ]);
};

describe("getInitialQueries: what the state holds", () => {
  test("a `true` entry outside the open chain of its group does not open a section", () => {
    const state = { openSections: { A: true, B: true } };
    const queries = getInitialQueries(accordion(), { mode: "dashboard", state });
    expect(queries.map((q) => q.sort?.[0]?.field)).toEqual(["amount"]);
  });

  test("a search of blanks is not set for `when`", () => {
    const searched = (op: "set" | "unset") =>
      getInitialQueries(
        doc([table("t", { when: [{ filter: "q", op }] })], {
          filters: [{ id: "q", type: "search", label: "Q", bindings: statusFilter.bindings }],
        }),
        { mode: "dashboard", state: { filters: { q: "   " } } },
      );
    expect(searched("set")).toEqual([]);
    expect(searched("unset")).toHaveLength(1);
    expect(searched("unset")[0]?.filters).toBeUndefined();
  });

  test("an explicit empty value clears the default of a string, array and range filter", () => {
    const cases = [
      { type: "select", options: ["open"], defaultValue: "open", empty: "" },
      { type: "multi_select", options: ["open"], defaultValue: ["open"], empty: [] },
      { type: "date_range", defaultValue: { from: "2026-01-01" }, empty: {} },
    ];
    for (const { empty, ...filter } of cases) {
      const field = filter.type === "date_range" ? "at" : "status";
      const dated = { ...orders, columns: [...columns, { key: "at", label: "At", type: "date" }] };
      const cleared = doc([table("t")], {
        datasets: { orders: dated },
        filters: [{ ...filter, id: "f", label: "F", bindings: [{ dataset: "orders", field }] }],
      });
      expect(getInitialQueries(cleared, { mode: "dashboard" })[0]?.filters).toHaveLength(1);
      const state = { filters: { f: empty } };
      const [query] = getInitialQueries(cleared, { mode: "dashboard", state });
      expect(query?.filters).toBeUndefined();
    }
  });

  test("a key that is present as `undefined` takes no default, like the Renderer", () => {
    const filtered = doc([table("t")], {
      filters: [
        {
          id: "f",
          type: "select",
          label: "F",
          options: ["open"],
          defaultValue: "open",
          bindings: [{ dataset: "orders", field: "status" }],
        },
      ],
    });
    const state = { filters: { f: undefined } } as never;
    expect(getInitialQueries(filtered, { mode: "dashboard" })[0]?.filters).toHaveLength(1);
    expect(getInitialQueries(filtered, { mode: "dashboard", state })[0]?.filters).toBeUndefined();
  });

  test("only sort items with a string field and `asc` / `desc` reach the query", () => {
    const sorted = (sort: unknown) =>
      getInitialQueries(
        doc([table("t", { props: { defaultSort: [{ field: "id", dir: "desc" }] } })]),
        { mode: "dashboard", state: { sort: { t: sort } } as never },
      )[0]?.sort;
    const byDefault = [{ field: "id", dir: "desc" as const }];
    for (const notGiven of [{}, "amount", 1, null]) expect(sorted(notGiven)).toEqual(byDefault);
    expect(sorted([null])).toBeUndefined();
    expect(
      sorted([
        undefined,
        "amount",
        { field: 1, dir: "asc" },
        { field: "status", dir: "sideways" },
        { field: "amount", dir: "asc" },
      ]),
    ).toEqual([{ field: "amount", dir: "asc" }]);
  });

  test("a state part that is not an object is ignored", () => {
    const section = {
      id: "s",
      type: "section",
      title: "S",
      props: { collapsible: true },
      children: [table("v")],
    };
    const tabs = { id: "sw", type: "switch", props: { control: "tabs" }, children: [table("u")] };
    const input = doc([table("t"), tabs, section], {
      filters: [{ ...statusFilter, defaultValue: "open" }],
    });
    const plainly = getInitialQueries(input, { mode: "dashboard" });
    for (const part of ["switch", "sort", "filters", "openSections"])
      for (const value of [null, 1, "length", true, []])
        expect(
          getInitialQueries(input, { mode: "dashboard", state: { [part]: value } as never }),
        ).toEqual(plainly);
  });
});
