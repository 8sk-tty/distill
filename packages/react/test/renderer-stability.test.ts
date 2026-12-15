import { describe, expect, test } from "bun:test";
import {
  applySort,
  applySwitch,
  createStateStore,
  EMPTY_STATE,
  initialState,
  resolveControlledState,
  stableStringify,
  statesEqual,
} from "../src/renderer/state.ts";
import {
  buildGenerationKey,
  nextDocumentVersion,
  resolverKeyString,
  stableArray,
  stableValue,
} from "../src/renderer/stability.ts";
import type { DistillState } from "../src/types.ts";

describe("R1 stable array", () => {
  test("keeps the previous array while the elements are the same", () => {
    const a = {};
    const b = {};
    const first = [a, b];
    expect(stableArray(first, [a, b])).toBe(first);
    expect(stableArray(first, [a])).not.toBe(first);
    expect(stableArray(first, [a, {}])).not.toBe(first);
    const next = [b, a];
    expect(stableArray(first, next)).toBe(next);
  });
});

describe("R1 document version", () => {
  test("bumps only when the parsed result identity changes", () => {
    const r1 = {};
    const r2 = {};
    const v1 = nextDocumentVersion(undefined, r1);
    expect(v1).toEqual({ result: r1, version: 1 });
    expect(nextDocumentVersion(v1, r1)).toBe(v1);
    expect(nextDocumentVersion(v1, r2)).toEqual({ result: r2, version: 2 });
  });
  test("a double render with the same result cannot bump twice", () => {
    const r = {};
    const a = nextDocumentVersion(undefined, r);
    expect(nextDocumentVersion(a, r).version).toBe(1);
  });
});

describe("generation key (seam decision 1)", () => {
  const state: DistillState = { switch: { s: "a" }, sort: { t: [{ field: "x", dir: "asc" }] } };
  test("is a primitive string built from version, mode, target and state", () => {
    const k = buildGenerationKey({ version: 3, mode: "report", target: "screen", state });
    expect(typeof k).toBe("string");
    expect(k.startsWith("3|report|screen|{")).toBe(true);
  });
  test("equal by value for equal state, regardless of key order or identity", () => {
    const a = buildGenerationKey({
      version: 1,
      mode: "dashboard",
      target: "screen",
      state: { switch: { a: "1", b: "2" }, sort: {} },
    });
    const b = buildGenerationKey({
      version: 1,
      mode: "dashboard",
      target: "screen",
      state: { sort: {}, switch: { b: "2", a: "1" } },
    });
    expect(a).toBe(b);
  });
  test("changes with each part", () => {
    const base = {
      version: 1,
      mode: "dashboard",
      target: "screen",
      state,
    } as const;
    const k = buildGenerationKey(base);
    expect(buildGenerationKey({ ...base, version: 2 })).not.toBe(k);
    expect(buildGenerationKey({ ...base, mode: "report" })).not.toBe(k);
    expect(buildGenerationKey({ ...base, target: "print" })).not.toBe(k);
    expect(buildGenerationKey({ ...base, state: { ...state, switch: { s: "b" } } })).not.toBe(k);
    expect(buildGenerationKey({ ...base, state: { ...state, filters: { q: "a" } } })).not.toBe(k);
  });
  test("a tier change changes the key (the mounted blocks change with the tier)", () => {
    const base = { version: 1, mode: "dashboard", target: "screen", state };
    const wide = buildGenerationKey({ ...base, tier: "wide" });
    expect(buildGenerationKey({ ...base, tier: "narrow" })).not.toBe(wide);
    expect(buildGenerationKey({ ...base, tier: "wide" })).toBe(wide);
  });
  test("tier is optional (the print copy passes none)", () => {
    const base = { version: 1, mode: "report", target: "print", state: { switch: {}, sort: {} } };
    expect(buildGenerationKey(base)).toBe('1|report|print|{"sort":{},"switch":{}}');
  });
  test("resolver identity is not an input; resolver availability is a sorted key string", () => {
    const fn = async () => ({ rows: [], total: 0 });
    expect(resolverKeyString({ b: fn, a: fn })).toBe("a\u0000b");
    expect(resolverKeyString({ a: async () => ({ rows: [], total: 1 }), b: fn })).toBe("a\u0000b");
    expect(resolverKeyString(undefined)).toBe("");
  });
  test("only values that are functions count as resolvers", () => {
    const fn = async () => ({ rows: [], total: 0 });
    const odd = { a: fn, b: undefined, c: null, d: "x", e: {} } as unknown as Record<
      string,
      typeof fn
    >;
    expect(resolverKeyString(odd)).toBe("a");
  });
});

