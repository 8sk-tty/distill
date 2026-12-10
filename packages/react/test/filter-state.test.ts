/** Filter state rule of ADR 0002 D-5 (「状態の決め方」). Value checks beyond the shape are the filter task's. */
import { describe, expect, test } from "bun:test";
import type { Filter } from "@8sk-tty/distill-schema";
import { checkFilterState, createFilterHolder, withFilters } from "../src/internal/filter-state.ts";
import { stableStringify } from "../src/renderer/state.ts";

const bindings = [{ dataset: "d", field: "f" }];
const region: Filter = {
  id: "region",
  type: "select",
  options: ["east", "west"],
  defaultValue: "east",
  bindings,
};
const tags: Filter = { id: "tags", type: "multi_select", options: ["a", "b"], bindings };
const period: Filter = {
  id: "period",
  type: "date_range",
  defaultValue: { from: "2026-01-01" },
  bindings,
};
const query: Filter = { id: "q", type: "search", bindings };
const FILTERS = [region, tags, period, query];

/** An uncontrolled renderer after its first render. */
function mounted(defaults?: unknown, filters: readonly Filter[] = FILTERS) {
  const holder = createFilterHolder(defaults);
  holder.sync(filters, undefined);
  return holder;
}

describe("uncontrolled: defaultState.filters > filter.defaultValue, on the first render of each id", () => {
  test("each id takes the highest source that has it", () => {
    expect(mounted({ region: "west", q: "abc" }).report(FILTERS)).toEqual({
      region: "west",
      period: { from: "2026-01-01" },
      q: "abc",
    });
  });
  test("a later render never re-applies the defaults", () => {
    const holder = mounted();
    expect(holder.set(FILTERS, "region", "west")).toBe(true);
    holder.sync(FILTERS, undefined);
    expect(holder.report(FILTERS)?.region).toBe("west");
  });
  test("a filter that appears after mount takes its default then", () => {
    const holder = mounted(undefined, [tags]);
    holder.sync(FILTERS, undefined);
    expect(holder.report(FILTERS)).toEqual({ region: "east", period: { from: "2026-01-01" } });
  });
  test("a first document without filters does not use up the defaultValue", () => {
    const holder = mounted(undefined, []);
    holder.takeDiagnostics([], 1, undefined);
    // the render of the next document reports before its commit: same answer as after it
    expect(holder.report([region])).toEqual({ region: "east" });
    holder.sync([region], undefined);
    expect(holder.report([region])).toEqual({ region: "east" });
    expect(holder.set([region], "region", "east")).toBe(false); // it is the held value
    expect(holder.takeDiagnostics([region], 2, undefined)).toEqual([]);
  });
  test("defaultState.filters still wins for it, after being reported as unknown", () => {
    const holder = mounted({ region: "west" }, []);
    expect(holder.takeDiagnostics([], 1, undefined).map((d) => d.code)).toEqual([
      "filter_state_unknown",
    ]);
    expect(holder.report([region])).toEqual({ region: "west" });
    holder.sync([region], undefined);
    expect(holder.report([region])).toEqual({ region: "west" });
  });
  test("once the user clears it, later renders keep it cleared", () => {
    const holder = mounted(undefined, []);
    holder.sync([region], undefined);
    expect(holder.set([region], "region", "")).toBe(true);
    holder.sync([region], undefined);
    holder.sync([region, query], undefined);
    expect(holder.report([region, query])).toEqual({ region: "" });
  });
  test("a filter that left the document is new again when it comes back", () => {
    const holder = mounted(undefined, [region, query]);
    holder.takeDiagnostics([region, query], 1, undefined);
    expect(holder.set([region, query], "region", "")).toBe(true);
    holder.sync([query], undefined);
    holder.takeDiagnostics([query], 2, undefined);
    expect(holder.report([region, query])).toEqual({ region: "east" }); // before the commit too
    holder.sync([region, query], undefined);
    expect(holder.report([region, query])).toEqual({ region: "east" });
  });
  test("so is one that left with nothing held", () => {
    const bareRegion: Filter = { ...region, defaultValue: undefined };
    const holder = mounted(undefined, [bareRegion]);
    holder.takeDiagnostics([bareRegion], 1, undefined);
    holder.sync([], undefined);
    holder.takeDiagnostics([], 2, undefined);
    expect(holder.report([region])).toEqual({ region: "east" }); // before the commit too
    holder.sync([region], undefined);
    expect(holder.report([region])).toEqual({ region: "east" });
  });
  test("the first render with a readable document is the mount", () => {
    const holder = createFilterHolder(undefined);
    holder.sync(undefined, undefined);
    expect(holder.report(undefined)).toBeUndefined();
    holder.sync(FILTERS, undefined);
    expect(holder.report(FILTERS)?.region).toBe("east");
  });
});

