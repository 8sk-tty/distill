// The stack container: direction / gap / align, the widths it hands out, and print sizing.
import { describe, expect, test } from "bun:test";
import type { BlockNode } from "@8sk-tty/distill-schema";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Stack } from "../src/containers/stack.tsx";
import { HALF_WIDTH_PX } from "../src/internal/geometry.ts";
import { messages } from "../src/i18n/index.ts";
import type { EffectiveMode, RenderContextValue, SpanWidth } from "../src/internal/contracts.ts";
import { FLOW_FULL, FLOW_HALF, resolveSpan } from "../src/layout/span.ts";
import { RenderContext } from "../src/renderer/context.ts";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";
import type { Target, Tier } from "../src/types.ts";
import { okNode } from "./layout-helpers.ts";

const GRID_12 = resolveSpan({ colSpan: 12 }, "dashboard", "wide");
const GRID_6 = resolveSpan({ colSpan: 6 }, "dashboard", "wide");

interface Options {
  props?: Record<string, unknown>;
  width?: SpanWidth;
  tier?: Tier;
  mode?: EffectiveMode;
  target?: Target;
}

function render(childNodes: BlockNode[], options: Options = {}) {
  const { props, width = GRID_12, tier = "wide", mode = "dashboard", target = "screen" } = options;
  const widths: SpanWidth[] = [];
  const element: ReactElement = (
    <RenderContext.Provider value={{ mode, tier, target, state: {} } as RenderContextValue}>
      <BlockEnvironmentContext.Provider
        value={{ width, scrollElement: undefined, messages: messages.en, ...ENV_V03_DEFAULTS }}
      >
        <Stack
          block={{ id: "s", type: "stack", props }}
          data={undefined}
          mode={mode}
          target={target}
          tier={tier}
          format={undefined as never}
          reportSettled={() => {}}
          childNodes={childNodes}
          renderChild={(node, w) => {
            widths.push(w);
            return <span>{node.path}</span>;
          }}
        />
      </BlockEnvironmentContext.Provider>
    </RenderContext.Provider>
  );
  return { html: renderToStaticMarkup(element), widths };
}

const three = [
  okNode("a", { layout: { colSpan: 3 } }),
  okNode("b", { layout: { colSpan: 12 } }),
  okNode("c"),
];
const horizontal = { direction: "horizontal" };

describe("layout", () => {
  test("defaults: vertical, gap md, align stretch", () => {
    const { html } = render(three);
    expect(html).toContain("flex-direction:column");
    expect(html).toContain("gap:var(--ds-grid-gap)");
    expect(html).toContain("align-items:stretch");
  });

  test.each([
    ["none", "gap:0"],
    ["sm", "gap:calc(var(--ds-grid-gap) * 0.5)"],
    ["md", "gap:var(--ds-grid-gap)"],
    ["lg", "gap:calc(var(--ds-grid-gap) * 1.5)"],
  ])("gap %s", (gap, css) => {
    expect(render(three, { props: { gap } }).html).toContain(css);
  });

  test.each([
    ["start", "align-items:flex-start"],
    ["center", "align-items:center"],
    ["end", "align-items:flex-end"],
    ["stretch", "align-items:stretch"],
  ])("align %s", (align, css) => {
    expect(render(three, { props: { align } }).html).toContain(css);
  });

  test("horizontal: one row, equal widths, no wrap", () => {
    const { html } = render(three, { props: horizontal });
    expect(html).toContain("flex-direction:row");
    expect(html).toContain("flex-wrap:nowrap");
    expect(html.match(/flex:1 1 0/g)).toHaveLength(3);
  });

  test("horizontal turns vertical at the narrow tier", () => {
    const { html, widths } = render(three, { props: horizontal, tier: "narrow" });
    expect(html).toContain("flex-direction:column");
    expect(html).not.toContain("flex:1 1 0");
    expect(widths).toEqual([GRID_12, GRID_12, GRID_12]);
  });

  test("renders nothing when every child it receives renders nothing", () => {
    expect(render([]).html).toBe("");
    expect(render([okNode("e", { type: "section", title: "x" })]).html).toBe("");
  });

  test("a child that renders nothing takes no slot and no share of the width", () => {
    const { html, widths } = render([okNode("e", { type: "stack" }), three[0]!, three[1]!], {
      props: horizontal,
    });
    expect(html.match(/flex:1 1 0/g)).toHaveLength(2);
    expect(widths).toEqual([GRID_6, GRID_6]);
  });
});

