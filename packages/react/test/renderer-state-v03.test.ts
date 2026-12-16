/** `hiddenSeries` / `openSections` in the state (M3 C2a): helpers, the check against the document, the diagnostics. */
import { describe, expect, test } from "bun:test";
import { safeParseDocument, type BlockNode } from "@8sk-tty/distill-schema";
import { isSectionOpen } from "../src/containers/section-open.ts";
import {
  applyHiddenSeries,
  applyProvisionalEdit,
  EMPTY_STATE,
  emptyProvisionalEdits,
  hiddenSeriesOf,
  openSectionOf,
  sanitizeStateExtras,
} from "../src/renderer/state.ts";
import type { DistillState } from "../src/types.ts";

function parseRoot(): BlockNode {
  const parsed = safeParseDocument({
    version: "1",
    meta: { title: "t" },
    datasets: {
      d: {
        type: "inline",
        columns: [
          { key: "x", type: "string" },
          { key: "n", type: "number" },
        ],
        rows: [],
      },
    },
    root: {
      id: "root",
      type: "grid",
      children: [
        {
          id: "sec",
          type: "section",
          title: "S",
          props: { collapsible: true },
          children: [
            {
              id: "ch",
              type: "chart",
              dataset: "d",
              props: { chartType: "bar", x: "x", series: [{ field: "n" }] },
            },
          ],
        },
        { id: "note", type: "markdown", props: { content: "x" } },
      ],
    },
  });
  if (!parsed.success) throw new Error(JSON.stringify(parsed.diagnostics));
  return parsed.document.root;
}

/** A root grid with the given children, over the same dataset as `parseRoot()`. */
function parseFlat(children: unknown[]): BlockNode {
  const parsed = safeParseDocument({
    version: "1",
    meta: { title: "t" },
    datasets: {
      d: {
        type: "inline",
        columns: [
          { key: "x", type: "string" },
          { key: "n", type: "number" },
        ],
        rows: [],
      },
    },
    root: { id: "root", type: "grid", children },
  });
  if (!parsed.success) throw new Error(JSON.stringify(parsed.diagnostics));
  return parsed.document.root;
}

const withExtras = (extras: Record<string, unknown>): DistillState =>
  ({ ...EMPTY_STATE, ...extras }) as DistillState;

describe("hiddenSeries helpers", () => {
  test("applyHiddenSeries sets, replaces and removes; same object when nothing changes", () => {
    const a = applyHiddenSeries(EMPTY_STATE, "ch", ["north"]);
    expect(a.hiddenSeries).toEqual({ ch: ["north"] });
    expect(applyHiddenSeries(a, "ch", ["north"])).toBe(a);
    expect(applyHiddenSeries(a, "ch", ["north", "south"]).hiddenSeries).toEqual({
      ch: ["north", "south"],
    });
    expect(applyHiddenSeries(a, "ch", []).hiddenSeries).toEqual({});
    expect(applyHiddenSeries(EMPTY_STATE, "ch", [])).toBe(EMPTY_STATE);
  });

  test("hiddenSeriesOf is empty for a missing or malformed entry, and stable", () => {
    expect(hiddenSeriesOf(EMPTY_STATE, "ch")).toEqual([]);
    expect(hiddenSeriesOf(EMPTY_STATE, "ch")).toBe(hiddenSeriesOf(EMPTY_STATE, "other"));
    expect(hiddenSeriesOf(withExtras({ hiddenSeries: { ch: [1] } }), "ch")).toEqual([]);
    expect(hiddenSeriesOf(withExtras({ hiddenSeries: { ch: ["a"] } }), "ch")).toEqual(["a"]);
  });
});

describe("openSectionOf", () => {
  test("state wins; otherwise the block's default", () => {
    expect(openSectionOf(EMPTY_STATE, "sec", true)).toBe(true);
    expect(openSectionOf(EMPTY_STATE, "sec", false)).toBe(false);
    expect(openSectionOf(withExtras({ openSections: { sec: false } }), "sec", true)).toBe(false);
    expect(openSectionOf(withExtras({ openSections: { sec: "yes" } }), "sec", true)).toBe(true);
  });

  test("it reads own entries only: an inherited one is not an entry", () => {
    const inherited = Object.create({ sec: true }) as Record<string, boolean>;
    expect(openSectionOf(withExtras({ openSections: inherited }), "sec", false)).toBe(false);
    const own = JSON.parse('{"__proto__": false}') as Record<string, boolean>;
    expect(openSectionOf(withExtras({ openSections: own }), "__proto__", true)).toBe(false);
    expect(openSectionOf(EMPTY_STATE, "__proto__", true)).toBe(true);
  });
});

