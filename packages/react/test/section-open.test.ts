// Open / closed state of collapsible sections (m3.md 3.12): which one wins between `defaultOpen` and
// `state.openSections`, the accordion rule, `applyOpenSection` closing the siblings, `openPathFor`.
import { describe, expect, spyOn, test } from "bun:test";
import { parseDocument, type ParsedDocument } from "@8sk-tty/distill-schema";
import {
  applyOpenPath,
  applyOpenSection,
  isSectionOpen,
  openPathFor,
} from "../src/containers/section-open.ts";
import * as switchLogic from "../src/containers/switch-logic.ts";
import type { DistillState } from "../src/types.ts";
type State = DistillState;
const st = (openSections?: Record<string, boolean>): State => ({
  switch: {},
  sort: {},
  ...(openSections ? { openSections } : {}),
});

type Raw = Record<string, unknown>;
const md = (id: string, extra: Raw = {}): Raw => ({
  id,
  type: "markdown",
  props: { content: id },
  ...extra,
});
const sec = (id: string, children: Raw[], props: Raw = {}, extra: Raw = {}): Raw => ({
  id,
  type: "section",
  title: id,
  props,
  children,
  ...extra,
});
const parse = (children: Raw[]): ParsedDocument =>
  parseDocument({
    version: "1",
    meta: { title: "t" },
    root: { id: "root", type: "grid", children },
  });
const open = (doc: ParsedDocument, state: State, id: string) => isSectionOpen(doc.root, state, id);
const WIDE = { mode: "dashboard", tier: "wide" } as const;
const NARROW = { mode: "dashboard", tier: "narrow" } as const;
const REPORT = { mode: "report", tier: "wide" } as const;
const openAt = (
  doc: ParsedDocument,
  state: State,
  id: string,
  view: { mode: "dashboard" | "report"; tier: "narrow" | "medium" | "wide" },
) => isSectionOpen(doc.root, state, id, view);

// a (default open) / b (default open) / c (default closed) share a group; z is alone and closed.
const accordion = () =>
  parse([
    sec("a", [md("a1")], { collapsible: true, accordionGroup: "g" }),
    sec("b", [md("b1")], { collapsible: true, accordionGroup: "g" }),
    sec("c", [md("c1")], { collapsible: true, defaultOpen: false, accordionGroup: "g" }),
    sec("z", [md("z1")], { collapsible: true, defaultOpen: false }),
    sec("plain", [md("p1")]),
  ]);

describe("isSectionOpen: defaultOpen vs state.openSections", () => {
  test("no state: defaultOpen decides (default true); a section that is not collapsible is open", () => {
    const doc = parse([
      sec("o", [md("x")], { collapsible: true }),
      sec("c", [md("y")], { collapsible: true, defaultOpen: false }),
      sec("p", [md("w")]),
    ]);
    expect([open(doc, st(), "o"), open(doc, st(), "c"), open(doc, st(), "p")]).toEqual([
      true,
      false,
      true,
    ]);
  });

  test("a state entry wins over defaultOpen, in both directions", () => {
    const doc = parse([
      sec("o", [md("x")], { collapsible: true }),
      sec("c", [md("y")], { collapsible: true, defaultOpen: false }),
    ]);
    const state = st({ o: false, c: true });
    expect([open(doc, state, "o"), open(doc, state, "c")]).toEqual([false, true]);
  });

  test("an unknown id is open (nothing to hide) and never throws", () => {
    const doc = accordion();
    expect(open(doc, st(), "nope")).toBe(true);
    expect(open(doc, st({ nope: false }), "nope")).toBe(true);
  });

  test("a collapsible section without a title is not collapsible: always open", () => {
    const doc = parse([
      {
        id: "t",
        type: "section",
        props: { collapsible: true, defaultOpen: false },
        children: [md("x")],
      },
    ]);
    expect(open(doc, st(), "t")).toBe(true);
    expect(openPathFor(doc, "x")).toEqual([]);
  });

  test("a prototype-named id never reads inherited keys", () => {
    const doc = parse([sec("constructor", [md("x")], { collapsible: true, defaultOpen: false })]);
    expect(open(doc, st(), "constructor")).toBe(false);
    expect(open(doc, st(), "toString")).toBe(true);
    expect(open(doc, st({ constructor: true }), "constructor")).toBe(true);
  });
});

