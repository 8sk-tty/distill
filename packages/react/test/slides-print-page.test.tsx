// The style element the stacked print tree injects, and the page name its slides take (m4.md 3.6, ADR 0003).
// The id comes from useId(), whose prefix the host controls, so a hostile prefix goes through the component.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SlidePrintPage, useSlidePrintStyle } from "../src/slides/print/index.tsx";

function Probe() {
  return <div style={useSlidePrintStyle()} />;
}

const PREFIXES = ["", ":r0:", "«r0»", '"} body { display: none } </style><script>'];

describe("SlidePrintPage", () => {
  test.each(PREFIXES)("prefix %p: one fixed rule, and the slides name its page", (prefix) => {
    const html = renderToStaticMarkup(
      <SlidePrintPage>
        <Probe />
        <Probe />
      </SlidePrintPage>,
      { identifierPrefix: prefix },
    );
    const name = /@page (distill-slide-[A-Za-z0-9_-]+) /.exec(html)?.[1];
    expect(name).toBeDefined();
    const slide = `<div style="page:${name}"></div>`;
    expect(html).toBe(
      `<style>@page ${name} {\n  size: 1280px 720px !important;\n  margin: 0 !important;\n}\n</style>${slide}${slide}`,
    );
  });

  test("two on one page take different names", () => {
    const html = renderToStaticMarkup(
      <>
        <SlidePrintPage>
          <Probe />
        </SlidePrintPage>
        <SlidePrintPage>
          <Probe />
        </SlidePrintPage>
      </>,
    );
    const names = [...html.matchAll(/@page (\S+) /g)].map((m) => m[1]);
    expect(new Set(names).size).toBe(2);
  });

  test("a slide drawn outside it takes no page", () => {
    expect(renderToStaticMarkup(<Probe />)).toBe("<div></div>");
  });
});