describe("sanitizeStateExtras", () => {
  const root = parseRoot();

  test("a state without the new fields is returned as is, with no diagnostics", () => {
    const result = sanitizeStateExtras(EMPTY_STATE, root);
    expect(result.state).toBe(EMPTY_STATE);
    expect(result.diagnostics).toEqual([]);
  });

  test("a valid state is the same object", () => {
    const state = withExtras({ hiddenSeries: { ch: ["n"] }, openSections: { sec: false } });
    const result = sanitizeStateExtras(state, root);
    expect(result.state).toBe(state);
    expect(result.diagnostics).toEqual([]);
  });

  test("series_state_invalid: an unknown id, a block that is not a chart, a malformed list", () => {
    const state = withExtras({
      hiddenSeries: { ch: ["n"], ghost: ["n"], note: ["n"], bad: [1, 2] },
    });
    const { state: clean, diagnostics } = sanitizeStateExtras(state, root);
    expect(clean.hiddenSeries).toEqual({ ch: ["n"] });
    expect(diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["series_state_invalid", ["state", "hiddenSeries", "ghost"]],
      ["series_state_invalid", ["state", "hiddenSeries", "note"]],
      ["series_state_invalid", ["state", "hiddenSeries", "bad"]],
    ]);
    // the input is not changed
    expect(Object.keys(state.hiddenSeries ?? {})).toHaveLength(4);
  });

  test("section_state_invalid: an unknown id, a block that is not a section, a non-boolean", () => {
    const state = withExtras({ openSections: { sec: true, ghost: true, ch: true, bad: "yes" } });
    const { state: clean, diagnostics } = sanitizeStateExtras(state, root);
    expect(clean.openSections).toEqual({ sec: true });
    expect(diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["section_state_invalid", ["state", "openSections", "ghost"]],
      ["section_state_invalid", ["state", "openSections", "ch"]],
      ["section_state_invalid", ["state", "openSections", "bad"]],
    ]);
  });

  test("series_state_invalid: a name that is not a series field of the chart is dropped", () => {
    const state = withExtras({ hiddenSeries: { ch: ["n", "costt"] } });
    const { state: clean, diagnostics } = sanitizeStateExtras(state, root);
    expect(clean.hiddenSeries).toEqual({ ch: ["n"] });
    expect(diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["series_state_invalid", ["state", "hiddenSeries", "ch"]],
    ]);
    expect(diagnostics[0]?.message).toContain("costt");
    // every name unknown: the entry goes away
    const all = sanitizeStateExtras(withExtras({ hiddenSeries: { ch: ["x"] } }), root);
    expect(all.state.hiddenSeries).toEqual({});
    expect(all.diagnostics).toHaveLength(1);
  });

  test("series names of a pie / donut are categories: they are not checked", () => {
    const pie = parseFlat([
      {
        id: "p",
        type: "chart",
        dataset: "d",
        props: { chartType: "pie", x: "x", series: [{ field: "n" }] },
      },
    ]);
    const state = withExtras({ hiddenSeries: { p: ["North", "anything"] } });
    const result = sanitizeStateExtras(state, pie);
    expect(result.state).toBe(state);
    expect(result.diagnostics).toEqual([]);
  });

  test("section_state_invalid: a section that is not collapsible is dropped", () => {
    const flat = parseFlat([
      { id: "plain", type: "section", title: "P", children: [] },
      { id: "fold", type: "section", title: "F", props: { collapsible: true }, children: [] },
      { id: "off", type: "section", title: "O", props: { collapsible: false }, children: [] },
    ]);
    const { state: clean, diagnostics } = sanitizeStateExtras(
      withExtras({ openSections: { plain: false, fold: false, off: true } }),
      flat,
    );
    expect(clean.openSections).toEqual({ fold: false });
    expect(diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["section_state_invalid", ["state", "openSections", "plain"]],
      ["section_state_invalid", ["state", "openSections", "off"]],
    ]);
  });

  test("an accordionGroup keeps the first true entry in document order, and reports the rest", () => {
    const group = (id: string, accordionGroup: string) => ({
      id,
      type: "section",
      title: id,
      props: { collapsible: true, accordionGroup },
      children: [],
    });
    const flat = parseFlat([group("a", "g"), group("b", "g"), group("c", "g"), group("z", "h")]);
    // the state lists them in another order: the document order decides
    const { state: clean, diagnostics } = sanitizeStateExtras(
      withExtras({ openSections: { c: true, b: true, a: false, z: true } }),
      flat,
    );
    expect(clean.openSections).toEqual({ a: false, b: true, z: true });
    expect(diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["section_state_invalid", ["state", "openSections", "c"]],
    ]);
    // one true per group is fine, false entries are never a conflict
    const ok = withExtras({ openSections: { a: true, b: false, c: false, z: true } });
    expect(sanitizeStateExtras(ok, flat).state).toBe(ok);
  });

  test("a value that is not an object is dropped whole, path without an id", () => {
    const { state: clean, diagnostics } = sanitizeStateExtras(
      withExtras({ hiddenSeries: ["ch"], openSections: 3 }),
      root,
    );
    expect("hiddenSeries" in clean).toBe(false);
    expect("openSections" in clean).toBe(false);
    expect(diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["series_state_invalid", ["state", "hiddenSeries"]],
      ["section_state_invalid", ["state", "openSections"]],
    ]);
  });

  test("diagnostics are warnings that name the problem", () => {
    const { diagnostics } = sanitizeStateExtras(
      withExtras({ openSections: { ghost: true } }),
      root,
    );
    expect(diagnostics[0]?.severity).toBe("warning");
    expect(diagnostics[0]?.message).toContain("ghost");
  });
});