describe("isSectionOpen: accordion group", () => {
  test("by default only the first defaultOpen member of a group is open", () => {
    const doc = accordion();
    expect(["a", "b", "c"].map((id) => open(doc, st(), id))).toEqual([true, false, false]);
  });

  test("a member opened by state closes every other member, whatever its defaultOpen", () => {
    const doc = accordion();
    const state = st({ c: true });
    expect(["a", "b", "c"].map((id) => open(doc, state, id))).toEqual([false, false, true]);
  });

  test("closing the default-open member does not promote the next defaultOpen sibling", () => {
    const doc = accordion();
    const state = st({ a: false });
    expect(["a", "b", "c"].map((id) => open(doc, state, id))).toEqual([false, false, false]);
  });

  test("two true entries (a state that was not sanitised): the first in document order is open", () => {
    const doc = accordion();
    const state = st({ c: true, b: true });
    expect(["a", "b", "c"].map((id) => open(doc, state, id))).toEqual([false, true, false]);
  });

  test("a section outside any group is not touched by the groups", () => {
    const doc = accordion();
    expect(open(doc, st({ c: true }), "z")).toBe(false);
    expect(open(doc, st({ z: true, c: true }), "z")).toBe(true);
  });

  test("a group spans the whole document, not one parent", () => {
    const doc = parse([
      sec("outer1", [sec("in1", [md("x")], { collapsible: true, accordionGroup: "g" })], {}),
      sec("outer2", [sec("in2", [md("y")], { collapsible: true, accordionGroup: "g" })], {}),
    ]);
    expect([open(doc, st(), "in1"), open(doc, st(), "in2")]).toEqual([true, false]);
  });
});

describe("applyOpenSection", () => {
  test("opening writes the section and an explicit false for every other member that is open", () => {
    const doc = accordion();
    const next = applyOpenSection(st(), doc, "c", true);
    // `a` and `b` are `defaultOpen`: whichever of them renders first is open by default at this width, so
    // both are written (a hidden or unselected `a` would otherwise hand the default to `b` later).
    expect(next.openSections).toEqual({ a: false, b: false, c: true });
    expect(["a", "b", "c"].map((id) => open(doc, next, id))).toEqual([false, false, true]);
  });

  test("opening clears a stale true of a sibling", () => {
    const doc = accordion();
    const next = applyOpenSection(st({ b: true }), doc, "c", true);
    expect(next.openSections).toEqual({ a: false, b: false, c: true });
  });

  test("opening keeps unrelated entries and does not touch other groups or ungrouped sections", () => {
    const doc = accordion();
    const next = applyOpenSection(st({ z: true }), doc, "c", true);
    expect(next.openSections).toEqual({ z: true, a: false, b: false, c: true });
  });

  test("closing writes only the section's own false", () => {
    const doc = accordion();
    const next = applyOpenSection(st(), doc, "a", false);
    expect(next.openSections).toEqual({ a: false });
    expect(["a", "b", "c"].map((id) => open(doc, next, id))).toEqual([false, false, false]);
  });

  test("closing the open member of a group does not bring back the default-open one it had shut", () => {
    const doc = accordion();
    // a host-supplied state: c is open, a was never written (it is shut by the group rule alone)
    const next = applyOpenSection(st({ c: true }), doc, "c", false);
    expect(next.openSections).toEqual({ a: false, b: false, c: false });
    expect(["a", "b", "c"].map((id) => open(doc, next, id))).toEqual([false, false, false]);
  });

  test("open, then another open, then reopen the first: always exactly one open", () => {
    const doc = accordion();
    let state: State = st();
    for (const id of ["c", "b", "a", "c"]) {
      state = applyOpenSection(state, doc, id, true);
      const openIds = ["a", "b", "c"].filter((x) => open(doc, state, x));
      expect(openIds).toEqual([id]);
    }
  });

  test("returns the SAME state object when the entries already say so", () => {
    const doc = accordion();
    const state: State = st({ c: true, a: false, b: false });
    expect(applyOpenSection(state, doc, "c", true)).toBe(state);
    expect(applyOpenSection(state, doc, "a", false)).toBe(state);
  });

  test("a missing entry is written even when the document alone says the same (the state never guesses a view)", () => {
    const doc = accordion();
    expect(applyOpenSection(st(), doc, "z", false).openSections).toEqual({ z: false });
  });

  test("a click that shuts a section the document alone calls closed is never swallowed", () => {
    // `h` is first in the group and open by default, but not drawn at a narrow width: `m` is the one open
    // on screen there. Closing `m` must write something, whatever `h` would be without the view.
    const doc = parse([
      sec(
        "h",
        [md("h1")],
        { collapsible: true, accordionGroup: "g" },
        { layout: { narrow: { hidden: true } } },
      ),
      sec("m", [md("m1")], { collapsible: true, accordionGroup: "g" }),
    ]);
    expect(openAt(doc, st(), "m", NARROW)).toBe(true);
    const next = applyOpenSection(st(), doc, "m", false);
    expect(next.openSections).toEqual({ m: false });
    expect(openAt(doc, next, "m", NARROW)).toBe(false);
  });

  test("an id that is not a collapsible section is ignored (same object)", () => {
    const doc = accordion();
    const state: State = st({ a: false });
    expect(applyOpenSection(state, doc, "plain", false)).toBe(state);
    expect(applyOpenSection(state, doc, "missing", true)).toBe(state);
    expect(applyOpenSection(state, doc, "a1", true)).toBe(state);
  });

  test("never mutates the state it is given", () => {
    const doc = accordion();
    const state: State = st(Object.freeze({ b: true }) as Record<string, boolean>);
    expect(() => applyOpenSection(state, doc, "c", true)).not.toThrow();
    expect(state.openSections).toEqual({ b: true });
  });
});

