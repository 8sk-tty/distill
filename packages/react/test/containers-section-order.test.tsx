// Section numbers follow the `order` of the mode, so they ascend in the order the sections are shown.
import { describe, expect, test } from "bun:test";
import { safeParseDocument, type BlockNode } from "@8sk-tty/distill-schema";
import { renderToStaticMarkup } from "react-dom/server";
import { numberSections } from "../src/containers/section-numbering.ts";
import type { EffectiveMode } from "../src/internal/contracts.ts";
import { DistillRenderer } from "../src/index.ts";
import type { Target } from "../src/types.ts";
import { VERSION } from "../src/version.ts";

type Raw = Record<string, unknown>;

const md = (id: string) => ({ id, type: "markdown", props: { content: id } });
const section = (id: string, layout?: Raw, extra: Raw = {}) => ({
  id,
  type: "section",
  title: id,
  children: [md(`${id}-md`)],
  ...(layout ? { layout } : {}),
  ...extra,
});
const doc = (...children: Raw[]) => ({
  version: "1",
  meta: { title: "t" },
  root: { id: "root", type: "grid", children },
});

/** block id → "1.2", for the sections that have a number. */
function numbers(mode: EffectiveMode, ...children: Raw[]): Record<string, string> {
  const result = safeParseDocument(doc(...children), { rendererVersion: VERSION });
  if (!result.success) throw new Error(JSON.stringify(result.diagnostics));
  const byPath = numberSections(result.document.root, mode);
  const out: Record<string, string> = {};
  const visit = (node: BlockNode) => {
    if (node.status !== "ok") return;
    const number = byPath.get(node.path);
    if (number) out[node.block.id] = number.join(".");
    node.children.forEach(visit);
  };
  visit(result.document.root);
  return out;
}

/** The section headings in DOM order. */
const headings = (document: unknown, mode: EffectiveMode, target: Target = "screen"): string[] =>
  [
    ...renderToStaticMarkup(
      <DistillRenderer document={document} mode={mode} target={target} />,
    ).matchAll(/<h[2-6][^>]*>([^<]*)</g),
  ].map((m) => m[1] ?? "");

describe("section numbers follow the mode's `order`", () => {
  test.each([
    ["report", "dashboard"],
    ["dashboard", "report"],
  ] as const)("`%s.order` renumbers that mode only", (mode, other) => {
    const children = [
      section("a", { [mode]: { order: 2 } }),
      section("b", { [mode]: { order: 1 } }),
    ];
    expect(numbers(mode, ...children)).toEqual({ b: "1", a: "2" });
    expect(numbers(other, ...children)).toEqual({ a: "1", b: "2" });
  });

  test.each(["narrow", "medium"] as const)("`%s.order` renumbers nothing", (tier) => {
    const children = [
      section("a", { [tier]: { order: 2 } }),
      section("b", { [tier]: { order: 1 } }),
    ];
    expect(numbers("dashboard", ...children)).toEqual({ a: "1", b: "2" });
    expect(numbers("report", ...children)).toEqual({ a: "1", b: "2" });
  });

  test("a pair of half sections inside a section body follows `order`", () => {
    const parent = section("p", undefined, {
      children: [
        section("left", { colSpan: 6, report: { order: 2 } }),
        section("right", { colSpan: 6, report: { order: 1 } }),
      ],
    });
    expect(numbers("report", parent)).toEqual({ p: "1", right: "1.1", left: "1.2" });
  });

  test("stack children keep document order", () => {
    const stack = {
      id: "s",
      type: "stack",
      children: [section("a", { report: { order: 2 } }), section("b", { report: { order: 1 } })],
    };
    expect(numbers("report", stack)).toEqual({ a: "1", b: "2" });
  });

  // `hidden` sits between the ordered sections and is not shown. Sorting it along with them would put
  // `a` before the unordered `plain`.
  test.each([
    ["report", "dashboard"],
    ["dashboard", "report"],
  ] as const)("on a %s screen the numbers ascend in DOM order", (mode, other) => {
    const document = doc(
      section("a", { [mode]: { order: 2 } }),
      section("hidden", { [mode]: { order: 9 } }, { visibility: [other] }),
      section("plain"),
      section("b", { [mode]: { order: 1 } }),
    );
    expect(headings(document, mode)).toEqual(["1 b", "2 plain", "3 a"]);
  });

  // Existing behaviour, pinned: a dashboard printed with `target="print"` is laid out with
  // `report.order` but numbered for its mode, so with two different orders the numbers do not ascend.
  test("a dashboard in print: report layout, dashboard numbers", () => {
    const document = doc(
      section("a", { report: { order: 1 }, dashboard: { order: 2 } }),
      section("b", { report: { order: 2 }, dashboard: { order: 1 } }),
    );
    expect(headings(document, "dashboard", "print")).toEqual(["2 a", "1 b"]);
  });
});