describe("cleared filters", () => {
  test("come back as an empty value when a lower-priority source has one", () => {
    const holder = mounted({ tags: ["a"], q: "x" });
    holder.set(FILTERS, "region", ""); // filter.defaultValue below
    holder.set(FILTERS, "period", {}); // filter.defaultValue below
    holder.set(FILTERS, "tags", []); // defaultState.filters below
    holder.set(FILTERS, "q", "   "); // whitespace-only search is empty; defaultState.filters below
    expect(holder.report(FILTERS)).toEqual({ region: "", period: {}, tags: [], q: "" });
  });
  test("are left out when no source below has a value", () => {
    const holder = mounted();
    holder.set(FILTERS, "tags", ["a"]);
    expect(holder.report(FILTERS)?.tags).toEqual(["a"]);
    holder.set(FILTERS, "tags", []);
    expect(Object.hasOwn(holder.report(FILTERS) ?? {}, "tags")).toBe(false);
  });
  test("the reported state, given back as a default, reproduces itself", () => {
    const holder = mounted();
    holder.set(FILTERS, "region", "");
    const reported = holder.report(FILTERS);
    expect(mounted(reported).report(FILTERS)).toEqual(reported!);
  });
});

describe("controlled", () => {
  test("state.filters is authoritative: a missing id has no value, even with a defaultValue", () => {
    const holder = createFilterHolder({ q: "from-default-state" });
    const state = { tags: ["b"] };
    holder.sync(FILTERS, state);
    expect(holder.report(FILTERS, state)).toEqual({ tags: ["b"], region: "", period: {}, q: "" });
  });
  test("an empty state.filters is still authoritative", () => {
    const holder = createFilterHolder(undefined);
    holder.sync(FILTERS, {});
    expect(holder.report(FILTERS, {})).toEqual({ region: "", period: {} });
  });
  test("a filter that appears later gets no default either", () => {
    const holder = createFilterHolder({ region: "west" });
    holder.sync([], {});
    expect(holder.report([region], {})).toEqual({ region: "" });
    holder.sync([region], {});
    expect(holder.report([region], {})).toEqual({ region: "" });
    expect(holder.report([region])).toEqual({ region: "" });
  });
  test("without state.filters the renderer manages them, from the mount defaults", () => {
    const holder = mounted({ region: "west" });
    expect(holder.report(FILTERS)?.region).toBe("west");
    expect(holder.set(FILTERS, "q", "abc")).toBe(true);
    holder.sync(FILTERS, undefined);
    expect(holder.report(FILTERS)?.q).toBe("abc");
  });
  test("two changes before the host re-renders both survive; getState stays the host's value", () => {
    const holder = createFilterHolder(undefined);
    const state = { region: "east" };
    holder.sync(FILTERS, state);
    holder.set(FILTERS, "region", "west");
    holder.set(FILTERS, "q", "abc");
    expect(holder.report(FILTERS)).toMatchObject({ region: "west", q: "abc" });
    expect(holder.report(FILTERS, state)?.region).toBe("east");
    holder.sync(FILTERS, state); // the host ignored the change
    expect(holder.report(FILTERS)?.region).toBe("east");
  });
});

describe("reading never writes (a render can be discarded)", () => {
  const defaults = { region: "east", period: { from: "2026-01-01" }, q: "abc" };

  test("before the first commit, report gives the mount values without storing them", () => {
    const holder = createFilterHolder({ q: "abc" });
    expect(holder.report(FILTERS)).toEqual(defaults);
    holder.report([tags]); // a discarded render of another document must not become the mount
    expect(holder.report(FILTERS)).toEqual(defaults);
  });
  test("a render with another controlled state leaves the committed value", () => {
    const holder = createFilterHolder(undefined);
    holder.sync(FILTERS, { region: "east" });
    expect(holder.report(FILTERS, { region: "west" })?.region).toBe("west");
    expect(holder.report(FILTERS)?.region).toBe("east");
  });
  test("set before the first commit builds on the mount values", () => {
    const holder = createFilterHolder({ q: "abc" });
    expect(holder.set(FILTERS, "region", "west")).toBe(true);
    expect(holder.report(FILTERS)).toEqual({ ...defaults, region: "west" });
    holder.sync(FILTERS, undefined); // the commit keeps what was set
    expect(holder.report(FILTERS)).toEqual({ ...defaults, region: "west" });
  });
});