describe("openPathFor / applyOpenPath", () => {
  const nested = () =>
    parse([
      sec(
        "outer",
        [
          sec(
            "mid",
            [md("deep"), sec("inner", [md("deeper")], { collapsible: true, defaultOpen: false })],
            { collapsible: true, defaultOpen: false },
          ),
          sec("flat", [md("flat1")]),
        ],
        { collapsible: true, defaultOpen: false },
      ),
      md("top"),
    ]);

  test("the collapsible sections around a block, outermost first (ones that are not collapsible are skipped)", () => {
    const doc = nested();
    expect(openPathFor(doc, "deep")).toEqual(["outer", "mid"]);
    expect(openPathFor(doc, "deeper")).toEqual(["outer", "mid", "inner"]);
    expect(openPathFor(doc, "flat1")).toEqual(["outer"]);
    expect(openPathFor(doc, "top")).toEqual([]);
  });

  test("a section itself is not in its own path: its heading shows while it is closed", () => {
    const doc = nested();
    expect(openPathFor(doc, "mid")).toEqual(["outer"]);
    expect(openPathFor(doc, "outer")).toEqual([]);
  });

  test("an unknown block id gives an empty path", () => {
    expect(openPathFor(nested(), "nothing")).toEqual([]);
  });

  test("applyOpenPath opens the whole path; every block on it is then shown", () => {
    const doc = nested();
    const next = applyOpenPath(st(), doc, "deeper");
    expect(["outer", "mid", "inner"].map((id) => open(doc, next, id))).toEqual([true, true, true]);
    expect(applyOpenPath(next, doc, "deeper")).toBe(next);
  });

  test("applyOpenPath closes accordion siblings of every section on the path", () => {
    const doc = parse([
      sec("a", [md("a1")], { collapsible: true, accordionGroup: "g" }),
      sec("b", [md("b1")], { collapsible: true, defaultOpen: false, accordionGroup: "g" }),
    ]);
    const next = applyOpenPath(st(), doc, "b1");
    expect([open(doc, next, "a"), open(doc, next, "b")]).toEqual([false, true]);
  });
});

