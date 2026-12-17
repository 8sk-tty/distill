// Page breaks in print (ADR 0002 D-2 / D-4): the `page_break` block, `print.breakBefore` /
// `keepTogether`, the default break before sections, and the rules that keep headings and pairs
// together. The printed result in Chromium is checked by hand (PDF); here the tree is checked.
import { describe, expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { safeParseDocument, type OkBlockNode } from "@8sk-tty/distill-schema";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import longSample from "../../../samples/clean/section-print-long.json";
import { messages } from "../src/i18n/index.ts";
import { BlockBoundary } from "../src/renderer/block-boundary.tsx";
import { analyzeCapabilities } from "../src/renderer/diagnostics.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import { VERSION } from "../src/version.ts";

type Raw = Record<string, unknown>;

const md = (id: string, extra: Raw = {}) => ({
  id,
  type: "markdown",
  title: `${id} title`,
  props: { content: `${id} body` },
  ...extra,
});
const half = (id: string, extra: Raw = {}) => md(id, { layout: { colSpan: 6 }, ...extra });
const section = (id: string, children: Raw[] = [md(`${id}-body`)], extra: Raw = {}) => ({
  id,
  type: "section",
  title: id,
  children,
  ...extra,
});
const grid = (id: string, children: Raw[], extra: Raw = {}) => ({
  id,
  type: "grid",
  children,
  ...extra,
});
const stack = (id: string, children: Raw[], direction = "vertical", extra: Raw = {}) => ({
  id,
  type: "stack",
  props: { direction },
  children,
  ...extra,
});
const choice = (id: string, children: Raw[], props: Raw = {}) => ({
  id,
  type: "switch",
  props: { control: "tabs", ...props },
  children,
});
const pageBreak = (id: string, extra: Raw = {}) => ({ id, type: "page_break", ...extra });
const chart = (id: string) => ({
  id,
  type: "chart",
  title: `${id} title`,
  dataset: "d",
  props: { chartType: "bar", x: "k", series: [{ field: "v" }] },
});

const doc = (children: Raw[]) => ({
  version: "1",
  meta: { title: "t", locale: "en-US" },
  datasets: {
    d: {
      type: "inline",
      columns: [
        { key: "k", type: "string" },
        { key: "v", type: "number" },
      ],
      rows: [{ k: "a", v: 1 }],
    },
    r: { type: "ref", sourceKey: "x", columns: [{ key: "k", type: "string" }] },
  },
  root: grid("root", children),
});

const render = (children: Raw[], props: Raw = {}) =>
  renderToStaticMarkup(createElement(DistillRenderer, { document: doc(children), ...props }));
const reportScreen = (children: Raw[]) => render(children, { mode: "report" });
const print = (children: Raw[]) => render(children, { mode: "report", target: "print" });
/** What Ctrl+P on a dashboard renders: the print tree with the screen's mode. */
const printDashboard = (children: Raw[]) =>
  render(children, { mode: "dashboard", target: "print" });

/** Block id -> its break hints, for every element that has any, in document order. */
function hints(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [tag] of html.matchAll(/<[a-z][^>]*>/g)) {
    const hint = /\sdata-ds-break="([^"]*)"/.exec(tag)?.[1];
    if (hint === undefined) continue;
    out[/\sdata-distill-block="([^"]*)"/.exec(tag)?.[1] ?? "?"] = hint;
  }
  return out;
}

/** Ids of the blocks that start a new page, in document order. */
const breaks = (html: string) =>
  Object.entries(hints(html))
    .filter(([, hint]) => hint.split(" ").includes("before"))
    .map(([id]) => id);

const count = (html: string, needle: string) => html.split(needle).length - 1;
const drawn = (html: string, id: string) => html.includes(`data-distill-block="${id}"`);

