import { describe, expect, test } from "bun:test";
import { keyAction, type KeyInput } from "../src/slides/ui/keys.ts";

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
const plain = { editable: false, interactive: false };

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
    expect(
      keyAction(press("ArrowRight"), { editable: true, interactive: false }),
    ).toBeUndefined();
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

  test("leaves Space to a focused control and does not repeat the toggles", () => {
    const control = { editable: false, interactive: true };
    expect(keyAction(press(" "), control)).toBeUndefined();
    expect(keyAction(press("ArrowRight"), control)).toBe("next");
    expect(keyAction(press("f", { repeat: true }), plain)).toBeUndefined();
    expect(keyAction(press("ArrowRight", { repeat: true }), plain)).toBe("next");
  });
});