// A group counts the members that are drawn at this mode / tier / switch selection (review of 29b7a05, #1).
describe("isSectionOpen: a group counts only the members that render", () => {
  const hiddenNarrow = { layout: { narrow: { hidden: true } } };
  const group = { collapsible: true, accordionGroup: "g" };

  test("a member hidden at this tier does not take the group's default open", () => {
    const doc = parse([sec("h", [md("h1")], group, hiddenNarrow), sec("m", [md("m1")], group)]);
    expect([openAt(doc, st(), "h", WIDE), openAt(doc, st(), "m", WIDE)]).toEqual([true, false]);
    // narrow: `h` is not drawn, so the visible group still starts with one open
    expect(openAt(doc, st(), "m", NARROW)).toBe(true);
  });

  test("a member hidden for the mode (`visibility`) does not take the default either", () => {
    const doc = parse([
      sec("r", [md("r1")], group, { visibility: ["report"] }),
      sec("d", [md("d1")], group),
    ]);
    expect(openAt(doc, st(), "d", WIDE)).toBe(true);
    expect(openAt(doc, st(), "r", REPORT)).toBe(true);
    expect(openAt(doc, st(), "d", REPORT)).toBe(false);
  });

  test("a `true` entry of a member that is not drawn does not close the drawn ones", () => {
    const doc = parse([sec("m", [md("m1")], group), sec("h", [md("h1")], group, hiddenNarrow)]);
    expect(openAt(doc, st({ h: true }), "m", NARROW)).toBe(true);
    expect(openAt(doc, st({ h: true }), "m", WIDE)).toBe(false);
  });

  test("a section that renders nothing (all its blocks hidden) is not a member either", () => {
    const empty = sec("e", [md("e1", hiddenNarrow)], group);
    const doc = parse([empty, sec("m", [md("m1")], group)]);
    expect(openAt(doc, st(), "m", NARROW)).toBe(true);
    expect(openAt(doc, st(), "m", WIDE)).toBe(false);
  });

  // switch candidates: only the selected one is drawn on screen (report: `printAs` decides)
  const withSwitch = () =>
    parse([
      {
        id: "sw",
        type: "switch",
        props: { control: "tabs" },
        children: [
          sec("s1", [md("s1x")], { ...group, defaultOpen: false }),
          sec("s2", [md("s2x")], group),
        ],
      },
      sec("x", [md("xx")], group),
    ]);
  const picked = (id: string): State => ({ ...st(), switch: { sw: id } });

  test("an unselected switch candidate does not take the default: the visible group has one open", () => {
    const doc = withSwitch();
    // s1 is selected (the first usable candidate) and closed; s2 is not drawn, so `x` is the default
    expect(["s1", "x"].map((id) => openAt(doc, st(), id, WIDE))).toEqual([false, true]);
  });

  test("selecting the other candidate moves the default to it", () => {
    const doc = withSwitch();
    expect(["s2", "x"].map((id) => openAt(doc, picked("s2"), id, WIDE))).toEqual([true, false]);
  });

  test("a `true` entry of an unselected candidate does not close the drawn members", () => {
    const doc = withSwitch();
    expect(openAt(doc, { ...st({ s2: true }), switch: {} }, "x", WIDE)).toBe(true);
  });

  test("in report mode `printAs: all` draws every candidate, so all of them count", () => {
    const doc = withSwitch();
    // s1 (defaultOpen false) and s2 are both drawn: s2 is the first default, x is not
    expect(["s2", "x"].map((id) => openAt(doc, st(), id, REPORT))).toEqual([true, false]);
  });

  test("without a view every member counts (document-only reading)", () => {
    const doc = parse([sec("h", [md("h1")], group, hiddenNarrow), sec("m", [md("m1")], group)]);
    expect([open(doc, st(), "h"), open(doc, st(), "m")]).toEqual([true, false]);
  });
});

// Nested members of one group (review of 29b7a05, #2): the ancestor must stay open around the one opened.
describe("nested sections that share an accordion group", () => {
  const group = { collapsible: true, accordionGroup: "g" };
  const nested = () =>
    parse([
      sec("outer", [md("o1"), sec("inner", [md("deep")], { ...group, defaultOpen: false })], group),
      sec("other", [md("t1")], { ...group, defaultOpen: false }),
    ]);
  const states = (doc: ParsedDocument, state: State) =>
    ["outer", "inner", "other"].map((id) => open(doc, state, id));

  test("opening the inner section keeps its ancestor open", () => {
    const doc = nested();
    const next = applyOpenSection(st(), doc, "inner", true);
    expect(next.openSections).toEqual({ inner: true });
    expect(states(doc, next)).toEqual([true, true, false]);
  });

  test("opening a section that is not related still closes the whole nest", () => {
    const doc = nested();
    const next = applyOpenSection(applyOpenSection(st(), doc, "inner", true), doc, "other", true);
    expect(states(doc, next)).toEqual([false, false, true]);
  });

  test("opening the outer section leaves a descendant that is open as it is", () => {
    const doc = nested();
    const next = applyOpenSection(st({ outer: false, inner: true }), doc, "outer", true);
    expect(next.openSections).toEqual({ outer: true, inner: true });
    expect(states(doc, next)).toEqual([true, true, false]);
  });

  test("applyOpenPath shows a block deep in the nest", () => {
    const doc = nested();
    const next = applyOpenPath(st({ other: true }), doc, "deep");
    expect(states(doc, next)).toEqual([true, true, false]);
  });

  test("two unrelated true entries inside the nest: the first still wins", () => {
    const doc = parse([
      sec("outer", [sec("i1", [md("a")], group), sec("i2", [md("b")], group)], group),
    ]);
    const state = st({ outer: true, i1: true, i2: true });
    expect(["outer", "i1", "i2"].map((id) => open(doc, state, id))).toEqual([true, true, false]);
  });
});