describe("set", () => {
  test("returns false when nothing changes, the id is unknown or the shape is wrong", () => {
    const holder = mounted();
    expect(holder.set(FILTERS, "region", "east")).toBe(false);
    expect(holder.set(FILTERS, "ghost", "x")).toBe(false);
    expect(holder.set(FILTERS, "tags", "a")).toBe(false);
  });
  test("the same range in another key order is no change", () => {
    const holder = mounted();
    expect(holder.set(FILTERS, "period", { from: "2026-01-01", to: "2026-02-01" })).toBe(true);
    expect(holder.set(FILTERS, "period", { to: "2026-02-01", from: "2026-01-01" })).toBe(false);
  });
  test("the same selection in another item order is no change", () => {
    const holder = mounted();
    expect(holder.set(FILTERS, "tags", ["a", "b"])).toBe(true);
    expect(holder.set(FILTERS, "tags", ["b", "a"])).toBe(false);
  });
  test("keeps a copy, not the caller's array", () => {
    const holder = mounted();
    const picked = ["a"];
    holder.set(FILTERS, "tags", picked);
    picked.push("b");
    expect(holder.report(FILTERS)?.tags).toEqual(["a"]);
  });
});

describe("document without filters", () => {
  test("reports nothing, so a 0.1 payload keeps its shape", () => {
    expect(mounted(undefined, []).report([])).toBeUndefined();
  });
});

describe("__proto__ as a filter id", () => {
  const proto: Filter = { id: "__proto__", type: "search", bindings };
  // an object literal `{ __proto__: … }` would set the prototype and test nothing
  const input = () => JSON.parse('{"__proto__":"abc"}') as unknown;
  const ownValue = (o: object | undefined) =>
    Object.getOwnPropertyDescriptor(o, "__proto__")?.value;

  test("the checked copy keeps it as an own key", () => {
    const { values, diagnostics } = checkFilterState([proto], input());
    expect(diagnostics).toEqual([]);
    expect(ownValue(values)).toBe("abc");
    expect(Object.getPrototypeOf(values)).toBe(Object.prototype);
  });
  test("survives defaults, set, report and the generation-key serialization", () => {
    const holder = mounted(input(), [proto]);
    expect(ownValue(holder.report([proto]))).toBe("abc");
    expect(holder.set([proto], "__proto__", "def")).toBe(true);
    const reported = holder.report([proto]);
    expect(ownValue(reported)).toBe("def");
    expect(stableStringify({ filters: reported })).toBe('{"filters":{"__proto__":"def"}}');
  });
  test("a filter.defaultValue reaches it too", () => {
    const withDefault: Filter = { ...proto, defaultValue: "z" };
    expect(ownValue(mounted(undefined, [withDefault]).report([withDefault]))).toBe("z");
  });
});

describe("untrusted input", () => {
  test("inherited names are unknown ids", () => {
    const { values, diagnostics } = checkFilterState(FILTERS, { toString: "x", constructor: "y" });
    expect(values).toEqual({});
    expect(diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["filter_state_unknown", ["state", "filters", "toString"]],
      ["filter_state_unknown", ["state", "filters", "constructor"]],
    ]);
  });
  test("a value whose shape does not fit the type is discarded with filter_state_invalid", () => {
    const { values, diagnostics } = checkFilterState(FILTERS, {
      region: 1,
      tags: "a",
      period: { from: "2026-01-01", until: "2026-02-01" },
      q: null,
    });
    expect(values).toEqual({});
    expect(diagnostics.map((d) => d.code)).toEqual(Array(4).fill("filter_state_invalid"));
    expect(diagnostics.every((d) => d.severity === "warning")).toBe(true);
  });
  test("multi_select drops only the elements that are not strings, with one warning", () => {
    const { values, diagnostics } = checkFilterState(FILTERS, { tags: ["a", 1, 2] });
    expect(values).toEqual({ tags: ["a"] });
    expect(diagnostics.map((d) => d.code)).toEqual(["filter_state_invalid"]);
  });
  test("undefined means no value and is not a problem", () => {
    expect(checkFilterState(FILTERS, { region: undefined })).toMatchObject({
      values: {},
      diagnostics: [],
    });
  });
  test("objects that are not plain are copied to plain values", () => {
    class Range {
      from = "2026-03-01";
    }
    const bare = Object.assign(Object.create(null) as Record<string, unknown>, {
      period: new Range(),
    });
    const { values } = checkFilterState(FILTERS, bare);
    expect(values).toEqual({ period: { from: "2026-03-01" } });
    expect(Object.getPrototypeOf(values.period)).toBe(Object.prototype);
  });
  test("never throws", () => {
    const throwing = {
      get region(): string {
        throw new Error("boom");
      },
      q: "kept",
    };
    expect(checkFilterState(FILTERS, throwing).values).toEqual({ q: "kept" });
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    const cyclic: Record<string, unknown> = {};
    cyclic.period = cyclic;
    for (const input of [null, 1, "x", ["a"], revoked.proxy, cyclic, { tags: revoked.proxy }]) {
      expect(() => checkFilterState(FILTERS, input)).not.toThrow();
    }
  });
});