describe("page_break block", () => {
  const children = [md("a"), pageBreak("pb"), md("b")];

  test("a dashboard shows nothing for it and gives it no cell", () => {
    const html = render(children);
    expect(drawn(html, "pb")).toBe(false);
    expect(html).not.toContain("data-fallback");
    expect(html).not.toContain(messages.en.pageBreak);
    expect(count(html, "grid-column:")).toBe(2);
  });

  test("on the report screen it is a labelled dashed rule", () => {
    const html = reportScreen(children);
    expect(drawn(html, "pb")).toBe(true);
    expect(html).toContain('role="separator"');
    expect(html).toContain(messages.en.pageBreak);
    expect(html).toContain("ds:border-dashed");
    expect(html).not.toContain("data-fallback");
  });

  test.each([
    ["report", print],
    ["dashboard", printDashboard],
  ])("print (%s mode) draws no rule and starts a new page at the next block", (_mode, output) => {
    const html = output(children);
    expect(drawn(html, "pb")).toBe(false);
    expect(html).not.toContain(messages.en.pageBreak);
    expect(count(html, "grid-column:")).toBe(2);
    expect(breaks(html)).toEqual(["b"]);
  });

  test("breaks next to each other collapse; a leading or trailing one does nothing", () => {
    const html = print([
      pageBreak("p0"),
      md("a"),
      pageBreak("p1"),
      pageBreak("p2"),
      md("b", { print: { breakBefore: true } }),
      pageBreak("p3"),
    ]);
    expect(breaks(html)).toEqual(["b"]);
  });

  test.each([
    ["a page_break", [pageBreak("pb"), md("b"), md("c")]],
    ["breakBefore", [md("b", { print: { breakBefore: true } }), md("c")]],
  ])("%s before a section's first block moves the section, with its heading", (_name, inside) => {
    expect(breaks(print([md("a"), section("s", inside)]))).toEqual(["s"]);
  });

  test("inside a section and inside a vertical stack it breaks where it is", () => {
    expect(breaks(print([section("s", [md("a"), pageBreak("pb"), md("b")])]))).toEqual(["b"]);
    expect(breaks(print([stack("v", [md("a"), pageBreak("pb"), md("b")])]))).toEqual(["b"]);
  });

  test("as the last child it breaks before what follows the container", () => {
    const html = print([stack("v", [md("a"), pageBreak("pb")]), md("b")]);
    expect(breaks(html)).toEqual(["b"]);
  });

  test.each([
    ["dashboard", render],
    ["print", print],
  ])("a vertical stack gets no empty wrapper for it (%s)", (_name, output) => {
    const html = output([stack("v", [md("a"), pageBreak("pb"), md("b")])]);
    expect(count(html, "min-width:0;max-width:100%")).toBe(2);
  });

  test("a dashboard container holding only page breaks takes no cell", () => {
    const html = render([stack("h", [chart("c"), stack("v", [pageBreak("pb")])], "horizontal")]);
    expect(count(html, "flex:1 1 0")).toBe(1);
  });

  test("in a horizontal stack it breaks before the row, and the screen draws nothing", () => {
    const withRow = [md("a"), stack("h", [md("b"), pageBreak("pb"), md("c")], "horizontal")];
    expect(breaks(print(withRow))).toEqual(["h"]);
    expect(drawn(reportScreen(withRow), "pb")).toBe(false);
  });

  test.each(["all", "current"])("it does nothing as a switch candidate (printAs %s)", (printAs) => {
    const withSwitch = [md("a"), choice("sw", [pageBreak("pb"), md("x"), md("y")], { printAs })];
    const html = print(withSwitch);
    expect(breaks(html)).toEqual([]);
    expect(drawn(html, "pb")).toBe(false);
    expect(drawn(html, "x")).toBe(true);
    expect(drawn(reportScreen(withSwitch), "pb")).toBe(false);
    expect(render(withSwitch)).not.toContain(">pb<");
  });

  test.each(["dashboard", "report"] as const)(
    "no unsupported_block diagnostic anywhere (%s)",
    (mode) => {
      const result = safeParseDocument(
        doc([
          pageBreak("top"),
          stack("h", [md("a"), pageBreak("in-row")], "horizontal"),
          choice("sw", [pageBreak("candidate"), md("x")]),
        ]),
        { rendererVersion: VERSION },
      );
      if (!result.success) throw new Error(JSON.stringify(result.diagnostics));
      const { diagnostics } = analyzeCapabilities(result.document, mode, new Set());
      expect(diagnostics.filter((d) => d.code === "unsupported_block")).toEqual([]);
    },
  );
});