describe("M3 inline props start no new generation (rev 3 M5)", () => {
  test("stableValue keeps the previous identity for an equal value, whatever the key order", () => {
    const first = [{ name: "a", color: "#fff" }];
    expect(stableValue(first, [{ color: "#fff", name: "a" }])).toBe(first);
    const messages = { empty: "none", retry: "again" };
    expect(stableValue(messages, { retry: "again", empty: "none" })).toBe(messages);
    const origins = ["https://a.example"];
    expect(stableValue(origins, ["https://a.example"])).toBe(origins);
  });

  test("stableValue takes the new value when it differs, and when there was none", () => {
    const first = ["#111"];
    const next = ["#222"];
    expect(stableValue(first, next)).toBe(next);
    expect(stableValue(undefined, first)).toBe(first);
    const empty: string[] = [];
    expect(stableValue(first, empty)).toBe(empty);
  });

  test("the generation key input has no palette / imageOrigins / messages (compile-time guard)", () => {
    const state: DistillState = { switch: {}, sort: {} };
    const key = buildGenerationKey({ version: 1, mode: "report", target: "screen", state });
    // Widening the input type with any of these would make the directives below fail to compile
    // (`tsc` checks this directory), so a later task cannot start a generation from them.
    // (one excess property is reported per literal, hence one call each)
    const base = { version: 1, mode: "report", target: "screen", state } as const;
    // @ts-expect-error palette is not a generation input
    const withPalette = buildGenerationKey({ ...base, palette: ["#fff"] });
    // @ts-expect-error imageOrigins is not a generation input
    const withOrigins = buildGenerationKey({ ...base, imageOrigins: ["https://a.example"] });
    // @ts-expect-error messages is not a generation input
    const withMessages = buildGenerationKey({ ...base, messages: { empty: "none" } });
    expect([withPalette, withOrigins, withMessages]).toEqual([key, key, key]);
  });

  test("hidden series and open sections are state, so a change to them is a new generation", () => {
    const base: DistillState = { switch: {}, sort: {} };
    const hidden: DistillState = { ...base, hiddenSeries: { chart: ["a"] } };
    const open: DistillState = { ...base, openSections: { sec: false } };
    const keys = [base, hidden, open].map((state) =>
      buildGenerationKey({ version: 1, mode: "report", target: "screen", state }),
    );
    expect(new Set(keys).size).toBe(3);
    // the same content in another key order is the same generation
    const reordered: DistillState = { sort: {}, hiddenSeries: { chart: ["a"] }, switch: {} };
    expect(
      buildGenerationKey({ version: 1, mode: "report", target: "screen", state: reordered }),
    ).toBe(keys[1]!);
  });

  test("cursor resolvers count by name only, like resolvers", () => {
    const one = async () => ({ rows: [], total: 0 });
    const other = async () => ({ rows: [], total: 0 });
    expect(resolverKeyString({ b: one, a: one })).toBe(resolverKeyString({ a: other, b: other }));
  });
});

