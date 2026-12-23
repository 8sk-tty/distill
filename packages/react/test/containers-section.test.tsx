// The section container: heading, number, heading levels, emptiness, grid layout and nesting.
import { describe, expect, test } from "bun:test";
import { safeParseDocument, type OkBlockNode } from "@8sk-tty/distill-schema";
import { createElement, useContext } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { z } from "zod";
import narrowOverrides from "../../../samples/clean/narrow-overrides.json";
import nestedLayout from "../../../samples/clean/nested-layout.json";
import { blockHeadingLevel, sectionHeadingLevel } from "../src/containers/section-heading.ts";
import { numberSections } from "../src/containers/section-numbering.ts";
import { Section } from "../src/containers/section.tsx";
import { messages } from "../src/i18n/index.ts";
import type { RenderContextValue, SectionContext } from "../src/internal/contracts.ts";
import { SectionReactContext } from "../src/internal/section-context.ts";
import { FLOW_FULL } from "../src/layout/span.ts";
import { RenderContext } from "../src/renderer/context.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import { defineBlock } from "../src/renderer/registry-core.ts";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import { Card } from "../src/ui/index.tsx";
import { VERSION } from "../src/version.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";

type Raw = Record<string, unknown>;

const md = (id: string, extra: Raw = {}) => ({
  id,
  type: "markdown",
  title: `${id} title`,
  props: { content: `${id} body` },
  ...extra,
});
const section = (id: string, children: Raw[], extra: Raw = {}) => ({
  id,
  type: "section",
  title: id,
  children,
  ...extra,
});
const doc = (children: Raw[]) => ({
  version: "1",
  meta: { title: "t" },
  root: { id: "root", type: "grid", children },
});

const render = (document: unknown, props: Raw = {}) =>
  renderToStaticMarkup(createElement(DistillRenderer, { document, ...props }));

/** Every heading in document order, e.g. ["h2", "1 Performance review"]. */
function headings(html: string): [string, string][] {
  return [...html.matchAll(/<(h[1-6])[^>]*>(.*?)<\/\1>/g)].map((m) => [
    m[1]!,
    m[2]!.replace(/<[^>]*>/g, ""),
  ]);
}

describe("heading levels", () => {
  test("section: h2 plus one per titled section around it, up to h6", () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(sectionHeadingLevel)).toEqual([2, 3, 4, 5, 6, 6, 6]);
  });
  test("block: one below its section, h3 outside any section, up to h6", () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(blockHeadingLevel)).toEqual([3, 3, 4, 5, 6, 6, 6]);
  });
  test.each([
    [0, "h3"],
    [1, "h3"],
    [2, "h4"],
    [7, "h6"],
  ])("Card at depth %i is an %s", (depth, tag) => {
    const html = renderToStaticMarkup(
      <SectionReactContext.Provider value={{ numberPath: [], depth }}>
        <Card title="x" />
      </SectionReactContext.Provider>,
    );
    expect(headings(html)).toEqual([[tag, "x"]]);
  });
});

