// The callout block (m3.md §3.5): role and reading order, the tone's variables, the body as text or
// markdown, the title, the review badge, and print. Server render only (no DOM): colours are checked by
// the variable names the classes use, because the theme owner sets the values.
import { describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { Callout } from "../src/blocks/callout/index.tsx";
import { messages } from "../src/i18n/index.ts";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";
import { makeProps, render } from "./blocks-simple-helpers.tsx";

type Props = Parameters<typeof Callout>[0]["block"]["props"];
const callout = (props: Props, options?: Parameters<typeof makeProps>[1]) =>
  render(<Callout {...makeProps(props, options)} />);

function withBadge(props: Props, reviewBadge: boolean): string {
  return renderToString(
    <BlockEnvironmentContext.Provider
      value={{
        width: { kind: "grid", span: 12 },
        scrollElement: undefined,
        messages: messages.en,
        ...ENV_V03_DEFAULTS,
        reviewBadge,
      }}
    >
      <Callout {...makeProps(props)} />
    </BlockEnvironmentContext.Provider>,
  );
}

describe("callout: structure", () => {
  test("an aside with role=note; the tone name comes first, then the icon (aria-hidden)", () => {
    const out = callout({ body: "Heads up" });
    expect(out).toMatch(/^<aside[^>]*role="note"/);
    const tone = out.indexOf('<span class="ds:sr-only">Information</span>');
    const icon = out.indexOf('<svg aria-hidden="true"');
    const text = out.indexOf("Heads up");
    expect(tone).toBeGreaterThan(0);
    expect(tone).toBeLessThan(icon);
    expect(icon).toBeLessThan(text);
  });

  test("the tone defaults to info and each tone has its own name and icon shape", () => {
    expect(callout({ body: "x" })).toContain('data-tone="info"');
    const warning = callout({ tone: "warning", body: "x" });
    const success = callout({ tone: "success", body: "x" });
    expect(warning).toContain("Warning");
    expect(success).toContain("Success");
    const shape = (html: string) => html.match(/<svg[^>]*>(.*?)<\/svg>/)?.[1];
    expect(new Set([shape(callout({ body: "x" })), shape(warning), shape(success)]).size).toBe(3);
  });

  test("a tone this renderer does not know (a later enum value, ADR 0002 A-6) is drawn as info", () => {
    const out = callout({ tone: "danger", body: "x" } as unknown as Props);
    expect(out).toContain('data-tone="info"');
    expect(out).toContain("Information");
    expect(out).toContain("ds:bg-(--ds-tone-info-bg)");
  });

  test("the tone colours come from the --ds-tone-* variables, the line sits on the inline-start side", () => {
    for (const [tone, name] of [
      ["info", "info"],
      ["warning", "warning"],
      ["success", "success"],
    ] as const) {
      const out = callout({ tone, body: "x" });
      expect(out).toContain(`ds:bg-(--ds-tone-${name}-bg)`);
      expect(out).toContain(`ds:text-(color:--ds-tone-${name}-fg)`);
    }
    const out = callout({ body: "x" });
    expect(out).toContain("ds:border-s-4");
    expect(out).not.toMatch(/ds:border-l|ds:pl-|ds:text-left/);
  });

  test("the name is in the user's language (messages)", () => {
    const ja = renderToString(
      <BlockEnvironmentContext.Provider
        value={{
          width: { kind: "grid", span: 12 },
          scrollElement: undefined,
          messages: messages.ja,
          ...ENV_V03_DEFAULTS,
        }}
      >
        <Callout {...makeProps({ tone: "warning", body: "x" } as Props)} />
      </BlockEnvironmentContext.Provider>,
    );
    expect(ja).toContain(`>${messages.ja.toneWarning}</span>`);
  });

  test("print and screen avoid a break inside the box", () => {
    expect(callout({ body: "x" }, { target: "print" })).toContain("ds:break-inside-avoid");
    expect(callout({ body: "x" })).toContain("ds:break-inside-avoid");
  });
});

describe("callout: title", () => {
  test("the title is a heading that names the aside", () => {
    const out = callout({ body: "Body" }, { title: "Careful" });
    const id = out.match(/aria-labelledby="([^"]+)"/)?.[1];
    expect(id).toBeDefined();
    expect(out).toMatch(new RegExp(`<h3 id="${id}"[^>]*>Careful</h3>`));
  });

  test("no title, or a title of spaces, makes no heading and no aria-labelledby", () => {
    for (const title of [undefined, "   "]) {
      const out = callout({ body: "Body" }, { title });
      expect(out).not.toContain("<h3");
      expect(out).not.toContain("aria-labelledby");
    }
  });
});

describe("callout: body", () => {
  test("text is plain text: HTML is shown as characters, newlines are kept, direction follows the text", () => {
    const out = callout({ body: "<b>bold</b>\nsecond" });
    expect(out).toContain("&lt;b&gt;bold&lt;/b&gt;\nsecond");
    expect(out).not.toContain("<b>");
    expect(out).toContain("ds:whitespace-pre-line");
    expect(out).toContain('dir="auto"');
  });

  test('format "text" is the default and is the same as saying so', () => {
    expect(callout({ body: "a **b**" })).toBe(callout({ body: "a **b**", format: "text" }));
    expect(callout({ body: "a **b**" })).toContain("a **b**");
  });

  test("markdown is rendered; headings become paragraphs; raw HTML is dropped", () => {
    const out = callout({
      format: "markdown",
      body: "# Big\n\nsome **strong** text\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>",
    });
    expect(out).toContain("<strong");
    expect(out).toContain("strong</strong>");
    expect(out).not.toContain("<h1");
    expect(out).toContain("Big");
    expect(out).not.toContain("<script");
    expect(out).not.toContain("onerror");
    expect(out).toContain('dir="auto"');
  });

  test("the text before an edit (`original`) is never drawn", () => {
    const out = callout({
      body: "After",
      reviewStatus: "edited",
      original: { body: "Before the edit" },
    });
    expect(out).toContain("After");
    expect(out).not.toContain("Before the edit");
  });
});

describe("callout: review badge", () => {
  test("off by default: no badge even when the block has a status", () => {
    expect(withBadge({ body: "x", reviewStatus: "reviewed" }, false)).not.toContain(
      "data-review-status",
    );
  });

  test("on: the status is shown as words (AI / Reviewed / Edited)", () => {
    for (const [status, text] of [
      ["ai", "AI"],
      ["reviewed", "Reviewed"],
      ["edited", "Edited"],
    ] as const) {
      const out = withBadge({ body: "x", reviewStatus: status }, true);
      expect(out).toContain(`data-review-status="${status}"`);
      expect(out).toContain(text);
    }
  });

  test("on, but the block has no status: nothing is drawn (an unmarked block is not claimed to be AI)", () => {
    expect(withBadge({ body: "x" }, true)).not.toContain("data-review-status");
  });
});
