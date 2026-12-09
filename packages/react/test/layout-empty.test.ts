import { describe, expect, test } from "bun:test";
import {
  candidateLabel,
  candidatesOf,
  candidateShowsOwnTitle,
  offeredCandidates,
  rendersNothing,
  selectedCandidate,
} from "../src/containers/switch-logic.ts";
import { planGrid } from "../src/layout/plan.ts";
import { invalidNode, okNode } from "./layout-helpers.ts";

const sw = (
  id: string,
  props: Record<string, unknown>,
  children = [okNode(`${id}-a`), okNode(`${id}-b`)],
  extra: Record<string, unknown> = {},
) => okNode(id, { type: "switch", props: { control: "tabs", ...props }, ...extra }, children);
const grid = (
  id: string,
  children: ReturnType<typeof okNode>[],
  extra: Record<string, unknown> = {},
) => okNode(id, { type: "grid", ...extra }, children);
const hiddenInReport = (id: string) => okNode(id, { visibility: ["dashboard"] });
const hiddenInDashboard = (id: string) => okNode(id, { visibility: ["report"] });

describe("rendersNothing (one recursive rule for Switch and planGrid)", () => {
  test("a leaf block renders something; hidden for the mode renders nothing", () => {
    expect(rendersNothing(okNode("m"), "report", true)).toBe(false);
    expect(rendersNothing(hiddenInReport("h"), "report", true)).toBe(true);
    expect(rendersNothing(hiddenInReport("h"), "dashboard", false)).toBe(false);
  });
  test("an invalid node renders its fallback", () => {
    expect(rendersNothing(invalidNode("p", { id: "x" }), "report", true)).toBe(false);
  });
  test("a grid with no children, or only children that render nothing, renders nothing", () => {
    expect(rendersNothing(grid("g", []), "dashboard", false)).toBe(true);
    expect(
      rendersNothing(grid("g", [hiddenInReport("a"), hiddenInReport("b")]), "report", true),
    ).toBe(true);
    expect(rendersNothing(grid("g", [hiddenInReport("a"), okNode("b")]), "report", true)).toBe(
      false,
    );
    expect(
      rendersNothing(grid("g", [hiddenInReport("a"), hiddenInReport("b")]), "dashboard", false),
    ).toBe(false);
  });
  test("a switch with no children / no visible candidates renders nothing", () => {
    expect(rendersNothing(sw("s", {}, []), "dashboard", false)).toBe(true);
    expect(rendersNothing(sw("s", {}, [hiddenInReport("x")]), "report", true)).toBe(true);
    expect(rendersNothing(sw("s", {}, [hiddenInReport("x")]), "dashboard", false)).toBe(false);
  });
  test("printAs hide renders nothing only in static output", () => {
    expect(rendersNothing(sw("s", { printAs: "hide" }), "report", true)).toBe(true);
    expect(rendersNothing(sw("s", { printAs: "hide" }), "dashboard", false)).toBe(false);
  });
  test("recursive: a grid / switch around only empty things is empty (any depth)", () => {
    const emptySwitch = sw("inner", { printAs: "hide" });
    expect(rendersNothing(grid("outer", [emptySwitch]), "report", true)).toBe(true);
    expect(rendersNothing(grid("outer", [emptySwitch]), "dashboard", false)).toBe(false);
    expect(
      rendersNothing(sw("outer-sw", {}, [grid("g", [hiddenInReport("a")])]), "report", true),
    ).toBe(true);
    expect(rendersNothing(grid("a", [grid("b", [grid("c", [])])]), "dashboard", false)).toBe(true);
  });
  test("the default printAs counts only candidates that render something (6 tabs, 3 empty -> all)", () => {
    const kids = [
      ...Array.from({ length: 3 }, (_, i) => okNode(`k${i}`)),
      ...Array.from({ length: 3 }, (_, i) => hiddenInReport(`e${i}`)),
    ];
    // 3 offered -> default `all`, so the switch renders (not `hide`): it is not empty either way
    expect(rendersNothing(sw("s", {}, kids), "report", true)).toBe(false);
    expect(offeredCandidates(kids, "report", true).map((c) => c.id)).toEqual(["k0", "k1", "k2"]);
  });
});

