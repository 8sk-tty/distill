// Source and footnote lines under a block (m3.md §3.8): which text shows, in which words, and how it is
// marked up. Server render only. Where the lines sit in the frame and whether they stay on the block's
// page in print is checked in Playwright (e2e/tests/parts.spec.ts).
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { messages } from "../src/i18n/index.ts";
import type { RenderContextValue } from "../src/internal/contracts.ts";
import { useBlockNotes } from "../src/renderer/block-notes.tsx";
import { RenderContext } from "../src/renderer/context.ts";

const node = (extra: Record<string, unknown>): OkBlockNode =>
  ({
    status: "ok",
    path: "root.children[0]",
    block: { id: "b", type: "divider", ...extra },
    children: [],
  }) as unknown as OkBlockNode;

function Notes({ node: n }: { node: OkBlockNode }) {
  return <>{useBlockNotes(n).notes}</>;
}

function notes(extra: Record<string, unknown>, locale: "en" | "ja" = "en"): string {
  const context = { messages: messages[locale] } as unknown as RenderContextValue;
  return renderToStaticMarkup(
    <RenderContext.Provider value={context}>
      <Notes node={node(extra)} />
    </RenderContext.Provider>,
  );
}

describe("source and footnote", () => {
  test("a block with neither draws nothing", () => {
    expect(notes({})).toBe("");
  });

  test("text of only spaces counts as absent", () => {
    expect(notes({ source: "   ", footnote: "\n  " })).toBe("");
  });

  test("the source reads `Source: text`", () => {
    const out = notes({ source: "Ministry of Finance" });
    expect(out).toContain("Source: Ministry of Finance");
    expect(out).not.toContain("data-distill-footnote");
  });

  test("the footnote reads `Note: text`", () => {
    const out = notes({ footnote: "Excludes returns" });
    expect(out).toContain("Note: Excludes returns");
    expect(out).not.toContain("data-distill-source");
  });

  test("both: the source comes first, then the footnote", () => {
    const out = notes({ source: "S", footnote: "F" });
    expect(out.indexOf("data-distill-source")).toBeLessThan(out.indexOf("data-distill-footnote"));
  });

  test("the labels follow the locale", () => {
    const out = notes({ source: "財務省", footnote: "返品を除く" }, "ja");
    expect(out).toContain(`${messages.ja.sourceLabel}: 財務省`);
    expect(out).toContain(`${messages.ja.footnoteLabel}: 返品を除く`);
  });

  test("the footnote keeps its newlines; the source is a single line", () => {
    const out = notes({ source: "S", footnote: "line one\nline two" });
    expect(out).toMatch(/data-distill-footnote[^>]*class="[^"]*ds:whitespace-pre-line/);
    expect(out).toContain("line one\nline two");
    expect(out).not.toMatch(/data-distill-source[^>]*class="[^"]*whitespace-pre-line/);
  });

  test("direction follows the text (an Arabic source in a Japanese page and the reverse)", () => {
    const out = notes({ source: "المصدر", footnote: "ملاحظة" });
    expect(out.match(/dir="auto"/g)?.length).toBe(2);
  });

  test("it is plain text: HTML and markdown are not interpreted", () => {
    const out = notes({ source: "<img src=x onerror=alert(1)>", footnote: "**bold** <b>x</b>" });
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<b>");
    expect(out).toContain("&lt;img");
    expect(out).toContain("**bold**");
  });

  test("small, muted type; logical properties only", () => {
    const out = notes({ source: "S" });
    expect(out).toContain("ds:text-xs");
    expect(out).toContain("--ds-muted-fg");
    expect(out).not.toMatch(/ds:(?:ml|mr|pl|pr|text-left|text-right)-/);
  });
});
