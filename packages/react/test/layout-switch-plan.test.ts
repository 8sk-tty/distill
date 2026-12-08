import { describe, expect, test } from "bun:test";
import { candidatesOf, planSwitch, selectedCandidate, switchRendersNothing } from "../src/containers/switch-logic.ts";
import { okNode } from "./layout-helpers.ts";

const kids = [okNode("a", { type: "chart", title: "A" }), okNode("b", { type: "grid", title: "B" }), okNode("c")];
const candidates = candidatesOf(kids);
const selected = selectedCandidate(candidates, "b", undefined);
if (!selected) throw new Error("test setup");
const plan = (props: { control: "tabs" | "select" | "segmented"; printAs?: "all" | "current" | "hide" }, isStatic: boolean, tier: "wide" | "narrow" | "print" = "wide") =>
  planSwitch({ candidates, selected, props, isStatic, tier });

describe("planSwitch: one container, keyed cells (the selected candidate keeps its key everywhere)", () => {
  test("screen: control on top, only the selected candidate, as a panel", () => {
    const p = plan({ control: "tabs" }, false);
    expect(p.top).toBe("tabs");
    expect(p.cells.map((c) => [c.candidate.id, c.panel, c.heading])).toEqual([["b", true, false]]);
    expect(plan({ control: "tabs" }, false, "narrow").top).toBe("select");
    expect(plan({ control: "select" }, false).top).toBe("select");
  });
  test("static current: the note on top, only the selected candidate", () => {
    const p = plan({ control: "tabs", printAs: "current" }, true, "print");
    expect(p.top).toBe("current");
    expect(p.cells.map((c) => [c.candidate.id, c.panel, c.heading])).toEqual([["b", false, false]]);
  });
  test("static all: every candidate; a heading only where the candidate does not show its own title", () => {
    const p = plan({ control: "tabs" }, true, "print");
    expect(p.top).toBe("none");
    // a: titled chart (own Card title) -> no heading; b: grid -> heading; c: untitled -> heading (its id)
    expect(p.cells.map((c) => [c.candidate.id, c.panel, c.heading])).toEqual([
      ["a", false, false],
      ["b", false, true],
      ["c", false, true],
    ]);
  });
  test("the selected candidate has the same node (React key = node path) in every output", () => {
    const outputs = [plan({ control: "tabs" }, false), plan({ control: "tabs", printAs: "current" }, true, "print"), plan({ control: "tabs" }, true, "print")];
    for (const p of outputs) expect(p.cells.find((c) => c.candidate.id === "b")?.candidate.node.path).toBe(selected.node.path);
  });
  test("hide renders nothing", () => {
    expect(plan({ control: "tabs", printAs: "hide" }, true, "print")).toEqual({ top: "none", cells: [] });
    expect(plan({ control: "tabs", printAs: "hide" }, false).cells.length).toBe(1);
  });
});

describe("switchRendersNothing (used by planGrid before pairing)", () => {
  const sw = (props: Record<string, unknown>, children = kids) => okNode("sw", { type: "switch", props: { control: "tabs", ...props } }, children);
  test("no visible candidates", () => {
    expect(switchRendersNothing(sw({}, []), "report", true)).toBe(true);
    expect(switchRendersNothing(sw({}, [okNode("x", { visibility: ["dashboard"] })]), "report", true)).toBe(true);
    expect(switchRendersNothing(sw({}, [okNode("x", { visibility: ["dashboard"] })]), "dashboard", false)).toBe(false);
  });
  test("printAs hide only in static output", () => {
    expect(switchRendersNothing(sw({ printAs: "hide" }), "report", true)).toBe(true);
    expect(switchRendersNothing(sw({ printAs: "hide" }), "dashboard", false)).toBe(false);
  });
  test("other blocks and invalid nodes never count as empty switches", () => {
    expect(switchRendersNothing(okNode("m"), "report", true)).toBe(false);
  });
});
