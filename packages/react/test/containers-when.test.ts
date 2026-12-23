// m5.md 3.2: a block hidden by `when` takes no section number, leaves no empty section, takes no page
// break and reveals nothing. Each cache of these rules answers per filter state.
import { describe, expect, test } from "bun:test";
import { safeParseDocument, type BlockNode } from "@8sk-tty/distill-schema";
import { computePrintBreaks } from "../src/containers/section-breaks.ts";
import { sectionNumbers } from "../src/containers/section-numbering.ts";
import { isSectionOpen } from "../src/containers/section-open.ts";

const WHEN = [{ filter: "f", op: "set" }];
const md = (id: string, extra: object = {}) => ({
  id,
  type: "markdown",
  props: { content: id },
  ...extra,
});
const section = (id: string, extra: object = {}) => ({
  id,
  type: "section",
  title: id,
  children: [md(`${id}-md`)],
  ...extra,
});

function parseRoot(children: object[]): BlockNode {
  const result = safeParseDocument({
    version: "1",
    meta: { title: "t" },
    filters: [{ id: "f", type: "search", bindings: [] }],
    root: { id: "root", type: "grid", children },
  });
  if (!result.success) throw new Error(JSON.stringify(result.diagnostics));
  return result.document.root;
}

const OFF = {};
const ON = { f: "x" };

test("section numbers are counted and cached per filter state", () => {
  const root = parseRoot([
    section("a", { when: WHEN }),
    // Every child hidden: the section has no heading and takes no number
    section("b", { children: [md("b-md", { when: WHEN })] }),
    section("c"),
  ]);
  const numbers = (values: Record<string, string>) =>
    [...sectionNumbers(root, "dashboard", "wide", values).values()].map((n) => n.join("."));
  expect(numbers(OFF)).toEqual(["1"]);
  expect(numbers(ON)).toEqual(["1", "2", "3"]);
  expect(numbers(OFF)).toEqual(["1"]);
});

test("page breaks follow the filter state", () => {
  const root = parseRoot([section("a"), section("b", { when: WHEN }), section("c")]);
  const selection = {};
  const before = (values: Record<string, string>) =>
    [...computePrintBreaks(root, "report", selection, values)]
      .filter(([, hint]) => hint.startsWith("before"))
      .map(([path]) => path);
  expect(before(OFF)).toHaveLength(1);
  expect(before(ON)).toHaveLength(2);
});

describe("open sections", () => {
  // In an accordion group the first drawn section that asks to be open wins
  const open = (id: string, extra: object = {}) =>
    section(id, { props: { collapsible: true, defaultOpen: true, accordionGroup: "g" }, ...extra });
  const root = parseRoot([open("a", { when: WHEN }), open("b")]);

  test("a hidden section holds no place in its group, per filter state", () => {
    const view = (values: Record<string, string>) =>
      ({ mode: "dashboard", tier: "wide", values }) as const;
    expect(isSectionOpen(root, {}, "b", view(OFF))).toBe(true);
    expect(isSectionOpen(root, {}, "b", view(ON))).toBe(false);
    expect(isSectionOpen(root, {}, "b", view(OFF))).toBe(true);
  });
});
