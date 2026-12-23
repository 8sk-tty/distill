// m5.md 3.2 R4 in the Renderer: a block hidden by `when` is not drawn, takes no section number, leaves no
// empty section and is in no table of contents, page break or insight ref. Server-rendered; what a
// filter change does on the page is covered by e2e/tests/when.spec.ts.
import { parseDocument } from "@8sk-tty/distill-schema";
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { resolveRefs } from "../src/blocks/insight/refs.ts";
import { DistillRenderer } from "../src/index.ts";
import type { DistillState } from "../src/types.ts";

type Raw = Record<string, unknown>;
type Mode = "dashboard" | "report";

const WHEN = [{ filter: "f", op: "set" }];
const md = (id: string, extra: Raw = {}) => ({
  id,
  type: "markdown",
  props: { content: `body-${id}` },
  ...extra,
});
const box = (type: string, id: string, children: Raw[], extra: Raw = {}) => ({
  id,
  type,
  children,
  ...extra,
});
const section = (id: string, children: Raw[], extra: Raw = {}) =>
  box("section", id, children, { title: `title-${id}`, ...extra });

const doc = (children: Raw[], extra: Raw = {}) => ({
  version: "1",
  meta: { title: "t", timezone: "UTC", generatedAt: "2026-12-01T00:00:00Z" },
  filters: [{ id: "f", type: "search", bindings: [] }],
  root: { id: "root", type: "grid", children },
  ...extra,
});

const OFF: Partial<DistillState> = { filters: {} };
const ON: Partial<DistillState> = { filters: { f: "x" } };

const render = (document: unknown, mode: Mode, props: Raw) =>
  renderToStaticMarkup(<DistillRenderer document={document} mode={mode} {...props} />);
const bodies = (html: string) => [
  ...new Set([...html.matchAll(/body-([\w-]+)/g)].map((m) => m[1])),
];
/** Section headings in document order, e.g. ["1 title-a"]. */
const headings = (html: string) =>
  [...html.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)]
    .map((m) => m[1]!.replace(/<[^>]*>/g, ""))
    .filter((text) => text.includes("title-"));

/** The same state given as `defaultState` (uncontrolled) and as `state` (controlled). */
const HOSTS: [string, (state: Partial<DistillState>) => Raw][] = [
  ["uncontrolled", (state) => ({ defaultState: state })],
  ["controlled", (state) => ({ state, onStateChange: () => {} })],
];

const sections = doc([
  section("a", [md("a1")], { when: WHEN }),
  // Every child hidden: no heading, no number
  section("b", [md("b1", { when: WHEN })]),
  section("c", [md("c1")]),
]);

describe.each(HOSTS)("%s filters", (_name, host) => {
  test.each(["dashboard", "report"] as const)("%s: hidden blocks and numbers", (mode) => {
    const off = render(sections, mode, host(OFF));
    expect(bodies(off)).toEqual(["c1"]);
    expect(headings(off).join()).not.toContain("title-b");
    expect(off).not.toContain("title-a");
    const on = render(sections, mode, host(ON));
    expect(bodies(on)).toEqual(["a1", "b1", "c1"]);
  });
});

test("section numbers close up over hidden sections", () => {
  expect(headings(render(sections, "report", { defaultState: OFF }))).toEqual(["1 title-c"]);
  expect(headings(render(sections, "report", { defaultState: ON }))).toEqual([
    "1 title-a",
    "2 title-b",
    "3 title-c",
  ]);
});

test("the table of contents lists no hidden section", () => {
  const document = doc([section("a", [md("a1")], { when: WHEN }), section("c", [md("c1")])], {
    report: { toc: true },
  });
  const toc = (state: Partial<DistillState>) => {
    const html = render(document, "report", { defaultState: state });
    const nav = html.match(/<nav[\s\S]*?<\/nav>/)?.[0] ?? "";
    return [...nav.matchAll(/title-(\w+)/g)].map((m) => m[1]);
  };
  expect(toc(OFF)).toEqual(["c"]);
  expect(toc(ON)).toEqual(["a", "c"]);
});

test("a switch whose default candidate is hidden shows the next one", () => {
  const document = doc([
    box("switch", "sw", [md("first", { when: WHEN }), md("second")], {
      props: { control: "tabs", defaultValue: "first" },
    }),
  ]);
  expect(bodies(render(document, "dashboard", { defaultState: OFF }))).toEqual(["second"]);
  expect(bodies(render(document, "dashboard", { defaultState: ON }))).toContain("first");
});

test("a horizontal stack with every child hidden leaves nothing", () => {
  const document = doc([
    box("stack", "row", [md("s1", { when: WHEN })], { props: { direction: "horizontal" } }),
    md("after"),
  ]);
  expect(render(document, "dashboard", { defaultState: OFF })).not.toContain(
    'data-ds-block-id="row"',
  );
});

test("report half-width pairs are rebuilt without the hidden block", () => {
  const half = { layout: { span: 6 } };
  const document = doc([md("x", half), md("y", { ...half, when: WHEN }), md("z", half)]);
  // Without `y`, `x` and `z` are the pair: the same page as a document that never had it
  const without = doc([md("x", half), md("z", half)]);
  // The generated ids of React count the place of the hidden block
  const markup = (value: unknown) =>
    render(value, "report", { defaultState: OFF }).replace(/_R_\w*?_-b\d+/g, "id");
  expect(markup(document)).toBe(markup(without));
});

// A dashboard insight is collapsed here, so its refs are checked in e2e/tests/when.spec.ts
test.each(HOSTS)("%s filters, report: a ref to a hidden block is plain text", (_name, host) => {
  const document = doc([
    md("target", { when: WHEN }),
    {
      id: "note",
      type: "insight",
      props: { summary: "s", refs: [{ blockId: "target", label: "the-target" }] },
    },
  ]);
  const line = (state: Partial<DistillState>) =>
    render(document, "report", host(state)).match(
      /<div[^>]*data-distill-insight-refs[\s\S]*?<\/ul>/,
    )![0];
  expect(line(OFF)).toContain("the-target");
  expect(line(OFF)).not.toContain("<button");
  expect(line(ON)).toMatch(/<button[^>]*><bdi>the-target<\/bdi>/);
});

test("`resolveRefs` gives a ref to a hidden block no target", () => {
  const { root } = parseDocument(doc([md("target", { when: WHEN })]));
  const path = (filters: DistillState["filters"]) =>
    resolveRefs({
      root,
      refs: [{ blockId: "target" }],
      mode: "dashboard",
      tier: "wide",
      target: "screen",
      switchState: {},
      filters,
    })[0]!.path;
  expect(path({})).toBeUndefined();
  expect(path({ f: "x" })).toBeDefined();
});

test("a section whose only child is a grid of hidden blocks is empty (D-4)", () => {
  const document = doc([
    section("a", [box("grid", "g", [md("g1", { when: WHEN }), md("g2", { when: WHEN })])]),
    section("c", [md("c1")]),
  ]);
  const off = render(document, "report", { defaultState: OFF });
  expect(off).not.toContain("title-a");
  expect(headings(off)).toEqual(["1 title-c"]);
  expect(headings(render(document, "report", { defaultState: ON }))).toEqual([
    "1 title-a",
    "2 title-c",
  ]);
});

test("a validation fallback ignores `when`", () => {
  const document = doc([{ id: "bad", type: "markdown", props: {}, when: WHEN }]);
  expect(render(document, "dashboard", { defaultState: OFF })).toContain("bad");
});