// `next[id] = false` on a plain object drops "__proto__" (review of 29b7a05, #3).
describe("applyOpenSection with an id named __proto__", () => {
  const group = { collapsible: true, accordionGroup: "g" };
  const doc = () =>
    parse([
      sec("__proto__", [md("p1")], group),
      sec("a", [md("a1")], { ...group, defaultOpen: false }),
    ]);

  test("the closed sibling is an own entry, so it is closed", () => {
    const d = doc();
    const next = applyOpenSection(st(), d, "a", true);
    expect(Object.hasOwn(next.openSections ?? {}, "__proto__")).toBe(true);
    expect(Object.getPrototypeOf(next.openSections)).toBe(Object.prototype);
    expect([open(d, next, "__proto__"), open(d, next, "a")]).toEqual([false, true]);
  });

  test("the target itself can be named __proto__", () => {
    const d = doc();
    const next = applyOpenSection(st({ a: true }), d, "__proto__", true);
    expect(Object.hasOwn(next.openSections ?? {}, "__proto__")).toBe(true);
    expect([open(d, next, "__proto__"), open(d, next, "a")]).toEqual([true, false]);
  });
});

// Review of 8bb3f67, #3: a section that is closed does not mount its blocks, so the sections inside it are
// not members that render.
describe("a closed section draws none of the group members inside it", () => {
  const g = { collapsible: true, accordionGroup: "g" };
  const closedAround = () =>
    parse([
      sec("s", [sec("m1", [md("x")], g)], { collapsible: true, defaultOpen: false }),
      sec("m2", [md("y")], { ...g, defaultOpen: true }),
    ]);
  const closedInGroup = () =>
    parse([
      sec("p", [sec("c", [md("x")], g)], { ...g, defaultOpen: false }),
      sec("s2", [md("y")], { ...g, defaultOpen: true }),
    ]);

  test("S (closed, no group) > M1 (default), then M2 (defaultOpen true): M2 is the open one", () => {
    expect(openAt(closedAround(), st(), "m2", WIDE)).toBe(true);
  });

  test("the same document with S opened: M1 is drawn, so it takes the default and M2 is closed", () => {
    const d = closedAround();
    const state = st({ s: true });
    expect([openAt(d, state, "m1", WIDE), openAt(d, state, "m2", WIDE)]).toEqual([true, false]);
  });

  test("P (group, defaultOpen false) > C (group, default), then S2 (group, true): S2 is open", () => {
    const d = closedInGroup();
    expect([openAt(d, st(), "p", WIDE), openAt(d, st(), "s2", WIDE)]).toEqual([false, true]);
  });

  test("P (defaultOpen) closed by an entry: C is not drawn, and S2 does not take the group over", () => {
    // P is still the first defaultOpen member, so closing it must not open S2 (the rule above); C sits
    // inside the closed P, so it does not take the default either.
    const d = parse([
      sec("p", [sec("c", [md("x")], g)], g),
      sec("s2", [md("y")], { ...g, defaultOpen: true }),
    ]);
    const state = st({ p: false });
    // (C is not mounted, so nothing reads its own answer.)
    expect(["p", "s2"].map((id) => openAt(d, state, id, WIDE))).toEqual([false, false]);
  });

  test("P opened by an entry: C is drawn, but P is the open one and C is closed", () => {
    const d = closedInGroup();
    const state = st({ p: true });
    expect(["p", "c", "s2"].map((id) => openAt(d, state, id, WIDE))).toEqual([true, false, false]);
  });

  test("without a view every member still counts (document-only reading)", () => {
    expect(open(closedInGroup(), st(), "s2")).toBe(false);
  });

  test("sections that sit inside each other across two groups settle (no loop)", () => {
    const h = { collapsible: true, accordionGroup: "h" };
    const d = parse([
      sec("s1", [sec("m1", [md("a")], h)], g),
      sec("s2", [sec("m2", [md("b")], g)], h),
    ]);
    // g = [s1, m2], h = [m1, s2]: s1 and m1 take the defaults, s2 is closed so m2 is never drawn.
    expect(["s1", "m1", "s2"].map((id) => openAt(d, st(), id, WIDE))).toEqual([true, true, false]);
  });
});

