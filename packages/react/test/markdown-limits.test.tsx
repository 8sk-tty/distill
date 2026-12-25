// m9.md 3.5: markdown that is too long, too deeply nested or breaks the parser is drawn as plain text
// (whole, line breaks kept), reported once per block as `markdown_too_complex`, and never stops SSR.
// The DOM half mounts the Renderer on fake-dom.ts; a real browser: e2e/tests/m9-markdown.spec.ts.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { MarkdownContent, type MarkdownVariant } from "../src/blocks/markdown/index.tsx";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import type { DistillErrorEvent } from "../src/types.ts";
import { tick } from "./data-helpers.ts";
import { FakeElement, installFakeDom, type FakeDom } from "./fake-dom.ts";

const fill = (unit: string, length: number) =>
  unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
const quotes = (n: number) => `${"> ".repeat(n)}deep`;
/** A table of `cols` columns whose `rows` body rows have one cell each. The parser fills the rest. */
const table = (cols: number, rows: number) =>
  `${"a|".repeat(cols)}\n${"-|".repeat(cols)}\n${"a\n".repeat(rows)}`;
/** `count` links to one address of `size` characters. */
const references = (size: number, count: number) =>
  `[a]: ${"https://a.b/".padEnd(size, "z")}\n\n${"[a] ".repeat(count)}`;

/** Every input is drawn as plain text: over the length limit, nested too deep, or breaking the parser. */
const PLAIN: [name: string, source: string][] = [
  ["20,001 code points", `**b** ${"a".repeat(19_995)}`],
  ["depth 101", quotes(99)],
  ["`> ` x 10,000", "> ".repeat(10_000)],
  ["`- ` x 1,500", `${"- ".repeat(1_500)}deep`],
  ["two tables of 100 x 51 cells", `${table(100, 50)}\n${table(100, 50)}`],
  ["an address of 1,001 characters linked 1,000 times", references(1_001, 1_000)],
  ["`*a_ ` to 100,000", fill("*a_ ", 100_000)],
  ["`**a` to 100,000", fill("**a", 100_000)],
  ["`~~a` to 100,000", fill("~~a", 100_000)],
  ["`](` to 100,000", fill("](", 100_000)],
  ["`[a][` to 100,000", fill("[a][", 100_000)],
];

const unescape = (html: string) =>
  html
    .replaceAll("&gt;", ">")
    .replaceAll("&lt;", "<")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&");
const text = (html: string) => unescape(html.replace(/<!-- -->|<[^>]*>/g, ""));
const ssr = (content: string, variant?: MarkdownVariant) =>
  renderToString(<MarkdownContent content={content} {...(variant ? { variant } : {})} />);

describe("MarkdownContent limits (SSR)", () => {
  test.each(PLAIN)("%s: the whole source as plain text", (_name, source) => {
    const html = ssr(source);
    expect(text(html)).toBe(source);
    expect(html).toContain("ds:whitespace-pre-wrap");
  });

  test("20,000 code points are still formatted, counted as code points", () => {
    expect(ssr(`**b** ${"a".repeat(19_994)}`)).toContain("<strong");
    // 20,000 code points in 39,994 UTF-16 units.
    expect(ssr(`**b** ${"😀".repeat(19_994)}`)).toContain("<strong");
    expect(ssr(`**b** ${"😀".repeat(19_995)}`)).not.toContain("<strong");
  });

  test("depth 100 is still formatted", () => {
    expect(ssr(quotes(98))).toContain("<blockquote");
    expect(ssr(quotes(99))).not.toContain("<blockquote");
  });

  test("10,000 table cells and 1,000,000 characters of repeated addresses are still formatted", () => {
    expect(ssr(table(100, 99))).toContain("<table");
    expect(ssr(references(1_000, 1_000))).toContain("<a ");
  });

  test.each(["block", "headingsAsParagraph", "headingsAsBold", "inlineOnly"] as const)(
    "%s: line breaks are kept and nothing is HTML",
    (variant) => {
      const source = `<img src=x>\n\n${quotes(200)}\nlast`;
      const html = ssr(source, variant);
      expect(html).not.toContain("<img");
      expect(text(html)).toBe(source);
    },
  );
});

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;
const roots: Root[] = [];

