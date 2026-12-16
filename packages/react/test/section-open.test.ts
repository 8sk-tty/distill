// Open / closed state of collapsible sections (m3.md 3.12): which one wins between `defaultOpen` and
// `state.openSections`, the accordion rule, `applyOpenSection` closing the siblings, `openPathFor`.
import { describe, expect, test } from "bun:test";
import { parseDocument, type ParsedDocument } from "@8sk-tty/distill-schema";
import {
  applyOpenPath,
  applyOpenSection,
  isSectionOpen,
  openPathFor,
} from "../src/containers/section-open.ts";
import type { DistillState } from "../src/types.ts";
type State = DistillState;
const st = (openSections?: Record<string, boolean>): State => ({
  switch: {},
  sort: {},
  ...(openSections ? { openSections } : {}),
});

type Raw = Record<string, unknown>;
const md = (id: string): Raw => ({ id, type: "markdown", props: { content: id } });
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
    // `a` is open only by default: it must be written, or defaultOpen would be the only thing closing it.
    expect(next.openSections).toEqual({ a: false, c: true });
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
    expect(next.openSections).toEqual({ z: true, a: false, c: true });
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
    expect(next.openSections).toEqual({ a: false, c: false });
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

  test("returns the SAME state object when nothing changes", () => {
    const doc = accordion();
    const state: State = st({ c: true, a: false });
    expect(applyOpenSection(state, doc, "c", true)).toBe(state);
    // already open by default; opening it again changes nothing
    const fresh: State = st();
    expect(applyOpenSection(fresh, doc, "a", true)).toBe(fresh);
    // already closed by default
    expect(applyOpenSection(fresh, doc, "z", false)).toBe(fresh);
    expect(applyOpenSection(state, doc, "a", false)).toBe(state);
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