describe("half-width blocks and page breaks", () => {
  test("a pair is kept together", () => {
    expect(hints(print([half("a"), half("b")]))).toEqual({ a: "avoid", b: "avoid" });
  });

  test("a page_break ends the pairing: the next half starts a new row on a new page", () => {
    const html = print([half("a"), pageBreak("pb"), half("b")]);
    expect(hints(html)).toEqual({ b: "before" });
    expect(html).toContain("grid-column:1 / span 1");
  });

  test("so does breakBefore on the second half", () => {
    const html = print([half("a"), half("b", { print: { breakBefore: true } })]);
    expect(hints(html)).toEqual({ b: "before" });
    expect(html).toContain("grid-column:1 / span 1");
  });

  test("a half-width page_break still ends the row", () => {
    const html = print([half("a"), pageBreak("pb", { layout: { colSpan: 6 } }), half("b")]);
    expect(hints(html)).toEqual({ b: "before" });
  });
});

describe("print.breakBefore / keepTogether", () => {
  test("each becomes a hint on the block", () => {
    const html = print([
      md("a"),
      md("k", { print: { keepTogether: true } }),
      md("b", { print: { breakBefore: true } }),
      md("both", { print: { breakBefore: true, keepTogether: true } }),
    ]);
    expect(hints(html)).toEqual({ k: "avoid", b: "before", both: "before avoid" });
  });

  test("a block shown as a fallback can start a page too", () => {
    // a valid block whose resolver is not registered
    const unresolved = { id: "t", type: "table", dataset: "r", print: { breakBefore: true } };
    const html = print([md("a"), unresolved]);
    expect(html).toContain('data-fallback="missing-resolver"');
    expect(Object.values(hints(html))).toEqual(["before"]);
  });

  test("a broken block still gets the break that falls on it", () => {
    const html = print([md("a"), pageBreak("pb"), { id: "bad", type: "nope" }]);
    expect(html).toContain("data-fallback");
    expect(Object.values(hints(html))).toEqual(["before"]);
  });

  // A row does not wrap, so a break on one of its blocks moves all of it.
  describe("in a horizontal stack", () => {
    const row = (...children: Raw[]) => stack("h", children, "horizontal");
    const breaking = md("b", { print: { breakBefore: true } });

    test("the break goes on the stack, not on the child", () => {
      expect(hints(print([md("x"), row(md("a"), breaking)]))).toEqual({ h: "before" });
    });

    test("a section that begins with the row moves with it", () => {
      const html = print([md("x"), section("s", [row(md("a"), breaking)])]);
      expect(hints(html)).toEqual({ s: "before" });
    });

    test("a row that begins the document has nothing to break from", () => {
      expect(hints(print([row(md("a"), breaking)]))).toEqual({});
    });

    test("every child of the row sits under the heading", () => {
      const html = print([section("s", [row(md("a"), chart("c"))])]);
      expect(hints(html)).toEqual({ c: "avoid" });
    });

    test.each([
      ["a block", [md("a"), md("b")]],
      ["a block, then one that prints nothing", [md("a"), stack("v", [pageBreak("pb")])]],
    ])("what follows the row is not under the heading (%s)", (_name, children) => {
      const html = print([section("s", [row(...children), chart("c")])]);
      expect(hints(html).c ?? "").not.toContain("avoid");
    });
  });

  /** A server render runs no error boundaries, so the boundary of `id` starts out failed. */
  function printWithFailing(id: string, children: Raw[]) {
    const original = BlockBoundary.getDerivedStateFromProps;
    const stub = spyOn(BlockBoundary, "getDerivedStateFromProps").mockImplementation(
      (props, state) => {
        const { node } = (props.children as ReactElement<{ node: OkBlockNode }>).props;
        return node.block.id === id ? { ...state, failed: true } : original(props, state);
      },
    );
    try {
      return print(children);
    } finally {
      stub.mockRestore();
    }
  }

  test.each([
    ["breakBefore: true", [md("a"), md("b", { print: { breakBefore: true } })], "b"],
    ["the default section break", [section("s1"), section("s2")], "s2"],
  ])("a block that throws while rendering keeps its break (%s)", (_name, children, id) => {
    const html = printWithFailing(id, children);
    expect(html).toContain('data-fallback="render-error"');
    expect(Object.values(hints(html))).toEqual(["before"]);
  });

  test.each([
    ["dashboard", render],
    ["report", reportScreen],
  ])("the %s screen has no hints", (_name, output) => {
    const html = output([
      md("a"),
      md("b", { print: { breakBefore: true, keepTogether: true } }),
      section("s"),
      section("t"),
    ]);
    expect(html).not.toContain("data-ds-break");
  });
});

