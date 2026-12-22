// The table of contents in the rendered report: where it appears and what it is made of (m4.md 3.8).
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DistillRenderer } from "../src/index.ts";
import type { Mode, Target } from "../src/types.ts";

const doc = (report?: Record<string, unknown>, title = "Intro") => ({
  version: "1",
  meta: { title: "t", locale: "en-US", timezone: "UTC", generatedAt: "2026-12-01T00:00:00Z" },
  ...(report ? { report } : {}),
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "s",
        type: "section",
        title,
        children: [{ id: "m", type: "markdown", props: { content: "BODY" } }],
      },
    ],
  },
});

const html = (document: unknown, mode: Mode, target: Target = "screen") =>
  renderToStaticMarkup(<DistillRenderer document={document} mode={mode} target={target} />);
/** The table of contents element's markup, or undefined. */
const toc = (markup: string) => /<(nav|div)[^>]*data-distill-toc[\s\S]*?<\/\1>/.exec(markup)?.[0];

describe("table of contents", () => {
  test("a report screen has a labelled nav of buttons, with no links", () => {
    const found = toc(html(doc({ toc: true }), "report"))!;
    expect(found).toStartWith("<nav");
    expect(found).toContain('aria-label="Contents"');
    expect(found).toContain('type="button"');
    expect(found).toContain("1 Intro");
    expect(found).not.toContain("href=");
  });

  test("print is text only, before the body", () => {
    const markup = html(doc({ toc: true }), "report", "print");
    const found = toc(markup)!;
    expect(found).toStartWith("<div");
    expect(found).toContain("Contents");
    expect(found).toContain("1 Intro");
    expect(found).not.toMatch(/<button|<a[ >]| id=|href=/);
    expect(markup.indexOf("data-distill-toc")).toBeLessThan(markup.indexOf("BODY"));
  });

  test("absent without report.toc, in dashboard and slides, and with no items", () => {
    for (const markup of [
      html(doc(), "report"),
      html(doc({ toc: false }), "report", "print"),
      html(doc({ toc: true }), "dashboard"),
      html(doc({ toc: true }), "dashboard", "print"),
      html(doc({ toc: true }), "slides"),
      html(doc({ toc: true }, " "), "report"),
      html(doc({ toc: true }, " "), "report", "print"),
    ])
      expect(markup).not.toContain("data-distill-toc");
  });
});
