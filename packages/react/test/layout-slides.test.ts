// mode="slides" layout (m4.md 3.1): a 12-column grid also in the print tree, `layout.slides`
// colSpan / order over the base values, and no tier overrides (the stage is a fixed 1280 px).
import { describe, expect, test } from "bun:test";
import type { Layout } from "@8sk-tty/distill-schema";
import { holdsPageBreak, isStaticOutput, rendersNothing } from "../src/containers/switch-logic.ts";
import { editUiVisible } from "../src/edit/visibility.ts";
import { resolveLayout } from "../src/internal/resolve-layout.ts";
import { orderWithBreaks } from "../src/layout/plan.ts";
import { isFlowLayout, resolveSpan, widthFor } from "../src/layout/span.ts";
import type { Tier } from "../src/types.ts";

const LAYOUT = {
  colSpan: 12,
  dashboard: { colSpan: 3 },
  report: { colSpan: 6, order: 1 },
  narrow: { colSpan: 12, hidden: true },
  slides: { colSpan: 4, order: 2 },
} as unknown as Layout;

describe.each(["wide", "medium", "narrow", "print"] as Tier[])("slides at tier %s", (tier) => {
  test("layout.slides wins; narrow / medium overrides are not applied", () => {
    const r = resolveLayout(LAYOUT, "slides", tier);
    expect([r.span, r.order, r.hidden]).toEqual([4, 2, false]);
  });

  test("a grid span, never a report flow width", () => {
    expect(isFlowLayout("slides", tier)).toBe(false);
    expect(widthFor(LAYOUT, "slides", tier)).toEqual({ kind: "grid", span: 4 });
    expect(resolveSpan(LAYOUT, "slides", tier)).toEqual({ kind: "grid", span: 4 });
    expect(resolveSpan({ colSpan: 8 } as Layout, "slides", tier)).toEqual({
      kind: "grid",
      span: 8,
    });
  });
});

test("the flow is unchanged for the other modes", () => {
  expect(isFlowLayout("report", "wide")).toBe(true);
  expect(isFlowLayout("dashboard", "print")).toBe(true);
  expect(isFlowLayout("dashboard", "wide")).toBe(false);
});

test("a page_break draws nothing on a slide (the planner reads it from the node list)", () => {
  const node = {
    status: "ok",
    path: "root.0",
    block: { id: "p", type: "page_break" },
    children: [],
  } as unknown as Parameters<typeof rendersNothing>[0];
  expect(rendersNothing(node, "slides", false, "wide")).toBe(true);
  expect(rendersNothing(node, "slides", true, "print")).toBe(true);
});

test("editing is available on slides unless presenting (m4.md 3.5)", () => {
  const base = {
    editable: true,
    hasHandler: true,
    mode: "slides",
    target: "screen",
    presenting: false,
  } as const;
  expect(editUiVisible(base)).toBe(true);
  expect(editUiVisible({ ...base, presenting: true })).toBe(false);
  expect(editUiVisible({ ...base, target: "print" })).toBe(false);
});

const leaf = (id: string, type = "divider", props: object = {}, children: object[] = []) =>
  ({
    status: "ok",
    path: `root.${id}`,
    block: { id, type, props },
    children,
  }) as unknown as Parameters<typeof rendersNothing>[0];

describe.each(["wide", "print"] as Tier[])("page breaks for the planner at tier %s", (tier) => {
  const ids = (nodes: ReturnType<typeof orderWithBreaks>) =>
    nodes.map((n) => (n.status === "ok" ? n.block.id : n.path));

  test("a bare break keeps its place, and so does a stack that holds one", () => {
    const nodes = [leaf("a"), leaf("b", "page_break"), leaf("c")];
    expect(ids(orderWithBreaks(nodes, "slides", tier))).toEqual(["a", "b", "c"]);
    const stack = leaf("s", "stack", {}, [leaf("p", "page_break")]);
    expect(ids(orderWithBreaks([leaf("a"), stack, leaf("c")], "slides", tier))).toEqual([
      "a",
      "s",
      "c",
    ]);
  });

  test("a break inside a switch candidate does nothing", () => {
    const group = leaf("g", "grid", {}, [leaf("p", "page_break")]);
    const sw = leaf("sw", "switch", { control: "tabs", printAs: "all" }, [group]);
    expect(rendersNothing(sw, "slides", tier === "print", tier)).toBe(true);
  });
});

test("a switch on slides is never static, and printAs hide does not drop it", () => {
  expect(isStaticOutput("slides", "print")).toBe(false);
  expect(isStaticOutput("dashboard", "print")).toBe(true);
  const sw = leaf("sw", "switch", { control: "tabs", printAs: "hide" }, [leaf("a")]);
  expect(rendersNothing(sw, "slides", true, "print")).toBe(false);
  expect(rendersNothing(sw, "dashboard", true, "print")).toBe(true);
});

test("a break inside a horizontal stack is no boundary on slides (m4.md 3.1)", () => {
  const row = leaf("s", "stack", { direction: "horizontal" }, [leaf("p", "page_break")]);
  const column = leaf("c", "stack", { direction: "vertical" }, [leaf("p", "page_break")]);
  expect(holdsPageBreak(row, "slides", "wide")).toBe(false);
  expect(holdsPageBreak(column, "slides", "wide")).toBe(true);
  expect(holdsPageBreak(row, "report", "wide")).toBe(true);
});
