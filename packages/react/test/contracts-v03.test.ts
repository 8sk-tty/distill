/**
 * The v0.3 seams (M3 C2a): names, signatures and defaults that the later M3 tasks build on.
 * A change here is a change to a frozen contract; see `internal/contracts.ts`.
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument } from "@8sk-tty/distill-schema";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownContent } from "../src/blocks/markdown/index.tsx";
import { ATTR, LEAF_BLOCK_TYPES, isLeafBlockType } from "../src/internal/contracts.ts";
import { cssSafeIdPrefix, createBlockDomIds } from "../src/internal/block-dom-id.ts";
import { RTL_LANGUAGES } from "../src/internal/constants.ts";
import { resolveLayout } from "../src/internal/resolve-layout.ts";
import { FrameShell } from "../src/renderer/block-frame.tsx";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import { isUndrawnType } from "../src/renderer/registry-pending.ts";
import { createRegistry } from "../src/renderer/registry.ts";
import { resolveDir, rootAttributes } from "../src/renderer/root.ts";
import { Bdi } from "../src/ui/bdi.tsx";
import { ReviewBadge } from "../src/ui/review-badge.tsx";
import { messages } from "../src/i18n/index.ts";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";

const html = (element: ReactElement) => renderToStaticMarkup(element);

describe("leaf block types", () => {
  test("callout, image and divider are leaves with a registered component", () => {
    const registry = createRegistry();
    for (const type of ["callout", "image", "divider"] as const) {
      expect(isLeafBlockType(type)).toBe(true);
      expect(LEAF_BLOCK_TYPES[type]).toBe(true);
      expect(registry.leaves[type]?.component).toBeFunction();
      // registered, so not one of the stubs that stand in for a block nobody drew yet
      expect(isUndrawnType(type)).toBe(false);
    }
  });

  test("every leaf type has a registry entry", () => {
    const registry = createRegistry();
    for (const type of Object.keys(LEAF_BLOCK_TYPES)) {
      expect(Object.hasOwn(registry.leaves, type)).toBe(true);
    }
  });

  test("a placeholder shows the unsupported fallback and nothing else", () => {
    const registry = createRegistry();
    const env = {
      width: { kind: "flow", width: "full" },
      scrollElement: null,
      messages: messages.en,
      ...ENV_V03_DEFAULTS,
    } as const;
    for (const type of ["callout", "image", "divider"] as const) {
      const Component = registry.leaves[type]!.component;
      const out = html(
        createElement(
          BlockEnvironmentContext.Provider,
          { value: env },
          createElement(Component, {
            block: { id: `b-${type}`, type, props: {} },
            data: undefined,
            mode: "dashboard",
            target: "screen",
            tier: "wide",
            format: undefined,
            reportSettled: () => {},
          } as never),
        ),
      );
      expect(out).toContain("data-fallback");
      expect(out).toContain(messages.en.unsupportedBlock);
    }
  });
});

describe("block DOM ids (A-7)", () => {
  test("cssSafeIdPrefix keeps a React 18 / 19 useId usable in a selector", () => {
    expect(cssSafeIdPrefix(":r0:")).toBe("r0");
    expect(cssSafeIdPrefix("«r1»")).toBe("r1");
    expect(cssSafeIdPrefix(":")).toBe("ds");
    expect(cssSafeIdPrefix("-1")).toBe("ds-1");
    expect(cssSafeIdPrefix("9")).toBe("ds9");
  });

  test("ids follow the depth-first position; the first of a repeated id wins", () => {
    const parsed = safeParseDocument({
      version: "1",
      meta: { title: "t" },
      datasets: {},
      root: {
        id: "root",
        type: "grid",
        children: [
          { id: "a b#c", type: "markdown", props: { content: "x" } },
          { id: "dup", type: "markdown", props: { content: "x" } },
          { id: "dup", type: "markdown", props: { content: "y" } },
        ],
      },
    });
    if (!parsed.success) throw new Error(JSON.stringify(parsed.diagnostics));
    const ids = createBlockDomIds(parsed.document.root, ":r0:");
    expect(ids.get("root")).toBe("r0-b0");
    expect(ids.get("a b#c")).toBe("r0-b1");
    expect(ids.get("dup")).toBe("r0-b2");
    expect(ids.get("missing")).toBeUndefined();
  });

  test("a repeated block id (both fall back as duplicate_id) gives only one element the DOM id", () => {
    const document = {
      version: "1",
      meta: { title: "t" },
      datasets: {},
      root: {
        id: "root",
        type: "grid",
        children: [
          { id: "dup", type: "markdown", props: { content: "x" } },
          { id: "dup", type: "markdown", props: { content: "y" } },
          { id: "ghost", type: "no-such-block-type", props: {} },
        ],
      },
    };
    const parsed = safeParseDocument(document);
    if (!parsed.success) throw new Error(JSON.stringify(parsed.diagnostics));
    const page = html(createElement(DistillRenderer, { document }));
    const found = [...page.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]!);
    const blockIds = found.filter((id) => /-b\d+$/.test(id));
    // Every id in the tree is unique, and a block that fell back for another reason keeps its own.
    expect(new Set(found).size).toBe(found.length);
    const prefix = blockIds[0]!.replace(/-b\d+$/, "");
    const ids = createBlockDomIds(parsed.document.root, prefix);
    expect(blockIds).toContain(ids.get("root")!);
    expect(blockIds).toContain(ids.get("ghost")!);
    expect(blockIds.filter((id) => id === ids.get("dup"))).toHaveLength(1);
  });

  test("only the node that owns a repeated id may write its DOM id", () => {
    const parsed = safeParseDocument({
      version: "1",
      meta: { title: "t" },
      datasets: {},
      root: {
        id: "root",
        type: "grid",
        children: [
          { id: "dup", type: "markdown", props: { content: "x" } },
          { id: "dup", type: "markdown", props: { content: "y" } },
        ],
      },
    });
    if (!parsed.success) throw new Error(JSON.stringify(parsed.diagnostics));
    const ids = createBlockDomIds(parsed.document.root, "r0");
    const [first, second] = (parsed.document.root as { children: { path: string }[] }).children;
    expect(ids.get("dup", first!.path)).toBe("r0-b1");
    expect(ids.get("dup", second!.path)).toBeUndefined();
  });

  test("two renderers on one page never share a DOM id", () => {
    const document = {
      version: "1",
      meta: { title: "t" },
      datasets: {},
      root: {
        id: "root",
        type: "grid",
        children: [{ id: "note", type: "markdown", props: { content: "hello" } }],
      },
    };
    const page = html(
      createElement(
        "div",
        null,
        createElement(DistillRenderer, { document }),
        createElement(DistillRenderer, { document }),
      ),
    );
    const found = [...page.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]!);
    const blockIds = found.filter((id) => /-b\d+$/.test(id));
    expect(blockIds.length).toBeGreaterThanOrEqual(4);
    expect(new Set(blockIds).size).toBe(blockIds.length);
  });
});

describe("frame content area", () => {
  const CONTENT = '<div style="flex:1;min-height:0">';

  test("the renderer wraps every block in a flex-column frame with a content area", () => {
    const out = html(
      createElement(DistillRenderer, {
        document: {
          version: "1",
          meta: { title: "t" },
          datasets: {},
          root: {
            id: "root",
            type: "grid",
            children: [{ id: "note", type: "markdown", props: { content: "hello" } }],
          },
        },
      }),
    );
    // No overlay (the stubs return none): the content area is still there, directly inside the
    // frame, and holds the block.
    const frame = /<div[^>]*data-distill-block="note"[^>]*>(.*)/.exec(out);
    expect(frame).not.toBeNull();
    expect(frame![0]).toContain('style="display:flex;flex-direction:column"');
    expect(frame![1]!.startsWith(CONTENT)).toBe(true);
  });

  test("the content area exists without an overlay", () => {
    const out = html(
      createElement(FrameShell, { overlay: { notes: null } }, createElement("p", null, "body")),
    );
    expect(out).toBe(`${CONTENT}<p>body</p></div>`);
  });

  test("the content area exists with an overlay: actions, content, notes in that order", () => {
    const out = html(
      createElement(
        FrameShell,
        {
          overlay: {
            actions: createElement("button", null, "edit"),
            notes: createElement("footer", null, "source"),
          },
        },
        createElement("p", null, "body"),
      ),
    );
    expect(out).toBe(`<button>edit</button>${CONTENT}<p>body</p></div><footer>source</footer>`);
  });

  test("replaceContent takes the place of the block inside the content area", () => {
    const out = html(
      createElement(
        FrameShell,
        { overlay: { notes: null, replaceContent: createElement("form", null, "edit") } },
        createElement("p", null, "body"),
      ),
    );
    expect(out).toBe(`${CONTENT}<form>edit</form></div>`);
  });
});

describe("root attributes and direction", () => {
  test("dir defaults to ltr; auto picks rtl for ar / he / fa / ur only", () => {
    expect(resolveDir(undefined, "ar")).toBe("ltr");
    expect(resolveDir("ltr", "ar")).toBe("ltr");
    expect(resolveDir("rtl", "en")).toBe("rtl");
    for (const language of RTL_LANGUAGES) {
      expect(resolveDir("auto", language)).toBe("rtl");
      expect(resolveDir("auto", `${language}-XX`)).toBe("rtl");
    }
    expect(resolveDir("auto", "en-US")).toBe("ltr");
    expect(resolveDir("auto", "ja")).toBe("ltr");
  });

  test("rootAttributes names", () => {
    expect(ATTR.density).toBe("data-ds-density");
    expect(ATTR.scheme).toBe("data-ds-scheme");
    expect(rootAttributes({ dir: "rtl", density: "compact", scheme: "dark" })).toEqual({
      dir: "rtl",
      "data-ds-density": "compact",
      "data-ds-scheme": "dark",
    });
    // no scheme (follow the OS or the host's CSS): the attribute is absent
    expect(rootAttributes({ dir: "ltr", density: "comfortable", scheme: undefined })).toEqual({
      dir: "ltr",
      "data-ds-density": "comfortable",
    });
  });

  test("the renderer root carries dir, density and the scheme", () => {
    const document = {
      version: "1",
      meta: { title: "t" },
      datasets: {},
      root: { id: "root", type: "grid", children: [] },
    };
    const out = html(
      createElement(DistillRenderer, {
        document,
        dir: "rtl",
        density: "compact",
        colorScheme: "dark",
      }),
    );
    expect(out).toContain('dir="rtl"');
    expect(out).toContain('data-ds-density="compact"');
    expect(out).toContain('data-ds-scheme="dark"');
    const defaults = html(createElement(DistillRenderer, { document }));
    expect(defaults).toContain('dir="ltr"');
    expect(defaults).toContain('data-ds-density="comfortable"');
    expect(defaults).not.toContain("data-ds-scheme");
  });
});

describe("resolved layout", () => {
  test("rowSpan and minHeight are carried when the layout sets them", () => {
    const resolved = resolveLayout({ rowSpan: 2, minHeight: 240 } as never, "dashboard", "wide");
    expect(resolved.rowSpan).toBe(2);
    expect(resolved.minHeight).toBe(240);
    const plain = resolveLayout(undefined, "dashboard", "wide");
    expect(plain.rowSpan).toBeUndefined();
    expect(plain.minHeight).toBeUndefined();
  });
});

describe("markdown variants", () => {
  const md = (content: string, variant?: "block" | "headingsAsParagraph" | "inlineOnly") =>
    html(createElement(MarkdownContent, { content, variant }));

  test("default variant keeps headings and blocks", () => {
    const out = md("# Title\n\n- a\n- b");
    expect(out).toContain("<h1");
    expect(out).toContain("<ul");
  });

  test("headingsAsParagraph turns every heading level into a paragraph", () => {
    const out = md("# one\n\n###### six\n\ntext", "headingsAsParagraph");
    expect(out).not.toMatch(/<h[1-6]/);
    expect(out.match(/<p /g)?.length).toBe(3);
    expect(out).toContain("one");
    expect(out).toContain("six");
  });

  test("headingsAsParagraph keeps the other blocks", () => {
    expect(md("## h\n\n- a", "headingsAsParagraph")).toContain("<ul");
  });

  test("inlineOnly keeps emphasis, code and links; nothing block-level survives", () => {
    const out = md(
      "# head\n\n**bold** and *em* and `code` and [ok](https://example.com)\n\n- item\n\n> quote",
      "inlineOnly",
    );
    expect(out).toContain("<strong>bold</strong>");
    expect(out).toContain("<em>em</em>");
    expect(out).toContain("code");
    expect(out).toContain('href="https://example.com"');
    expect(out).not.toMatch(/<(p|h[1-6]|ul|ol|li|blockquote|pre|table|hr|div)[\s>]/);
    // the words of a dropped block are still there
    expect(out).toContain("head");
    expect(out).toContain("item");
    expect(out).toContain("quote");
  });

  test("inlineOnly separates paragraphs with a space (the p component ran)", () => {
    // the space comes from the custom `p`; the newline between two blocks alone would not give it
    expect(md("First line.\n\nSecond line.", "inlineOnly")).toBe("First line. \nSecond line. ");
  });

  test("inlineOnly shows an image as its alt text, with no img element", () => {
    const out = md("See ![sales chart](https://x/y.png)", "inlineOnly");
    expect(out).not.toContain("<img");
    expect(out).toContain("See sales chart");
  });

  test("inlineOnly drops the footnote section, its label and the reference", () => {
    const out = md("Revenue[^1] grew.\n\n[^1]: Source: ERP", "inlineOnly");
    expect(out).not.toContain("Footnotes");
    expect(out).not.toContain("Source: ERP");
    expect(out).not.toContain("<sup");
    expect(out.replace(/<[^>]+>/g, "").trim()).toBe("Revenue grew.");
  });

  test("the block variants keep the footnote reference text but never the English label", () => {
    for (const variant of ["block", "headingsAsParagraph"] as const) {
      const out = md("Revenue[^1] grew.\n\n[^1]: Source: ERP", variant);
      expect(out).not.toContain("Footnotes");
      expect(out).toContain("Source: ERP");
    }
  });

  test("no variant renders raw HTML or an unsafe link", () => {
    for (const variant of ["block", "headingsAsParagraph", "inlineOnly"] as const) {
      const out = md(
        '<script>alert(1)</script><b onclick="x()">raw</b> [bad](javascript:alert(1))',
        variant,
      );
      expect(out).not.toContain("<script");
      expect(out).not.toContain("onclick");
      expect(out).not.toContain("javascript:");
    }
  });
});

describe("ui parts", () => {
  test("Bdi isolates its text from the surrounding direction", () => {
    expect(html(createElement(Bdi, null, "مرحبا"))).toBe("<bdi>مرحبا</bdi>");
  });

  test("ReviewBadge is a text badge for each status, in the message language", () => {
    const text = (status: "ai" | "reviewed" | "edited", m = messages.en) =>
      html(createElement(ReviewBadge, { status, messages: m }));
    expect(text("ai")).toContain(messages.en.reviewAi);
    expect(text("reviewed")).toContain(messages.en.reviewReviewed);
    expect(text("edited")).toContain(messages.en.reviewEdited);
    expect(text("ai", messages.ja)).toContain(messages.ja.reviewAi);
    expect(text("ai")).toContain('data-review-status="ai"');
  });
});

describe("logical-property sweep of blocks/markdown", () => {
  const dir = join(import.meta.dirname, "../src/blocks/markdown");
  const PHYSICAL =
    /(?<![\w-])ds:(?:[\w[\]()=:&>*.-]+:)*-?(?:m[lr]|p[lr]|scroll-m[lr]|scroll-p[lr]|border-[lr]|rounded-[lr]|rounded-(?:t|b)[lr]|inset-[lrx]|left|right|text-left|text-right|float-(?:left|right)|clear-(?:left|right))(?:-[\w./[\]()%-]+)?(?![\w-])/g;

  test("no physical-direction class is left in the files", () => {
    const hits: string[] = [];
    for (const name of readdirSync(dir)) {
      const source = readFileSync(join(dir, name), "utf8");
      for (const match of source.matchAll(PHYSICAL)) hits.push(`${name}: ${match[0]}`);
    }
    expect(hits).toEqual([]);
  });
});