describe("rendering", () => {
  test("the title with its number; the blocks inside go one level down", () => {
    const html = render(doc([md("top"), section("A", [md("a"), section("B", [md("b")])])]));
    expect(headings(html)).toEqual([
      ["h3", "top title"],
      ["h2", "1 A"],
      ["h3", "a title"],
      ["h3", "1.1 B"],
      ["h4", "b title"],
    ]);
    expect(html).toContain('data-ds-section-level="1"');
    expect(html).toContain('data-ds-section-level="2"');
    expect(html).not.toContain('data-fallback="');
  });

  test("numbered: false shows the title without a number", () => {
    const html = render(doc([section("A", [md("a")], { props: { numbered: false } })]));
    expect(headings(html)[0]).toEqual(["h2", "A"]);
  });

  test("an untitled section has no heading and adds no level", () => {
    const html = render(doc([section("x", [md("a")], { title: undefined })]));
    expect(headings(html)).toEqual([["h3", "a title"]]);
  });

  test("the heading names the section element", () => {
    const html = render(doc([section("A", [md("a")])]));
    const id = /<h2 id="([^"]+)"/.exec(html)?.[1];
    expect(id).toBeDefined();
    expect(html).toContain(`<section aria-labelledby="${id}" data-ds-section-level="1"`);
  });

  test("the title is text, never HTML", () => {
    const html = render(doc([section("<b>x</b>", [md("a")])]));
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
  });

  test("children are laid out in a 12-column grid by their colSpan", () => {
    const html = render(
      doc([
        section("A", [md("a", { layout: { colSpan: 4 } }), md("b", { layout: { colSpan: 8 } })]),
      ]),
    );
    expect(html).toContain("grid-template-columns:repeat(12, minmax(0, 1fr))");
    expect(html).toContain("grid-column:span 4");
    expect(html).toContain("grid-column:span 8");
  });

  test("report flow: halves pair up inside a section", () => {
    const half = { layout: { colSpan: 6 } };
    const html = render(doc([section("A", [md("a", half), md("b", half)])]), { mode: "report" });
    expect(html).toContain("grid-template-columns:repeat(2, minmax(0, 1fr))");
    expect(html.match(/grid-column:span 1/g)).toHaveLength(2);
  });

  test("the numbers follow the mode", () => {
    const document = doc([
      section("A", [md("a")], { visibility: ["report"] }),
      section("B", [md("b")]),
    ]);
    expect(headings(render(document))[0]).toEqual(["h2", "1 B"]);
    expect(headings(render(document, { mode: "report" })).map((h) => h[1])).toContain("2 B");
  });

  test("a switch candidate section is not titled twice in print", () => {
    const html = render(
      doc([
        {
          id: "sw",
          type: "switch",
          props: { control: "tabs", printAs: "all" },
          children: [section("A", [md("a")]), section("B", [md("b")])],
        },
      ]),
      { mode: "report" },
    );
    expect(headings(html).map((h) => h[1])).toEqual(["1 A", "a title", "1 B", "b title"]);
  });
});

describe("empty sections render nothing", () => {
  test.each([
    ["no children", []],
    ["all children hidden for the mode", [md("a", { visibility: ["report"] })]],
    ["only page breaks", [{ id: "p", type: "page_break" }]],
    ["only empty sections", [section("inner", [])]],
  ])("%s", (_, children) => {
    const html = render(doc([section("EMPTY", children), section("B", [md("b")])]));
    expect(html).not.toContain("EMPTY");
    expect(html).not.toContain('data-distill-block="EMPTY"');
    expect(headings(html)[0]).toEqual(["h2", "1 B"]);
  });

  // The heading and the numbers must agree, otherwise a number is skipped.
  test("dashboard print: a section holding only a stack of page breaks gets no heading and no number", () => {
    const stack = { id: "v", type: "stack", children: [{ id: "p", type: "page_break" }] };
    const document = doc([section("A", [md("a")]), section("B", [stack]), section("C", [md("c")])]);
    const result = safeParseDocument(document, { rendererVersion: VERSION });
    if (!result.success) throw new Error("did not parse");
    const numbers = numberSections(result.document.root, "dashboard", "print");
    expect([...numbers.values()].map((n) => n.join("."))).toEqual(["1", "2"]);
    const html = render(document, { mode: "dashboard", target: "print" });
    expect(headings(html).filter(([tag]) => tag === "h2")).toEqual([
      ["h2", "1 A"],
      ["h2", "2 C"],
    ]);
  });

  /** Renders one section of a document as the frame would, with the given `childNodes`. */
  function renderSection(
    id: string,
    childNodes: (node: OkBlockNode) => OkBlockNode["children"],
    document: unknown = narrowOverrides,
    tier: "wide" | "narrow" = "narrow",
  ) {
    const result = safeParseDocument(document, { rendererVersion: VERSION });
    if (!result.success || result.document.root.status !== "ok") throw new Error("no root");
    const node = result.document.root.children.find(
      (n) => n.status === "ok" && n.block.id === id,
    ) as OkBlockNode;
    const context = {
      document: result.document,
      mode: "dashboard",
      tier,
      target: "screen",
      state: {},
    } as RenderContextValue;
    return renderToStaticMarkup(
      <RenderContext.Provider value={context}>
        <BlockEnvironmentContext.Provider
          value={{
            width: FLOW_FULL,
            scrollElement: undefined,
            messages: messages.en,
            ...ENV_V03_DEFAULTS,
          }}
        >
          <Section
            node={node}
            block={node.block as never}
            data={undefined}
            mode="dashboard"
            target="screen"
            tier={tier}
            format={undefined as never}
            reportSettled={() => {}}
            childNodes={childNodes(node)}
            renderChild={(n) => <span>{n.path}</span>}
          />
        </BlockEnvironmentContext.Provider>
      </RenderContext.Provider>,
    );
  }

  test("no heading when the childNodes it receives are all gone (tier-hidden)", () => {
    expect(renderSection("extras", () => [])).toBe("");
    const wide = renderSection("extras", (n) => n.children, narrowOverrides, "wide");
    expect(headings(wide)[0]).toEqual(["h2", "1 Extras for wide screens"]);
  });

  test("the next section keeps its number", () => {
    expect(headings(renderSection("closing", (n) => n.children))[0]).toEqual(["h2", "2 Closing"]);
  });

  // The children themselves stay; only what is inside them is hidden at the tier.
  test("no heading when everything inside its children is tier-hidden, and no number moves", () => {
    const hidden = md("x", { layout: { narrow: { hidden: true } } });
    const document = doc([
      section("A", [{ id: "g", type: "grid", children: [hidden] }]),
      section("B", [md("b")]),
    ]);
    expect(renderSection("A", (n) => n.children, document)).toBe("");
    expect(headings(renderSection("B", (n) => n.children, document))[0]).toEqual(["h2", "2 B"]);
  });
});