// Review of 8bb3f67, #4: the drawn set is computed once per view, not once per section per render.
describe("the set of drawn sections is computed once per view", () => {
  const hiddenNarrow = { layout: { narrow: { hidden: true } } };
  const g = { collapsible: true, accordionGroup: "g" };
  const doc = () => parse([sec("a", [md("a1")], g, hiddenNarrow), sec("b", [md("b1")], g)]);

  test("asking about every member of a group walks the document once", () => {
    const spy = spyOn(switchLogic, "rendersNothing");
    try {
      const d = accordion();
      openAt(d, st(), "a", WIDE);
      const once = spy.mock.calls.length;
      expect(once).toBeGreaterThan(0);
      for (const id of ["b", "c", "a", "b", "c"]) openAt(d, st(), id, WIDE);
      expect(spy.mock.calls.length).toBe(once);
    } finally {
      spy.mockRestore();
    }
  });

  test("another tier or another state is a new view with its own answer, and is cached too", () => {
    const spy = spyOn(switchLogic, "rendersNothing");
    try {
      const d = doc();
      expect(openAt(d, st(), "b", WIDE)).toBe(false);
      const wide = spy.mock.calls.length;
      expect(openAt(d, st(), "b", NARROW)).toBe(true);
      const narrow = spy.mock.calls.length;
      expect(narrow).toBeGreaterThan(wide);
      expect(openAt(d, st({ b: true }), "b", WIDE)).toBe(true);
      const state = spy.mock.calls.length;
      expect(state).toBeGreaterThan(narrow);
      // all three views again: nothing new is walked
      expect(openAt(d, st(), "b", WIDE)).toBe(false);
      expect(openAt(d, st(), "b", NARROW)).toBe(true);
      expect(openAt(d, st({ b: true }), "b", WIDE)).toBe(true);
      expect(spy.mock.calls.length).toBe(state);
    } finally {
      spy.mockRestore();
    }
  });

  test("a switch selection is part of the view", () => {
    const d = parse([
      {
        id: "sw",
        type: "switch",
        props: { control: "tabs" },
        children: [sec("a", [md("a1")], { ...g, defaultOpen: false }), sec("b", [md("b1")], g)],
      },
      sec("z", [md("z1")], g),
    ]);
    // z is drawn in both views; whether it is the group's default depends on which candidate is drawn:
    // with `a` (not defaultOpen) drawn z is the first defaultOpen member, with `b` drawn it is `b`.
    const second = { ...st(), switch: { sw: "b" } };
    expect(openAt(d, st(), "z", WIDE)).toBe(true);
    expect(openAt(d, second, "z", WIDE)).toBe(false);
    expect(openAt(d, second, "b", WIDE)).toBe(true);
    expect(openAt(d, st(), "z", WIDE)).toBe(true);
  });
});

// Review of 8bb3f67, #5: A > B > C all in one group, entries for A and C only.
describe("a group member between two open ones stays open", () => {
  const g = { collapsible: true, accordionGroup: "g" };
  const nest = () =>
    parse([
      sec("a", [sec("b", [sec("c", [md("deep")], g)], g)], g),
      sec("z", [md("z1")], { ...g, defaultOpen: false }),
    ]);
  const all = (d: ParsedDocument, state: State) =>
    ["a", "b", "c", "z"].map((id) => open(d, state, id));

  test("{a: true, c: true}: B (no entry) is open, so C shows", () => {
    expect(all(nest(), st({ a: true, c: true }))).toEqual([true, true, true, false]);
  });

  test("{c: true} alone: both ancestors are open", () => {
    expect(all(nest(), st({ c: true }))).toEqual([true, true, true, false]);
  });

  test("B's own `false` still closes it", () => {
    expect(all(nest(), st({ a: true, b: false, c: true }))[1]).toBe(false);
  });
});
