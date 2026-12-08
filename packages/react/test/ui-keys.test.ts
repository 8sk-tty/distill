import { describe, expect, test } from "bun:test";
import { choicePanelId, choiceTabId, nextChoiceIndex } from "../src/ui/choice-keys.ts";

describe("nextChoiceIndex", () => {
  test("ArrowRight moves forward and wraps to the first", () => {
    expect(nextChoiceIndex("ArrowRight", 0, 3)).toBe(1);
    expect(nextChoiceIndex("ArrowRight", 2, 3)).toBe(0);
  });
  test("ArrowLeft moves back and wraps to the last", () => {
    expect(nextChoiceIndex("ArrowLeft", 2, 3)).toBe(1);
    expect(nextChoiceIndex("ArrowLeft", 0, 3)).toBe(2);
  });
  test("Home and End jump to the ends", () => {
    expect(nextChoiceIndex("Home", 2, 4)).toBe(0);
    expect(nextChoiceIndex("End", 0, 4)).toBe(3);
  });
  test("a single item stays put", () => {
    expect(nextChoiceIndex("ArrowRight", 0, 1)).toBe(0);
    expect(nextChoiceIndex("ArrowLeft", 0, 1)).toBe(0);
  });
  test("other keys are not handled (null), including vertical arrows, Tab and Enter", () => {
    for (const key of ["Tab", "Enter", " ", "ArrowDown", "ArrowUp", "a", "Escape"]) expect(nextChoiceIndex(key, 1, 3)).toBeNull();
  });
  test("no items: nothing to move to", () => {
    expect(nextChoiceIndex("ArrowRight", 0, 0)).toBeNull();
    expect(nextChoiceIndex("Home", 0, 0)).toBeNull();
  });
});

describe("tab / panel ids", () => {
  test("scheme is `${base}-tab-<id>` and `${base}-panel-<id>`", () => {
    expect(choiceTabId("sw", "a")).toBe("sw-tab-a");
    expect(choicePanelId("sw", "a")).toBe("sw-panel-a");
  });
  test("whitespace in an item id becomes an underscore", () => {
    expect(choiceTabId("sw", "a b\tc")).toBe("sw-tab-a_b_c");
    expect(choicePanelId("sw", "a b")).toBe("sw-panel-a_b");
  });
});