describe("sections start a new page by default", () => {
  test("the second and later top-level sections; never the first one", () => {
    const html = print([md("intro"), section("s1"), section("s2"), section("s3")]);
    expect(breaks(html)).toEqual(["s2", "s3"]);
  });

  test("breakBefore: false suppresses it; true forces it on the first section", () => {
    const off = print([section("s1"), section("s2", undefined, { print: { breakBefore: false } })]);
    expect(breaks(off)).toEqual([]);
    const on = print([md("intro"), section("s1", undefined, { print: { breakBefore: true } })]);
    expect(breaks(on)).toEqual(["s1"]);
  });

  test("a nested section flows on, unless breakBefore is true", () => {
    expect(breaks(print([section("s1", [md("a"), section("inner")]), section("s2")]))).toEqual([
      "s2",
    ]);
    const forced = section("inner", undefined, { print: { breakBefore: true } });
    expect(breaks(print([section("s1", [md("a"), forced])]))).toEqual(["inner"]);
  });

  test("inside a grid or a vertical stack a section is still top level", () => {
    const html = print([section("s1"), stack("v", [section("s2")]), grid("g", [section("s3")])]);
    // the break moves the outermost block that begins there
    expect(breaks(html)).toEqual(["v", "g"]);
  });

  test("a section in a horizontal stack neither breaks nor counts", () => {
    const row = stack("h", [section("a"), section("b")], "horizontal");
    expect(breaks(print([row, section("s1"), section("s2")]))).toEqual(["s2"]);
  });

  test.each([
    ["colSpan 6", { layout: { colSpan: 6 } }, false],
    ["colSpan 8 (printed full width)", { layout: { colSpan: 8 } }, true],
    ["report.colSpan 12 over colSpan 6", { layout: { colSpan: 6, report: { colSpan: 12 } } }, true],
    [
      "report.colSpan 6 over colSpan 12",
      { layout: { colSpan: 12, report: { colSpan: 6 } } },
      false,
    ],
  ])("only a full-width section: %s", (_name, extra, expected) => {
    const html = print([section("s1"), section("s2", undefined, extra)]);
    expect(breaks(html)).toEqual(expected ? ["s2"] : []);
  });

  test("a half-width section still counts as printed", () => {
    const first = section("s1", undefined, { layout: { colSpan: 6 } });
    expect(breaks(print([first, section("s2")]))).toEqual(["s2"]);
  });

  const inHalf = (block: Raw) => ({ ...block, layout: { colSpan: 6 } });

  test.each([
    ["a half-width grid", grid("g", [section("s2")])],
    ["a vertical stack in a half cell", stack("v", [section("s2")])],
    ["a switch in a half cell", choice("sw", [section("s2"), section("s3")], { printAs: "all" })],
  ])("no default break for a section in %s", (_name, container) => {
    expect(breaks(print([section("s1"), inHalf(container)]))).toEqual([]);
  });

  test("a section in a full grid inside a full grid still starts a page", () => {
    const nested = grid("outer", [grid("inner", [section("s2")])]);
    expect(breaks(print([section("s1"), nested]))).toEqual(["outer"]);
  });

  test("a section in a half-width column still counts as printed", () => {
    const first = inHalf(grid("g", [section("s1")]));
    expect(breaks(print([first, section("s2")]))).toEqual(["s2"]);
  });

  test("breakBefore: true still breaks in a half-width column", () => {
    const forced = section("s2", undefined, { print: { breakBefore: true } });
    expect(breaks(print([section("s1"), inHalf(grid("g", [forced]))]))).toEqual(["g"]);
  });

  test("a section that prints nothing does not count", () => {
    const html = print([
      section("empty", []),
      section("only-break", [pageBreak("pb")]),
      section("excluded", undefined, { visibility: ["dashboard"] }),
      section("s1"),
      section("s2"),
    ]);
    expect(breaks(html)).toEqual(["s2"]);
  });

  test("counted in printed order: layout.report.order moves the break", () => {
    const html = print([
      section("first-written", undefined, { layout: { report: { order: 2 } } }),
      section("second-written", undefined, { layout: { report: { order: 1 } } }),
    ]);
    expect(html.indexOf('"second-written"')).toBeLessThan(html.indexOf('"first-written"'));
    expect(breaks(html)).toEqual(["first-written"]);
  });

  test("only the candidate a switch prints counts", () => {
    const sw = choice("sw", [section("a"), section("b")], { printAs: "current" });
    expect(breaks(print([section("s1"), sw]))).toEqual(["sw"]);
    const hidden = choice("sw", [section("a"), section("b")], { printAs: "hide" });
    expect(breaks(print([section("s1"), hidden, section("s2")]))).toEqual(["s2"]);
  });

  test("with printAs all, every candidate section counts", () => {
    const sw = choice("sw", [section("a"), section("b")], { printAs: "all" });
    expect(breaks(print([sw]))).toEqual(["b"]);
  });
});