describe("state helpers", () => {
  test("initialState merges defaultState over the empty state", () => {
    expect(initialState(undefined)).toEqual(EMPTY_STATE);
    expect(initialState({ switch: { s: "x" } })).toEqual({ switch: { s: "x" }, sort: {} });
  });
  test("applySwitch merges and keeps identity when nothing changes", () => {
    const s: DistillState = { switch: { a: "1" }, sort: {} };
    expect(applySwitch(s, "b", "2")).toEqual({ switch: { a: "1", b: "2" }, sort: {} });
    expect(applySwitch(s, "a", "9").switch).toEqual({ a: "9" });
    expect(applySwitch(s, "a", "1")).toBe(s);
    expect(s.switch).toEqual({ a: "1" }); // not mutated
  });
  test("applySort merges per block and keeps identity when nothing changes", () => {
    const s: DistillState = { switch: {}, sort: { t: [{ field: "a", dir: "asc" }] } };
    expect(applySort(s, "u", [{ field: "b", dir: "desc" }]).sort).toEqual({
      t: [{ field: "a", dir: "asc" }],
      u: [{ field: "b", dir: "desc" }],
    });
    expect(applySort(s, "t", [{ field: "a", dir: "asc" }])).toBe(s);
    expect(applySort(s, "t", []).sort.t).toEqual([]);
  });
  test("two updates applied one after the other both survive", () => {
    let s = EMPTY_STATE;
    s = applySwitch(s, "a", "1");
    s = applySort(s, "t", [{ field: "x", dir: "asc" }]);
    expect(s).toEqual({ switch: { a: "1" }, sort: { t: [{ field: "x", dir: "asc" }] } });
  });
  test("statesEqual compares by value", () => {
    expect(
      statesEqual(
        { switch: { a: "1", b: "2" }, sort: {} },
        { sort: {}, switch: { b: "2", a: "1" } },
      ),
    ).toBe(true);
    expect(statesEqual({ switch: { a: "1" }, sort: {} }, { switch: { a: "2" }, sort: {} })).toBe(
      false,
    );
    expect(
      statesEqual(
        { switch: {}, sort: { t: [{ field: "a", dir: "asc" }] } },
        { switch: {}, sort: { t: [{ field: "a", dir: "desc" }] } },
      ),
    ).toBe(false);
  });
  test("resolveControlledState keeps the previous identity while the value is equal", () => {
    const a: DistillState = { switch: { a: "1" }, sort: {} };
    const same: DistillState = { switch: { a: "1" }, sort: {} };
    expect(resolveControlledState(a, same)).toBe(a);
    const other: DistillState = { switch: { a: "2" }, sort: {} };
    expect(resolveControlledState(a, other)).toBe(other);
    expect(resolveControlledState(undefined, a)).toBe(a);
  });
  test("stableStringify sorts keys", () => {
    expect(stableStringify({ b: 1, a: [{ d: 1, c: 2 }] })).toBe(
      stableStringify({ a: [{ c: 2, d: 1 }], b: 1 }),
    );
  });
});

describe("state store: updates build on the last EMITTED state", () => {
  const sort = [{ field: "x", dir: "asc" as const }];
  test("controlled: two updates before the parent re-renders both survive", () => {
    const parentState: DistillState = { switch: {}, sort: {} };
    const store = createStateStore(parentState);
    store.sync(parentState); // render with the controlled `state` prop
    const emitted: DistillState[] = [];
    const a = store.apply((s) => applySwitch(s, "a", "1"));
    if (a) emitted.push(a);
    const b = store.apply((s) => applySort(s, "t", sort)); // the parent has NOT re-rendered yet
    if (b) emitted.push(b);
    expect(emitted).toHaveLength(2);
    expect(emitted[1]).toEqual({ switch: { a: "1" }, sort: { t: sort } });
    expect(store.get()).toBe(b as DistillState);
  });
  test("the next render resyncs from the state prop (the parent may have ignored a change)", () => {
    const store = createStateStore(EMPTY_STATE);
    store.apply((s) => applySwitch(s, "a", "1"));
    const fromParent: DistillState = { switch: { z: "9" }, sort: {} };
    store.sync(fromParent);
    expect(store.get()).toBe(fromParent);
    expect(store.apply((s) => applySwitch(s, "b", "2"))).toEqual({
      switch: { z: "9", b: "2" },
      sort: {},
    });
  });
  test("a change that changes nothing emits nothing and keeps the identity", () => {
    const store = createStateStore({ switch: { a: "1" }, sort: {} });
    const before = store.get();
    expect(store.apply((s) => applySwitch(s, "a", "1"))).toBeUndefined();
    expect(store.get()).toBe(before);
  });
  test("uncontrolled: the store is the state, two updates in one tick both survive", () => {
    const store = createStateStore(initialState({ switch: { s: "x" } }));
    store.apply((s) => applySwitch(s, "a", "1"));
    store.apply((s) => applySort(s, "t", sort));
    expect(store.get()).toEqual({ switch: { s: "x", a: "1" }, sort: { t: sort } });
  });
  test("sync keeps the identity while the controlled value is equal (no churn)", () => {
    const store = createStateStore(EMPTY_STATE);
    const a: DistillState = { switch: { a: "1" }, sort: {} };
    store.sync(a);
    store.sync({ sort: {}, switch: { a: "1" } });
    expect(store.get()).toBe(a);
  });
  test("stableStringify still sorts keys", () => {
    expect(stableStringify({ b: 1, a: [{ d: 1, c: 2 }] })).toBe(
      stableStringify({ a: [{ c: 2, d: 1 }], b: 1 }),
    );
  });
});