// Review of 8bb3f67: the sanitizer keeps exactly the `true` entries that `isSectionOpen` honours.
describe("sanitizeStateExtras: accordion chains, untitled sections, __proto__", () => {
  const g = { collapsible: true, accordionGroup: "g" };
  const sec = (
    id: string,
    children: unknown[] = [],
    props: unknown = g,
    title?: string | null,
  ) => ({
    id,
    type: "section",
    ...(title === null ? {} : { title: title ?? id }),
    props,
    children,
  });
  const sanitize = (root: BlockNode, openSections: unknown) =>
    sanitizeStateExtras(withExtras({ openSections }), root);
  const dropped = (diagnostics: { path: readonly (string | number)[] }[]) =>
    diagnostics.map((d) => d.path.at(-1));

  test("a section and a section inside it can both be open: one chain, nothing dropped", () => {
    const root = parseFlat([sec("outer", [sec("inner")]), sec("other")]);
    const state = withExtras({ openSections: { outer: true, inner: true } });
    const result = sanitizeStateExtras(state, root);
    expect(result.state).toBe(state);
    expect(result.diagnostics).toEqual([]);
  });

  test("a section outside the chain is still dropped, and named", () => {
    const root = parseFlat([sec("outer", [sec("inner")]), sec("other")]);
    const { state, diagnostics } = sanitize(root, { outer: true, inner: true, other: true });
    expect(state.openSections).toEqual({ outer: true, inner: true });
    expect(dropped(diagnostics)).toEqual(["other"]);
  });

  test("A > B > C with entries for A and C only (no entry for B): nothing dropped", () => {
    const root = parseFlat([sec("a", [sec("b", [sec("c")])])]);
    const state = withExtras({ openSections: { a: true, c: true } });
    expect(sanitizeStateExtras(state, root).state).toBe(state);
  });

  test("a nested section whose outer section is not the first open one is dropped", () => {
    const root = parseFlat([sec("x"), sec("p", [sec("c")])]);
    const { state, diagnostics } = sanitize(root, { x: true, c: true });
    expect(state.openSections).toEqual({ x: true });
    expect(dropped(diagnostics)).toEqual(["c"]);
  });

  test("the chain is read in document order, not in the order of the state", () => {
    const root = parseFlat([sec("outer", [sec("inner")])]);
    const state = withExtras({ openSections: { inner: true, outer: true } });
    expect(sanitizeStateExtras(state, root).state).toBe(state);
  });

  test("it never changes what `isSectionOpen` shows without a view: every combination of entries", () => {
    const root = parseFlat([
      sec("a", [sec("b", [sec("c")]), sec("d")]),
      sec("e", [], { ...g, defaultOpen: false }),
      sec("solo", [], { collapsible: true, defaultOpen: false }),
    ]);
    const ids = ["a", "b", "c", "d", "e", "solo"];
    const values = [undefined, true, false] as const;
    let checked = 0;
    for (let n = 0; n < values.length ** ids.length; n++) {
      const entries: Record<string, boolean> = {};
      ids.forEach((id, i) => {
        const v = values[Math.floor(n / values.length ** i) % values.length];
        if (v !== undefined) entries[id] = v;
      });
      const raw = withExtras({ openSections: entries });
      const { state: clean } = sanitizeStateExtras(raw, root);
      for (const id of ids) {
        expect([id, entries, isSectionOpen(root, clean, id)]).toEqual([
          id,
          entries,
          isSectionOpen(root, raw, id),
        ]);
      }
      // already clean: the same object comes back
      expect(sanitizeStateExtras(clean, root).state).toBe(clean);
      checked++;
    }
    expect(checked).toBe(729);
  });

  test("an untitled collapsible section has no open state: its entry is dropped like an unknown id", () => {
    const root = parseFlat([sec("u", [], { collapsible: true }, null), sec("t")]);
    const { state, diagnostics } = sanitize(root, { u: false, t: false });
    expect(state.openSections).toEqual({ t: false });
    expect(dropped(diagnostics)).toEqual(["u"]);
    expect(diagnostics[0]?.message).toContain("not a collapsible section");
  });

  test("an untitled section in a group is not a member: it never costs another section its `true`", () => {
    const root = parseFlat([sec("u", [], g, null), sec("t")]);
    const { state, diagnostics } = sanitize(root, { u: true, t: true });
    expect(state.openSections).toEqual({ t: true });
    expect(dropped(diagnostics)).toEqual(["u"]);
  });

  test("a section id named __proto__ is kept as an own entry", () => {
    const root = parseFlat([sec("__proto__", [], { collapsible: true }), sec("a", [], g)]);
    const raw = JSON.parse('{"__proto__": true, "ghost": true}') as unknown;
    const { state, diagnostics } = sanitize(root, raw);
    const kept = state.openSections as Record<string, boolean>;
    expect(Object.hasOwn(kept, "__proto__")).toBe(true);
    expect(Object.getOwnPropertyDescriptor(kept, "__proto__")?.value).toBe(true);
    expect(Object.getPrototypeOf(kept)).toBe(Object.prototype);
    expect(Object.keys(kept)).toEqual(["__proto__"]);
    expect(dropped(diagnostics)).toEqual(["ghost"]);
  });

  test("a state that only holds a __proto__ entry comes back as the same object", () => {
    const root = parseFlat([sec("__proto__", [], { collapsible: true })]);
    const state = withExtras({ openSections: JSON.parse('{"__proto__": false}') as unknown });
    expect(sanitizeStateExtras(state, root).state).toBe(state);
  });

  test("a __proto__ entry that must go does not take the other entries with it", () => {
    const root = parseFlat([sec("a"), sec("b")]);
    const raw = JSON.parse('{"__proto__": true, "a": true}') as unknown;
    const { state, diagnostics } = sanitize(root, raw);
    expect(state.openSections).toEqual({ a: true });
    expect(dropped(diagnostics)).toEqual(["__proto__"]);
  });
});

describe("provisional edits (cleared by a new document version)", () => {
  const edit = { op: "markReviewed", blockId: "ins" } as const;

  test("set, read and clear one block's edit", () => {
    const empty = emptyProvisionalEdits(1);
    const set = applyProvisionalEdit(empty, 1, "ins", edit);
    expect(set.edits.get("ins")).toBe(edit);
    const cleared = applyProvisionalEdit(set, 1, "ins", undefined);
    expect(cleared.edits.size).toBe(0);
    // clearing what is not there changes nothing
    expect(applyProvisionalEdit(empty, 1, "ins", undefined)).toBe(empty);
  });

  test("a new document version drops every edit", () => {
    const set = applyProvisionalEdit(emptyProvisionalEdits(1), 1, "ins", edit);
    const next = applyProvisionalEdit(set, 2, "other", undefined);
    expect(next.version).toBe(2);
    expect(next.edits.size).toBe(0);
    const again = applyProvisionalEdit(set, 2, "other", edit);
    expect([...again.edits.keys()]).toEqual(["other"]);
  });
});