const LAYOUT: PropertyDescriptorMap = {
  children: {
    configurable: true,
    get(this: FakeElement) {
      return this.childNodes.filter((c) => c instanceof FakeElement);
    },
  },
  offsetWidth: {
    configurable: true,
    get(this: FakeElement) {
      return this.box.width;
    },
  },
  getClientRects: { configurable: true, value: () => [] },
  contains: {
    configurable: true,
    value(this: FakeElement, other: unknown): boolean {
      return find(this, (e) => e === other) !== undefined;
    },
  },
  focus: { configurable: true, value: () => {} },
};

const documentOf = (children: object[]) => ({
  version: "1",
  meta: { title: "Markdown", locale: "en-US" },
  datasets: {},
  root: { id: "root", type: "grid", children },
});
const markdown = (id: string, content: string) => ({ id, type: "markdown", props: { content } });

async function mount(document: object, mode: "dashboard" | "report" | "slides" = "dashboard") {
  const events: DistillErrorEvent[] = [];
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  await act(async () => {
    root.render(
      <DistillRenderer document={document} mode={mode} onError={(event) => events.push(event)} />,
    );
    await tick(32);
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    await tick(32);
  });
  const reported = () =>
    events
      .flatMap((e) => (e.kind === "diagnostics" ? e.diagnostics : []))
      .filter((d) => d.code === "markdown_too_complex")
      .map((d) => d.blockId);
  return { element, reported };
}

function find(element: FakeElement, wanted: (e: FakeElement) => boolean): FakeElement | undefined {
  if (wanted(element)) return element;
  for (const child of element.childNodes) {
    const found = child instanceof FakeElement ? find(child, wanted) : undefined;
    if (found) return found;
  }
  return undefined;
}

describe("MarkdownContent limits (Renderer, DOM)", () => {
  beforeAll(async () => {
    dom = installFakeDom();
    Object.defineProperties(FakeElement.prototype, LAYOUT);
    Object.assign(globalThis.ResizeObserver.prototype, { unobserve() {} });
    Object.assign(globalThis, { CSS: { escape: (s: string) => s } });
    createRoot = (await import("react-dom/client")).createRoot;
  });
  afterAll(() => {
    for (const key of Object.keys(LAYOUT)) Reflect.deleteProperty(FakeElement.prototype, key);
    Reflect.deleteProperty(globalThis, "CSS");
    dom.restore();
  });
  afterEach(() => {
    for (const root of roots.splice(0)) act(() => root.unmount());
  });

  test("every hostile input is shown whole and reported once for its block", async () => {
    const { element, reported } = await mount(
      documentOf([
        ...PLAIN.map(([, source], i) => markdown(`m${i}`, source)),
        markdown("ok", "**fine**"),
      ]),
    );
    for (const [, source] of PLAIN) expect(element.textContent).toContain(source);
    expect([...reported()].sort()).toEqual(PLAIN.map((_, i) => `m${i}`).sort());
  });

  test("an insight with several texts too complex is one diagnostic; a callout reports too", async () => {
    const deep = quotes(200);
    const { reported } = await mount(
      documentOf([
        {
          id: "ins",
          type: "insight",
          props: {
            summary: deep,
            format: "markdown",
            highlights: [{ text: deep }],
            concerns: [{ text: deep }],
          },
        },
        { id: "call", type: "callout", props: { tone: "info", body: deep, format: "markdown" } },
      ]),
      "report",
    );
    expect([...reported()].sort()).toEqual(["call", "ins"]);
  });

  // The slide draws the summary only: the highlights are drawn by the speaker notes panel.
  test.each([
    ["a plain summary", "fine", []],
    ["a summary too complex as well", quotes(200), ["ins"]],
  ])("the speaker notes report an insight once: %s", async (_name, summary, before) => {
    const insight = {
      id: "ins",
      type: "insight",
      props: { summary, format: "markdown", highlights: [{ text: quotes(201) }] },
    };
    const { element, reported } = await mount(documentOf([insight]), "slides");
    expect(reported()).toEqual(before);
    const toggle = find(element, (e) => e.getAttribute("data-distill-slides-toggle") === "notes")!;
    const key = Object.keys(toggle).find((k) => k.startsWith("__reactProps"))!;
    await act(async () => {
      (toggle as unknown as Record<string, { onClick(): void }>)[key]!.onClick();
      await tick(32);
    });
    expect(element.textContent).toContain(quotes(201));
    expect(reported()).toEqual(["ins"]);
  });

  test("the Renderer does not throw in SSR", () => {
    const html = renderToString(
      <DistillRenderer
        document={documentOf(PLAIN.map(([, source], i) => markdown(`m${i}`, source)))}
      />,
    );
    expect(html).toContain("deep");
  });
});