describe("offeredCandidates: tabs / options and selection ignore candidates that render nothing", () => {
  const emptySwitch = sw("es", { printAs: "hide" });
  const emptyGrid = grid("eg", [hiddenInReport("x")]);
  const kids = [okNode("a"), emptySwitch, emptyGrid, okNode("b")];
  test("static output: only candidates that render something are offered", () => {
    expect(offeredCandidates(kids, "report", true).map((c) => c.id)).toEqual(["a", "b"]);
  });
  test("screen: an empty grid is not offered; a hide switch is (it shows its control on screen)", () => {
    const emptyOnScreen = grid("egd", [hiddenInDashboard("y")]);
    expect(
      offeredCandidates(
        [okNode("a"), emptySwitch, emptyOnScreen, okNode("b")],
        "dashboard",
        false,
      ).map((c) => c.id),
    ).toEqual(["a", "es", "b"]);
  });
  test("selection falls back when the selected candidate renders nothing (stale state)", () => {
    const list = offeredCandidates(kids, "report", true);
    expect(selectedCandidate(list, "es", undefined)?.id).toBe("a");
    expect(selectedCandidate(list, "eg", "b")?.id).toBe("b");
  });
  test("a defaultValue naming a candidate that renders nothing falls back to the first", () => {
    const list = offeredCandidates(kids, "report", true);
    expect(selectedCandidate(list, undefined, "es")?.id).toBe("a");
  });
  test("a leading empty candidate does not become the default", () => {
    const list = offeredCandidates([emptyGrid, okNode("a")], "report", true);
    expect(selectedCandidate(list, undefined, undefined)?.id).toBe("a");
  });
  test("everything empty: nothing offered, nothing selected", () => {
    const list = offeredCandidates([emptyGrid, emptySwitch], "report", true);
    expect(list).toEqual([]);
    expect(selectedCandidate(list, undefined, undefined)).toBeUndefined();
  });
});

describe("planGrid drops nested containers that render nothing before pairing", () => {
  const half = { layout: { colSpan: 6 } };
  const A = okNode("A", half);
  const C = okNode("C", half);
  const G = grid("G", [hiddenInReport("g1"), hiddenInReport("g2")], half);
  const paths = (rows: { node: { path: string } }[][]) =>
    rows.map((r) => r.map((c) => c.node.path));

  test("[half A, empty grid G, half C] in the report flow: A and C pair", () => {
    for (const tier of ["wide", "medium", "print"] as const) {
      const plan = planGrid([A, G, C], "report", tier);
      if (plan.kind !== "flow") throw new Error("expected flow");
      expect(paths(plan.rows)).toEqual([[A.path, C.path]]);
      expect(plan.cells.map((c) => c.node.path)).toEqual([A.path, C.path]);
    }
  });
  test("an empty nested grid does not shift later pairs", () => {
    const D = okNode("D", half);
    const plan = planGrid([A, G, C, D], "report", "wide");
    if (plan.kind !== "flow") throw new Error("expected flow");
    expect(paths(plan.rows)).toEqual([[A.path, C.path], [D.path]]);
  });
  test("an empty nested switch (hide) is dropped the same way", () => {
    const S = sw("S", { printAs: "hide" }, [okNode("s1"), okNode("s2")], half);
    const plan = planGrid([A, S, C], "report", "wide");
    if (plan.kind !== "flow") throw new Error("expected flow");
    expect(paths(plan.rows)).toEqual([[A.path, C.path]]);
  });
  test("a grid empty only in this mode: dropped in report, kept in the dashboard", () => {
    const report = planGrid([A, G, C], "report", "wide");
    const dash = planGrid([A, G, C], "dashboard", "wide");
    expect(report.cells.length).toBe(2);
    expect(dash.cells.length).toBe(3);
  });
  test("dashboard screen: an empty nested grid takes no cell", () => {
    const E = grid("E", [hiddenInDashboard("e1")], half);
    const plan = planGrid([A, E, C], "dashboard", "wide");
    expect(plan.cells.map((c) => c.node.path)).toEqual([A.path, C.path]);
    expect(planGrid([A, grid("F", [], half), C], "dashboard", "wide").cells.length).toBe(2);
  });
  test("recursive: a grid around only empty grids is dropped", () => {
    const nested = grid("N", [grid("N2", [])], half);
    expect(planGrid([A, nested, C], "report", "wide").cells.length).toBe(2);
  });
});

describe("candidate label with an empty title", () => {
  test("the label is the title only when it is a non-empty string (after trim), else the id", () => {
    expect(candidateLabel(okNode("x", { title: "" }))).toBe("x");
    expect(candidateLabel(okNode("x", { title: "   " }))).toBe("x");
    expect(candidateLabel(okNode("x", { title: " T " }))).toBe(" T ");
    expect(candidateLabel(invalidNode("p", { id: "x", title: "" }))).toBe("x");
    expect(candidateLabel(invalidNode("p", { title: "  " }))).toBe("p");
    expect(candidatesOf([okNode("x", { title: "" })])[0]?.label).toBe("x");
  });
  test("an empty title is not 'shown': the switch adds a heading (the id) in printAs all", () => {
    expect(candidateShowsOwnTitle(okNode("x", { type: "chart", title: "" }))).toBe(false);
    expect(candidateShowsOwnTitle(okNode("x", { type: "chart", title: "  " }))).toBe(false);
    expect(candidateShowsOwnTitle(invalidNode("p", { id: "x", title: "" }))).toBe(false);
    expect(candidateShowsOwnTitle(okNode("x", { type: "chart", title: "T" }))).toBe(true);
  });
});