describe("headings", () => {
  test.each([
    ["directly", [chart("c")]],
    ["through a nested section", [section("inner", [chart("c")])]],
  ])("a chart right after a section heading is not split from it (%s)", (_name, inside) => {
    expect(hints(print([section("s", inside)]))).toEqual({ c: "avoid" });
  });

  test("a switch candidate heading is one level below its section", () => {
    const sw = choice("sw", [stack("one", [md("x")]), stack("two", [md("y")])], {
      printAs: "all",
    });
    const html = print([section("outer", [section("inner", [sw])])]);
    expect(html).toMatch(/<h4[^>]*>one<\/h4>/);
    expect(html).toMatch(/<h4[^>]*>two<\/h4>/);
  });

  // A stack shows no title of its own, so the switch draws a heading above it.
  const headed = choice("sw", [stack("one", [chart("c")]), stack("two", [md("y")])], {
    printAs: "all",
  });

  test("a chart right after a switch candidate heading is not split from it", () => {
    expect(hints(print([headed]))).toEqual({ c: "avoid" });
  });

  test("a switch candidate heading is marked for the print stylesheet", () => {
    expect(print([headed])).toMatch(/<h3[^>]*\sdata-ds-candidate-heading[^>]*>one<\/h3>/);
  });

  test("a candidate that prints nothing does not put what follows the switch under its heading", () => {
    const sw = choice("sw", [stack("one", [md("x")]), stack("two", [pageBreak("pb")])], {
      printAs: "all",
    });
    expect(hints(print([sw, chart("c")]))).toEqual({ c: "before" });
  });
});

