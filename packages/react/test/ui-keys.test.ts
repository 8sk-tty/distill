import { describe, expect, test } from "bun:test";
import {
  choiceListId,
  choicePanelId,
  choiceTabId,
  nextChoiceIndex,
} from "../src/ui/choice-keys.ts";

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
    for (const key of ["Tab", "Enter", " ", "ArrowDown", "ArrowUp", "a", "Escape"])
      expect(nextChoiceIndex(key, 1, 3)).toBeNull();
  });
  test("no items: nothing to move to", () => {
    expect(nextChoiceIndex("ArrowRight", 0, 0)).toBeNull();
    expect(nextChoiceIndex("Home", 0, 0)).toBeNull();
  });
});

describe("tab / panel ids", () => {
  test("scheme is esc(base)_tab_esc(id), esc(base)_panel_esc(id), and the list id esc(base)", () => {
    expect(choiceListId("sw")).toBe("sw");
    expect(choiceTabId("sw", "a")).toBe("sw_tab_a");
    expect(choicePanelId("sw", "a")).toBe("sw_panel_a");
    expect(choiceTabId("sw", "Kpi-1")).toBe("sw_tab_Kpi-1");
  });
  test("is injective: 'a b' and 'a_b' (and '%', tabs, non-ASCII) never share an id", () => {
    const ids = [
      "a b",
      "a_b",
      "a%20b",
      "a\tb",
      "a b ",
      "a  b",
      "売上",
      "売_上",
      "a%",
      "a%25",
      "A",
      "a",
    ];
    for (const fn of [choiceTabId, choicePanelId])
      expect(new Set(ids.map((i) => fn("sw", i))).size).toBe(ids.length);
    expect(choiceTabId("sw", "a b")).toBe("sw_tab_a%20b");
    expect(choiceTabId("sw", "a_b")).toBe("sw_tab_a%5Fb");
  });
  test("a base with spaces is escaped; bases and items cannot forge the separator", () => {
    expect(choiceListId("sales overview")).toBe("sales%20overview");
    expect(choiceTabId("sales overview", "q 1")).toBe("sales%20overview_tab_q%201");
    // ('a', 'b-tab-c') vs ('a-tab-b', 'c') used to give the same id
    expect(choiceTabId("a", "b-tab-c")).not.toBe(choiceTabId("a-tab-b", "c"));
    expect(choicePanelId("a", "b-panel-c")).not.toBe(choicePanelId("a-panel-b", "c"));
    expect(choiceTabId("a_tab", "b")).not.toBe(choiceTabId("a", "tab_b"));
    // list, tab and panel ids of the same pair are all distinct
    expect(new Set([choiceListId("a"), choiceTabId("a", "x"), choicePanelId("a", "x")]).size).toBe(
      3,
    );
  });
  test("an id has no whitespace", () => {
    expect(choiceTabId(" s w\t", " a\tb\n")).not.toMatch(/\s/);
  });
});
