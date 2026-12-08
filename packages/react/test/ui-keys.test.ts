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
    expect(choiceTabId("sw", "Kpi-1")).toBe("sw-tab-Kpi-1");
  });
  test("is injective: 'a b' and 'a_b' (and '%', tabs, non-ASCII) never share an id", () => {
    const ids = ["a b", "a_b", "a%20b", "a\tb", "a b ", "a  b", "売上", "売_上", "a%", "a%25", "A", "a"];
    for (const fn of [choiceTabId, choicePanelId]) expect(new Set(ids.map((i) => fn("sw", i))).size).toBe(ids.length);
    expect(choiceTabId("sw", "a b")).toBe("sw-tab-a%20b");
    expect(choiceTabId("sw", "a_b")).toBe("sw-tab-a%5Fb");
  });
  test("an id has no whitespace", () => {
    expect(choiceTabId("sw", " a\tb\n")).not.toMatch(/\s/);
  });
});