describe("styles/print/base.css (the break rules)", () => {
  const css = readFileSync(new URL("../src/styles/print/base.css", import.meta.url), "utf8");

  test.each([
    [/\[data-ds-break~="before"\][^{]*\{[^}]*break-before:\s*page/],
    [/\[data-ds-break~="avoid"\][^{]*\{[^}]*break-inside:\s*avoid/],
    [/\[data-ds-section-level\][^{]*\{[^}]*break-after:\s*avoid/],
    [/\[data-ds-candidate-heading\][^{]*\{[^}]*break-after:\s*avoid/],
    [/\[data-ds-block-title\][^{]*\{[^}]*break-after:\s*avoid/],
  ])("has the rule %p", (rule) => {
    expect(css).toMatch(rule);
  });

  // The headings are kept with what follows by fragmentation rules alone. A zero-space `::after` that asks for
  // N px under a heading (`height: Npx; margin-bottom: -Npx`) is a number coupled to the header's height; it
  // was the cause of three rounds of stranded headings, so none may come back.
  test("holds no px reserve under a heading or a block header", () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(rules).not.toMatch(/::after/);
    expect(rules).not.toMatch(/margin-bottom:\s*-\d+px/);
  });
});

describe("samples/clean/section-print-long.json", () => {
  const html = renderToStaticMarkup(
    createElement(DistillRenderer, { document: longSample, mode: "report", target: "print" }),
  );

  test("parses without diagnostics and shows no fallback", () => {
    const result = safeParseDocument(longSample, { rendererVersion: VERSION });
    expect(result.success && result.diagnostics).toEqual([]);
    expect(html).not.toContain("data-fallback");
  });

  test("starts a page at these blocks", () => {
    expect(breaks(html)).toEqual(["revenue", "operations", "support", "regions", "outlook"]);
  });
});

describe("a grid or vertical stack that holds only page breaks", () => {
  const outputs = [
    ["dashboard", render],
    ["report screen", reportScreen],
    ["print", print],
    ["printed dashboard", printDashboard],
  ] as const;
  const empty = stack("e", [pageBreak("pb")]);

  describe.each([
    ["a vertical stack", empty],
    ["a grid", grid("e", [pageBreak("pb")])],
    ["nested", grid("e", [stack("inner", [grid("deepest", [pageBreak("pb")])])])],
  ])("%s", (_name, container) => {
    test.each(outputs)("draws nothing (%s)", (_output, output) => {
      const html = output([md("a"), container, md("b")]);
      expect(drawn(html, "e")).toBe(false);
      expect(drawn(html, "pb")).toBe(false);
    });

    test("breaks the page where it is", () => {
      expect(breaks(print([md("a"), container, md("b")]))).toEqual(["b"]);
      expect(breaks(printDashboard([md("a"), container, md("b")]))).toEqual(["b"]);
    });
  });

  test("takes no slot in a row, so it does not narrow or zoom its neighbours", () => {
    const html = print([stack("h", [chart("c1"), chart("c2"), empty], "horizontal")]);
    expect(count(html, "flex:1 1 0")).toBe(2);
    expect(html).not.toContain("zoom:");
  });

  test("takes no grid cell, and its break still ends the half-width row", () => {
    const between = grid("e", [pageBreak("pb")], { layout: { colSpan: 6 } });
    const html = print([half("a"), between, half("b")]);
    expect(count(html, "grid-column:")).toBe(2);
    expect(hints(html)).toEqual({ b: "before" });
  });

  test.each([
    ["such a stack", [empty]],
    ["a page_break", [pageBreak("pb")]],
  ])("a section holding only %s is empty, and the break still happens", (_name, inside) => {
    const children = [md("a"), section("s", inside), md("b")];
    for (const [, output] of outputs) expect(drawn(output(children), "s")).toBe(false);
    expect(breaks(print(children))).toEqual(["b"]);
  });

  // It breaks after as many drawn siblings as are written before it; `order` moves only those.
  test.each([
    ["its own `order`", { layout: { report: { order: 0 } } }],
    ["no `order`", {}],
  ])("between reordered blocks, with %s, it breaks where it is written", (_name, extra) => {
    const later = md("a", { layout: { report: { order: 2 } } });
    const sooner = md("b", { layout: { report: { order: 1 } } });
    const children = [later, { ...empty, ...extra }, sooner];
    for (const output of [print, printDashboard]) {
      const html = output(children);
      expect(html.indexOf("b body")).toBeLessThan(html.indexOf("a body"));
      expect(breaks(html)).toEqual(["a"]);
    }
  });

  const dropped = stack("two", [pageBreak("pb")]);

  test("as a switch candidate it is dropped with its heading, and breaks there", () => {
    const candidates = [stack("one", [md("x")]), dropped, stack("three", [md("z")])];
    const html = print([choice("sw", candidates, { printAs: "all" })]);
    expect(html).not.toMatch(/>two<\/h\d>/);
    expect(count(html, 'data-ds-break="before')).toBe(1);
    const at = html.indexOf('data-ds-break="before');
    expect(at).toBeGreaterThan(html.indexOf("x body"));
    expect(at).toBeLessThan(html.search(/>three<\/h\d>/));
  });

  // The same rule as in a grid or a section: `order` moves only the candidates that are drawn.
  test("with printAs all it breaks where it is written, whatever its own `order` says", () => {
    const candidates = [
      md("a", { layout: { report: { order: 1 } } }),
      stack("two", [pageBreak("pb")], "vertical", { layout: { report: { order: 0 } } }),
      md("b", { layout: { report: { order: 2 } } }),
    ];
    for (const output of [print, printDashboard]) {
      expect(breaks(output([choice("sw", candidates, { printAs: "all" })]))).toEqual(["b"]);
    }
  });

  // A dropped candidate with an `order` takes no slot: the drawn ones are sorted among themselves,
  // and the break stays where the dropped one is written (as in a grid), the same as on screen.
  test("a dropped candidate with `order` beside ones without leaves the drawn ones in place", () => {
    const candidates = [
      stack("two", [pageBreak("pb")], "vertical", { layout: { report: { order: 1 } } }),
      md("a"),
      md("b", { layout: { report: { order: 0 } } }),
    ];
    for (const output of [print, printDashboard]) {
      const html = output([md("x"), choice("sw", candidates, { printAs: "all" }), md("z")]);
      expect(html.indexOf("a body")).toBeLessThan(html.indexOf("b body"));
      // The break comes before the first candidate that prints, so the whole switch (not "z") moves.
      expect(breaks(html)).toEqual(["sw"]);
    }
  });

  // The dashboard screen draws a nested `printAs: "hide"` switch and print does not. It keeps its
  // slot in the sort in both, so the candidates drawn in both come in the same order: the tabs on
  // the screen (`layout.dashboard.order`), the printed cells (`layout.report.order`, equal here).
  test("a nested switch hidden in print does not change the order of the others", () => {
    const order = (n: number) => ({ layout: { dashboard: { order: n }, report: { order: n } } });
    const nested = { ...choice("s", [md("s1")], { printAs: "hide" }), ...order(2) };
    const candidates = [nested, md("a"), md("b", order(1))];
    const children = [choice("sw", candidates, { printAs: "all" })];
    const tabs = [...render(children).matchAll(/role="tab"[^>]*>([^<]*)</g)].map((m) => m[1]);
    // The last tab is the one of the nested switch itself, in its own panel.
    expect(tabs).toEqual(["b title", "a title", "s", "s1 title"]);
    const html = printDashboard(children);
    expect(html.indexOf("b body")).toBeLessThan(html.indexOf("a body"));
    expect(html).not.toContain("s1 body");
  });

  test("a switch with nothing but such candidates prints only the break", () => {
    const html = print([md("a"), choice("sw", [dropped], { printAs: "all" }), md("b")]);
    expect(drawn(html, "sw")).toBe(false);
    expect(breaks(html)).toEqual(["b"]);
  });

  test.each(["current", "hide"])("with printAs %s a dropped candidate asks nothing", (printAs) => {
    const sw = choice("sw", [stack("one", [md("x")]), dropped], { printAs });
    expect(breaks(print([md("a"), sw, md("b")]))).toEqual([]);
  });
});

describe("a forced break anywhere under a horizontal stack goes before the row", () => {
  const row = (...children: Raw[]) => stack("h", children, "horizontal");
  const forced = md("f", { print: { breakBefore: true } });
  const around = () => [md("b"), pageBreak("pb"), md("c")];

  test.each([
    ["a page_break of its own", [md("a"), pageBreak("pb")]],
    ["a page_break alone in a vertical stack", [md("a"), stack("v", [pageBreak("pb")])]],
    ["a page_break between blocks of a stack", [stack("v", around()), md("a")]],
    ["breakBefore in a vertical stack", [md("a"), stack("v", [md("b"), forced])]],
    ["a page_break in a section", [md("a"), section("s", around())]],
    ["a page_break in a grid", [md("a"), grid("g", around())]],
    ["breakBefore in a nested row", [md("a"), stack("h2", [md("b"), forced], "horizontal")]],
    [
      "a page_break in the printed switch candidate",
      [md("a"), choice("sw", [stack("one", around()), md("d")], { printAs: "current" })],
    ],
    [
      "a page_break in a dropped switch candidate",
      [md("a"), choice("sw", [md("b"), stack("two", [pageBreak("pb")])], { printAs: "all" })],
    ],
  ])("%s", (_name, children) => {
    const html = print([md("x"), row(...children), md("z")]);
    expect(Object.entries(hints(html)).filter(([, hint]) => hint.includes("before"))).toEqual([
      ["h", "before"],
    ]);
  });

  test("a row that begins the document does not pass the break on", () => {
    const html = print([row(md("a"), stack("v", [pageBreak("pb")])), md("z")]);
    expect(breaks(html)).toEqual([]);
  });

  test("a row of page breaks only draws nothing and breaks where it is", () => {
    const html = print([md("a"), row(pageBreak("pb")), md("b")]);
    expect(drawn(html, "h")).toBe(false);
    expect(breaks(html)).toEqual(["b"]);
  });

  test("the report screen still draws the rule of a stack inside the row", () => {
    const html = reportScreen([row(md("a"), stack("v", [md("b"), pageBreak("pb")]))]);
    expect(drawn(html, "pb")).toBe(true);
  });

  test("a row that prints nothing leaves what follows under the heading", () => {
    const sw = choice("sw", [stack("two", [pageBreak("pb")])], { printAs: "all" });
    expect(hints(print([section("s", [row(sw), chart("c")])]))).toEqual({ c: "avoid" });
  });
});