describe("page_break in a horizontal stack renders nothing (ADR 0002 D-4)", () => {
  const pageBreak = okNode("pb", { type: "page_break" });
  const children = [okNode("a"), pageBreak, okNode("b")];

  test.each(["wide", "narrow"] as const)("no slot at the %s tier", (tier) => {
    const { html, widths } = render(children, { props: horizontal, tier });
    expect(html).not.toContain(pageBreak.path);
    expect(widths).toHaveLength(2);
  });

  test("it takes no share of the width", () => {
    const { widths } = render(children, { props: horizontal });
    expect(widths.map((w) => w.kind === "grid" && w.span)).toEqual([6, 6]);
  });

  test("it does not count toward print scaling", () => {
    const chart = (id: string) => okNode(id, { type: "chart" });
    const { html } = render([chart("a"), chart("b"), pageBreak], {
      props: horizontal,
      width: FLOW_FULL,
      tier: "print",
      target: "print",
    });
    expect(html).not.toContain("zoom:");
  });

  test("a stack of page breaks only renders nothing", () => {
    expect(render([pageBreak], { props: horizontal }).html).toBe("");
  });

  test.each([undefined, { direction: "vertical" }])(
    "a vertical stack draws it on the report screen (%p)",
    (props) => {
      const { html, widths } = render(children, { props, mode: "report" });
      expect(html).toContain(pageBreak.path);
      expect(widths).toHaveLength(3);
    },
  );

  test.each([
    ["a dashboard", {}],
    ["print", { mode: "report", target: "print", tier: "print" }],
  ] as const)("a vertical stack gives it no slot on %s", (_name, options) => {
    const { html, widths } = render(children, options);
    expect(html).not.toContain(pageBreak.path);
    expect(widths).toHaveLength(2);
  });
});

describe("widths handed to children (colSpan is ignored)", () => {
  test("vertical: the stack's own width", () => {
    expect(render(three, { width: GRID_6 }).widths).toEqual([GRID_6, GRID_6, GRID_6]);
    expect(render(three, { width: FLOW_HALF, mode: "report" }).widths).toEqual([
      FLOW_HALF,
      FLOW_HALF,
      FLOW_HALF,
    ]);
  });

  test.each([
    [12, 2, 6],
    [12, 3, 4],
    [12, 5, 2],
    [6, 4, 1],
    [2, 3, 1],
    [8, 1, 8],
  ])("horizontal grid: parent span %i with %i children gives %i", (parent, n, span) => {
    const width = resolveSpan({ colSpan: parent }, "dashboard", "wide");
    const children = Array.from({ length: n }, (_, i) => okNode(`c${i}`));
    const { widths } = render(children, { props: horizontal, width });
    expect(widths).toEqual(Array.from({ length: n }, () => ({ kind: "grid", span })));
  });

  test("the same object for the same input (readiness compares widths with Object.is)", () => {
    const first = render(three, { props: horizontal }).widths;
    const second = render(three, { props: horizontal }).widths;
    first.forEach((width, i) => expect(width).toBe(second[i]!));
  });

  test("horizontal flow: half for 2 or more children, the parent's width for 1", () => {
    const flow = { props: horizontal, mode: "report" as const };
    expect(render(three, { ...flow, width: FLOW_FULL }).widths).toEqual([
      FLOW_HALF,
      FLOW_HALF,
      FLOW_HALF,
    ]);
    expect(render([three[0]!], { ...flow, width: FLOW_FULL }).widths).toEqual([FLOW_FULL]);
    expect(render([three[0]!], { ...flow, width: FLOW_HALF }).widths).toEqual([FLOW_HALF]);
  });
});

describe("print: charts have only the full and half sizes", () => {
  const chart = (id: string) => okNode(id, { type: "chart" });
  const print = {
    props: horizontal,
    width: FLOW_FULL,
    tier: "print" as const,
    target: "print" as const,
  };
  const zooms = (html: string) => [...html.matchAll(/zoom:([\d.]+)/g)].map((m) => Number(m[1]));

  test("3 charts in a row are scaled to their column", () => {
    const scale = zooms(render([chart("a"), chart("b"), chart("c")], print).html);
    expect(scale).toHaveLength(3);
    for (const z of scale) expect(z * HALF_WIDTH_PX * 3 + 2 * 16).toBeLessThanOrEqual(703);
  });

  test("a chart nested in a container is scaled too; a text column is not", () => {
    const nested = okNode("g", { type: "grid" }, [chart("x")]);
    expect(zooms(render([nested, okNode("m"), okNode("n")], print).html)).toHaveLength(1);
  });

  test("2 charts on a full page fit as they are", () => {
    expect(zooms(render([chart("a"), chart("b")], print).html)).toEqual([]);
  });

  test("2 charts in a half-width stack are scaled", () => {
    expect(
      zooms(render([chart("a"), chart("b")], { ...print, width: FLOW_HALF }).html),
    ).toHaveLength(2);
  });

  test("nothing is scaled on screen", () => {
    const { html } = render([chart("a"), chart("b"), chart("c")], { props: horizontal });
    expect(zooms(html)).toEqual([]);
  });
});
