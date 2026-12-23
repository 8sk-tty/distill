// Server-render smoke checks of the composition root (react-dom/server: no DOM simulation, no effects).
import { withoutScatter } from "./helpers/undrawn-scatter.ts";
import { describe, expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as filterState from "../src/internal/filter-state.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import type { DistillRendererProps } from "../src/types.ts";

const SAMPLES = join(import.meta.dirname, "../../../samples");
const sample = (name: string) => JSON.parse(readFileSync(join(SAMPLES, `${name}.json`), "utf8"));
const html = (props: Partial<DistillRendererProps> & { document: unknown }) =>
  renderToStaticMarkup(createElement(DistillRenderer, props));
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe("root element", () => {
  test("attributes, class, container-type and theme", () => {
    const out = html({
      document: sample("clean/kpi-dashboard"),
      mode: "report",
      theme: "shadcn",
      className: "mine",
    });
    expect(out).toContain("data-distill-root");
    expect(out).toContain('data-distill-mode="report"');
    expect(out).toContain('data-distill-target="screen"');
    expect(out).toContain('data-distill-tier="wide"');
    expect(out).toContain('data-ds-theme="shadcn"');
    expect(out).toContain('class="ds-root mine"');
    expect(out).toContain("container-type:inline-size");
  });
  test('target="print": tier print and no container-type', () => {
    const out = html({ document: sample("clean/kpi-dashboard"), target: "print" });
    expect(out).toContain('data-distill-target="print"');
    expect(out).toContain('data-distill-tier="print"');
    expect(out).not.toContain("container-type");
  });
  test('mode "slides" is rendered as slides', () => {
    expect(html({ document: sample("clean/kpi-dashboard"), mode: "slides" })).toContain(
      'data-distill-mode="slides"',
    );
  });
  test("the print copy is not mounted eagerly", () => {
    expect(html({ document: sample("clean/kpi-dashboard") })).not.toContain(
      "data-distill-print-copy",
    );
  });
});

describe("banner and fallbacks", () => {
  test("minRenderer too new: a banner with the version, the document still renders", () => {
    const out = html({ document: sample("compat/min-renderer-too-new") });
    expect(out).toContain('data-tone="warning"');
    expect(out).toContain("9.0.0");
    expect(out).toContain("data-distill-block");
  });
  test("no banner for a document that fits", () => {
    expect(html({ document: sample("clean/kpi-dashboard") })).not.toContain('data-tone="warning"');
  });
  test("an unknown block: one invalid fallback, siblings survive", () => {
    const out = html({ document: sample("compat/unknown-block") });
    expect(count(out, /data-fallback="invalid"/g)).toBe(1);
    expect(count(out, /data-distill-block="/g)).toBeGreaterThanOrEqual(3); // root + two siblings
  });
  test("an unknown root: exactly one fallback for the document", () => {
    const out = html({ document: sample("compat/unknown-root") });
    expect(count(out, /data-fallback=/g)).toBe(1);
    expect(out).toContain('data-fallback="invalid"');
  });
  test("a document that cannot be read: one fallback in the root", () => {
    const out = html({ document: "not a document" });
    expect(count(out, /data-fallback=/g)).toBe(1);
    expect(out).toContain("data-distill-root");
  });
  test("reserved chart type: that block falls back as unsupported, the sibling renders", () =>
    withoutScatter(() => {
      // pie is drawn since M3: the same document with a reserved type (scatter)
      const document = sample("clean/pie-chart");
      document.root.children[0].props.chartType = "scatter";
      // a scatter chart reads number columns (since M4 the parser checks it)
      document.root.children[0].props.x = "sales";
      document.root.children[0].props.series = [{ field: "new" }];
      const out = html({ document });
      expect(out).toContain('data-fallback="unsupported"');
      expect(out).toContain('data-distill-block="after"');
    }));
  test("url dataset: without allowedUrls the table shows the error fallback", () => {
    // the sample keeps the old shape, without `columns`, which the parser rejects
    const document = sample("reserved/url-dataset");
    document.datasets.remote.columns = [{ key: "name", type: "string" }];
    expect(html({ document })).toContain('data-fallback="data-error"');
  });
  test("a ref table without a resolver falls back as missing-resolver; with one it does not", () => {
    expect(html({ document: sample("clean/ref-table") })).toContain(
      'data-fallback="missing-resolver"',
    );
    const withResolver = html({
      document: sample("clean/ref-table"),
      resolvers: { orders: async () => ({ rows: [], total: 0 }) },
    });
    expect(withResolver).not.toContain("missing-resolver");
  });
});

describe("hidden blocks (R3)", () => {
  const doc = {
    version: "1",
    meta: { title: "t" },
    root: {
      id: "root",
      type: "grid",
      children: [
        { id: "dash-only", type: "markdown", props: { content: "a" }, visibility: ["dashboard"] },
        { id: "report-only", type: "markdown", props: { content: "b" }, visibility: ["report"] },
        { id: "both", type: "markdown", props: { content: "c" } },
      ],
    },
  };
  test("a block hidden for the mode is not mounted", () => {
    const dash = html({ document: doc, mode: "dashboard" });
    expect(dash).toContain('data-distill-block="dash-only"');
    expect(dash).not.toContain('data-distill-block="report-only"');
    const rep = html({ document: doc, mode: "report" });
    expect(rep).toContain('data-distill-block="report-only"');
    expect(rep).not.toContain('data-distill-block="dash-only"');
  });
  test("a hidden root mounts nothing", () => {
    const out = html({
      document: { ...doc, root: { ...doc.root, visibility: ["report"] } },
      mode: "dashboard",
    });
    expect(out).not.toContain("data-distill-block");
  });
});

describe("custom blocks", () => {
  test("an unregistered custom block is an invalid fallback; the document survives", () => {
    const out = html({
      document: {
        version: "1",
        meta: { title: "t" },
        root: {
          id: "root",
          type: "grid",
          children: [{ id: "c", type: "custom", name: "funnel", props: {} }],
        },
      },
    });
    expect(out).toContain("data-fallback");
  });
});

describe("filter state during render", () => {
  // A server render never commits, like a render that React throws away.
  test("a render that is not committed writes nothing to the filter holder", () => {
    const create = filterState.createFilterHolder;
    let holders = 0;
    const writes: string[] = [];
    const spy = spyOn(filterState, "createFilterHolder").mockImplementation((defaults) => {
      const holder = create(defaults);
      holders++;
      return {
        ...holder,
        sync: (...args) => {
          writes.push("sync");
          holder.sync(...args);
        },
      };
    });
    try {
      const document = sample("clean/kpi-dashboard");
      html({ document });
      html({ document, state: { switch: {}, sort: {}, filters: { q: "a" } } });
    } finally {
      spy.mockRestore();
    }
    expect(holders).toBe(2);
    expect(writes).toEqual([]);
  });
});

describe("A-7: a block that fell back keeps its DOM id (an insight ref may point at it)", () => {
  const withRef = {
    version: "1",
    meta: { title: "t" },
    root: {
      id: "root",
      type: "grid",
      children: [
        {
          id: "ins",
          type: "insight",
          props: { summary: "s", highlights: [], concerns: [], refs: [{ blockId: "bad" }] },
        },
        { id: "bad", type: "futureBlock", props: {} },
      ],
    },
  };
  // The wrapper (BreakTarget) is the element that directly holds the fallback.
  const wrapperId = (out: string) =>
    /<div id="([^"]+)"[^>]*><div role="note" data-fallback="invalid" data-block-id="bad"/.exec(
      out,
    )?.[1];

  test("on screen the fallback's wrapper has an id, and no other element shares it", () => {
    const out = html({ document: withRef });
    const id = wrapperId(out);
    expect(id).toBeDefined();
    expect(count(out, new RegExp(`id="${id}"`, "g"))).toBe(1);
  });
  test("the print tree writes no DOM id", () => {
    const out = html({ document: withRef, target: "print" });
    expect(out).toContain('data-fallback="invalid"');
    expect(wrapperId(out)).toBeUndefined();
    expect(out).not.toMatch(/<div id=/);
  });
});
