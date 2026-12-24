import { describe, expect, test } from "bun:test";
import { keyAction, keyContext, type KeyInput } from "../src/slides/ui/keys.ts";

const press = (key: string, extra: Partial<KeyInput> = {}): KeyInput => ({
  key,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  repeat: false,
  isComposing: false,
  defaultPrevented: false,
  ...extra,
});
const plain = {
  editable: false,
  interactive: false,
  tablist: false,
  scroller: false,
  trace: false,
};

/** An element inside something the selector names; `closest` itself is the browser's. */
const inside = (part: string) => ({
  closest: (selector: string) => (selector.includes(part) ? ({} as Element) : null),
});

describe("keyAction", () => {
  test("maps the table of m4.md 3.5", () => {
    const table: [string, boolean, string][] = [
      ["ArrowRight", false, "next"],
      ["PageDown", false, "next"],
      [" ", false, "next"],
      ["ArrowLeft", false, "prev"],
      ["PageUp", false, "prev"],
      [" ", true, "prev"],
      ["Home", false, "first"],
      ["End", false, "last"],
      ["f", false, "present"],
      ["F", true, "present"],
      ["g", false, "overview"],
      ["n", false, "notes"],
      ["Escape", false, "escape"],
    ];
    for (const [key, shiftKey, action] of table) {
      expect([key, keyAction(press(key, { shiftKey }), plain)]).toEqual([key, action]);
    }
    expect(keyAction(press("a"), plain)).toBeUndefined();
  });

  test("leaves typing, shortcuts, handled events and compositions alone", () => {
    expect(keyAction(press("ArrowRight"), { ...plain, editable: true })).toBeUndefined();
    for (const extra of [
      { ctrlKey: true },
      { metaKey: true },
      { altKey: true },
      { isComposing: true },
      { defaultPrevented: true },
    ]) {
      expect(keyAction(press("ArrowRight", extra), plain)).toBeUndefined();
    }
  });

  test("leaves Left and Right to a box that scrolls sideways", () => {
    const scroller = { ...plain, scroller: true };
    expect(keyAction(press("ArrowLeft"), scroller)).toBeUndefined();
    expect(keyAction(press("ArrowRight"), scroller)).toBeUndefined();
    expect(keyAction(press("PageDown"), scroller)).toBe("next");
    expect(keyAction(press("End"), scroller)).toBe("last");
    const box = (scrollWidth: number, own = true) =>
      keyContext({
        closest: () => null,
        matches: (() => own) as unknown as Element["matches"],
        scrollWidth,
        clientWidth: 100,
      }).scroller;
    expect(box(200)).toBe(true);
    // All of it in view, or focus on something else.
    expect(box(100)).toBe(false);
    expect(box(200, false)).toBe(false);
  });

  test("leaves Space to a focused control and does not repeat the toggles", () => {
    const control = { ...plain, interactive: true };
    expect(keyAction(press(" "), control)).toBeUndefined();
    expect(keyAction(press("ArrowRight"), control)).toBe("next");
    expect(keyAction(press("f", { repeat: true }), plain)).toBeUndefined();
    expect(keyAction(press("ArrowRight", { repeat: true }), plain)).toBe("next");
  });

  test("leaves every key of an open edit form to the form, its buttons included", () => {
    const context = keyContext(inside("[data-distill-edit-form]"));
    for (const key of ["ArrowRight", "End", "f", "n", "Escape"]) {
      expect(keyAction(press(key), context)).toBeUndefined();
    }
  });

  test("leaves a tab only the keys the tablist uses", () => {
    const context = keyContext(inside('[role="tablist"]'));
    for (const key of ["ArrowRight", "ArrowLeft", "Home", "End", " "]) {
      expect(keyAction(press(key), context)).toBeUndefined();
    }
    const kept = ["PageDown", "PageUp", "f", "g", "n", "Escape"];
    expect(kept.map((key) => keyAction(press(key), context))).toEqual([
      "next",
      "prev",
      "present",
      "overview",
      "notes",
      "escape",
    ]);
  });

  test("leaves the arrows, pages and ends to the trace input of a chart, and nothing else", () => {
    // the trace is an `input`, which would otherwise keep every key
    const context = keyContext({
      closest: (selector: string) => (selector.includes("input") ? ({} as Element) : null),
      matches: ((selector: string) =>
        selector === "[data-distill-chart-trace]") as unknown as Element["matches"],
    });
    expect([context.trace, context.editable]).toEqual([true, false]);
    for (const key of [
      "ArrowRight",
      "ArrowLeft",
      "ArrowUp",
      "ArrowDown",
      "PageDown",
      "PageUp",
      "Home",
      "End",
    ]) {
      expect(keyAction(press(key), context)).toBeUndefined();
    }
    expect([" ", "f", "g", "n", "Escape"].map((key) => keyAction(press(key), context))).toEqual([
      "next",
      "present",
      "overview",
      "notes",
      "escape",
    ]);
  });
});