describe("diagnostics are sent per sanitizing state change", () => {
  const ids = (ds: { path: (string | number)[] }[]) => ds.map((d) => d.path[2]);

  test("an unknown id after a document change is reported once, then dropped", () => {
    const holder = mounted();
    expect(holder.takeDiagnostics(FILTERS, 1, undefined)).toEqual([]);
    holder.set(FILTERS, "region", "west");
    const next = [tags, query];
    holder.sync(next, undefined);
    const sent = holder.takeDiagnostics(next, 2, undefined);
    expect(sent.map((d) => d.code)).toEqual(["filter_state_unknown", "filter_state_unknown"]);
    expect(ids(sent)).toEqual(["region", "period"]);
    expect(holder.takeDiagnostics(next, 2, undefined)).toEqual([]); // a StrictMode second effect
    holder.set(next, "q", "x");
    expect(holder.takeDiagnostics(next, 2, undefined)).toEqual([]);
    expect(holder.takeDiagnostics(next, 3, undefined)).toEqual([]);
    holder.sync(FILTERS, undefined);
    expect(holder.report(FILTERS)?.region).toBe("east"); // the old value does not come back; the default does
  });
  test("unknown ids in defaultState.filters are reported at mount", () => {
    expect(ids(mounted({ ghost: "x" }).takeDiagnostics(FILTERS, 1, undefined))).toEqual(["ghost"]);
  });
  test("the same controlled state in another key or item order is not a change", () => {
    const holder = createFilterHolder(undefined);
    const send = (state: unknown) => {
      holder.sync(FILTERS, state);
      return ids(holder.takeDiagnostics(FILTERS, 1, state));
    };
    const range = { from: "2026-01-01", to: "2026-02-01" };
    expect(send({ ghost: "x", period: range, tags: ["a", "b"] })).toEqual(["ghost"]);
    const reordered = { to: "2026-02-01", from: "2026-01-01" };
    expect(send({ tags: ["b", "a"], period: reordered, ghost: "x" })).toEqual([]);
  });
  test("a controlled state repeats the warning on each change that still discards", () => {
    const holder = createFilterHolder(undefined);
    const send = (state: unknown) => {
      holder.sync(FILTERS, state);
      return ids(holder.takeDiagnostics(FILTERS, 1, state));
    };
    expect(send({ ghost: "x" })).toEqual(["ghost"]);
    expect(send({ ghost: "x" })).toEqual([]); // equal by value: not a change
    expect(send({ ghost: "x", q: "a" })).toEqual(["ghost"]);
    expect(send({ ghost: "y", q: "a" })).toEqual(["ghost"]);
    expect(send({ q: "a" })).toEqual([]);
    expect(send({ ghost: "y", q: "a" })).toEqual(["ghost"]);
  });
});

describe("withFilters", () => {
  const base = { switch: { s: "a" }, sort: {} };
  test("replaces the filters", () => {
    expect(withFilters({ ...base, filters: { q: "old" } }, { q: "new" })).toEqual({
      ...base,
      filters: { q: "new" },
    });
  });
  test("without filters the key is removed, and nothing to remove keeps the object", () => {
    expect(Object.hasOwn(withFilters({ ...base, filters: { q: "x" } }, undefined), "filters")).toBe(
      false,
    );
    expect(withFilters(base, undefined)).toBe(base);
  });
});