describe("context for the children", () => {
  test("numberPath is the nearest numbered section; depth counts the headings", () => {
    const seen: Record<string, SectionContext> = {};
    function Probe({ block }: { block: { id: string } }) {
      seen[block.id] = useContext(SectionReactContext);
      return null;
    }
    const probe = (id: string) => ({ id, type: "custom", name: "probe", props: {} });
    const definition = defineBlock({ name: "probe", props: z.object({}), component: Probe });
    // custom blocks run in the same React tree, so they can read the context in a test
    render(
      doc([
        probe("outside"),
        section("A", [
          probe("in-a"),
          section("U", [probe("in-unnumbered")], { props: { numbered: false } }),
          section("x", [probe("in-untitled")], { title: undefined }),
        ]),
      ]),
      { blocks: [definition] },
    );
    expect(seen).toEqual({
      outside: { numberPath: [], depth: 0 },
      "in-a": { numberPath: [1], depth: 1 },
      "in-unnumbered": { numberPath: [1], depth: 2 },
      "in-untitled": { numberPath: [1], depth: 1 },
    });
  });
});

describe("KPI grid title", () => {
  const kpi = {
    id: "k",
    type: "kpi_grid",
    title: "KPIs",
    props: { items: [{ label: "L", value: 1 }] },
  };

  test("h3 outside any section", () => {
    expect(headings(render(doc([kpi])))).toEqual([["h3", "KPIs"]]);
  });

  test("one level below the section around it", () => {
    const html = render(doc([section("A", [section("B", [kpi])])]));
    expect(headings(html)).toEqual([
      ["h2", "1 A"],
      ["h3", "1.1 B"],
      ["h4", "KPIs"],
    ]);
  });
});

describe("nesting", () => {
  test("6 levels of mixed containers render down to the leaf", () => {
    const stack = (id: string, children: Raw[]) => ({ id, type: "stack", children });
    const grid = (id: string, children: Raw[]) => ({ id, type: "grid", children });
    const tree = section("L1", [
      stack("L2", [section("L3", [grid("L4", [section("L5", [stack("L6", [md("leaf")])])])])]),
    ]);
    const html = render(doc([tree]));
    expect(html).toContain("leaf body");
    expect(html).not.toContain('data-fallback="');
    expect(headings(html)).toEqual([
      ["h2", "1 L1"],
      ["h3", "1.1 L3"],
      ["h4", "1.1.1 L5"],
      ["h5", "leaf title"],
    ]);
  });

  test("headings stop at h6", () => {
    let tree: Raw = md("leaf");
    for (let level = 7; level >= 1; level--) tree = section(`S${level}`, [tree]);
    expect(headings(render(doc([tree]))).map((h) => h[0])).toEqual([
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "h6",
      "h6",
      "h6",
    ]);
  });

  test.each(["dashboard", "report"])("the nested-layout sample has no fallback (%s)", (mode) => {
    expect(render(nestedLayout, { mode })).not.toContain("data-fallback");
  });
});
