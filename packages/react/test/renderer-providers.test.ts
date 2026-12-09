// Provider order and the print copy, checked by server rendering with two seams swapped for probes.
// The data layer's DataProvider reads the locale from the render context (useRenderContext), so it
// must be rendered INSIDE RenderContext.Provider. mock.module is restored in afterAll.
import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, useContext, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RenderContext } from "../src/renderer/context.ts";
import type { DistillRendererProps } from "../src/types.ts";

const SAMPLES = join(import.meta.dirname, "../../../samples");
const sample = (name: string) => JSON.parse(readFileSync(join(SAMPLES, `${name}.json`), "utf8"));

const dataPath = "../src/data/index.tsx";
const seamsPath = "../src/print/pipeline/seams.ts";
const realData = { ...(await import(dataPath)) };
const realSeams = { ...(await import(seamsPath)) };

let html: (props: Partial<DistillRendererProps> & { document: unknown }) => string;

beforeAll(async () => {
  mock.module(dataPath, () => ({
    ...realData,
    // Reads what the real DataProvider reads; writes it into the markup.
    DataProvider: ({ children }: { children: ReactNode }) => {
      const ctx = useContext(RenderContext);
      return createElement(
        "div",
        { "data-probe-locale": ctx ? ctx.formatters.locale : "none" },
        children,
      );
    },
  }));
  mock.module(seamsPath, () => ({
    ...realSeams,
    // The print pipeline mounts the print copy while it runs; here it is always mounted.
    usePrintPipeline: (opts: { renderPrintTree(): ReactNode }) => ({
      print: async () => {},
      portal: opts.renderPrintTree(),
    }),
  }));
  const { DistillRenderer } = await import("../src/renderer/distill-renderer.tsx");
  html = (props) => renderToStaticMarkup(createElement(DistillRenderer, props));
});

afterAll(() => {
  mock.module(dataPath, () => realData);
  mock.module(seamsPath, () => realSeams);
});

const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe("provider order", () => {
  test("a component inside DataProvider can read the render context (the locale reaches the data layer)", () => {
    expect(html({ document: sample("clean/kpi-dashboard"), locale: "ja" })).toContain(
      'data-probe-locale="ja"',
    );
    expect(html({ document: sample("clean/kpi-dashboard"), locale: "en" })).toContain(
      'data-probe-locale="en"',
    );
  });
  test("a document that cannot be read renders without a render context (the data layer falls back)", () => {
    const out = html({ document: "not a document" });
    expect(out).toContain('data-probe-locale="none"');
    expect(out).toContain("data-fallback");
  });
});

describe("the print copy shares the body of the root", () => {
  test("it is mounted in its own element and shows the same frames", () => {
    const out = html({ document: sample("clean/kpi-dashboard") });
    expect(count(out, /data-distill-print-copy/g)).toBe(1);
    // the root frame is rendered twice: on screen and in the copy
    expect(count(out, /data-distill-block="root"/g)).toBe(2);
  });
  test("the minRenderer banner is shown in the copy too", () => {
    const out = html({ document: sample("compat/min-renderer-too-new") });
    expect(count(out, /data-tone="warning"/g)).toBe(2);
    const copy = out.slice(out.indexOf("data-distill-print-copy"));
    expect(count(copy, /data-tone="warning"/g)).toBe(1);
  });
  test("the host className reaches the screen root only: the copy root is `ds-root` alone", () => {
    // A host's screen classes (`print:hidden`, a fixed height, `fixed inset-0`) would blank or clip the PDF.
    const copyTag = (out: string) =>
      out.slice(
        out.lastIndexOf("<div", out.indexOf("data-distill-print-copy")),
        out.indexOf(">", out.indexOf("data-distill-print-copy")),
      );
    const withClass = html({
      document: sample("clean/kpi-dashboard"),
      className: "mine print:hidden",
    });
    expect(copyTag(withClass)).toContain('class="ds-root"');
    expect(copyTag(withClass)).not.toContain("mine");
    expect(withClass).toContain('class="ds-root mine print:hidden"'); // the screen root keeps it
    expect(copyTag(html({ document: sample("clean/kpi-dashboard") }))).toContain('class="ds-root"');
  });
  test("a document that fits has no banner in either tree", () => {
    expect(html({ document: sample("clean/kpi-dashboard") })).not.toContain('data-tone="warning"');
  });
});
