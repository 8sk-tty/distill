/**
 * Insight `format` and `refs` (m3.md 3.13, 3.17), server-rendered through `<DistillRenderer>`.
 *
 * There is no DOM in `bun test`, so what happens on a click (sections open, focus moves, `location.hash`
 * stays) is covered by `e2e/tests/insight-refs.spec.ts`. Here:
 *  - `format: "markdown"`: the summary is markdown with headings as bold paragraphs, no raw HTML; the items
 *    are inline markdown only. `format: "text"` (or none) stays as it was in v0.1.
 *  - `refs` on screen are `<button type="button">`s with no `href`, named label > the target's title > its
 *    id. A target that is not drawn in the mode (not counting one inside a closed section) is plain text.
 *  - `refs` in print are plain text, the number of the target's section first.
 *  - the review badge shows inside the insight, only with `reviewBadge` and a `reviewStatus`.
 */
import { describe, expect, test } from "bun:test";
import { safeParseDocument } from "@8sk-tty/distill-schema";
import { renderToStaticMarkup } from "react-dom/server";
import { Insight, InsightView } from "../src/blocks/insight/index.tsx";
import { resolveRefs } from "../src/blocks/insight/refs.ts";
import { DistillRenderer } from "../src/index.ts";
import type { RenderContextValue } from "../src/internal/contracts.ts";
import { RenderContext } from "../src/renderer/context.ts";
import type { DistillState } from "../src/index.ts";
import type { Mode } from "../src/types.ts";
import { makeProps, render } from "./blocks-simple-helpers.tsx";

const md = (id: string, title?: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "markdown",
  ...(title === undefined ? {} : { title }),
  props: { content: `body of ${id}` },
  ...extra,
});
const section = (
  id: string,
  title: string,
  children: unknown[],
  props: Record<string, unknown> = {},
) => ({ id, type: "section", title, props, children });
const insightBlock = (props: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  id: "ins",
  type: "insight",
  props: { summary: "Summary", ...props },
  ...extra,
});
const documentOf = (...children: unknown[]) => ({
  version: "1",
  meta: { title: "t" },
  root: { id: "root", type: "grid", children },
});

interface Options {
  mode?: Mode;
  target?: "screen" | "print";
  open?: Record<string, boolean>;
  reviewBadge?: boolean;
  locale?: string;
}

function html(document: unknown, options: Options = {}) {
  const { mode = "report", target = "screen", open, reviewBadge, locale = "en-US" } = options;
  return renderToStaticMarkup(
    <DistillRenderer
      document={document}
      mode={mode}
      target={target}
      locale={locale}
      reviewBadge={reviewBadge}
      defaultState={open ? ({ openSections: open } as Partial<DistillState>) : undefined}
    />,
  );
}

/** The markup of the refs line (after "Evidence"), or "" when there is none. */
const refsLine = (markup: string) =>
  /<div[^>]*data-distill-insight-refs[^>]*>[\s\S]*?<\/ul><\/div>/.exec(markup)?.[0] ?? "";
const buttonsIn = (markup: string) => markup.match(/<button[^>]*>/g) ?? [];

describe("format: markdown", () => {
  const summary =
    "# Headline\n\nSome **bold** and a [link](https://example.com).\n\n## Next\n\ntext";
  const out = html(documentOf(insightBlock({ format: "markdown", summary })));

  test("headings become bold paragraphs: no h1..h6, the heading text is in <strong>", () => {
    const body = out.slice(out.indexOf("data-distill-block"));
    expect(body).not.toMatch(/<h[1-6][ >]/);
    expect(body).toMatch(/<strong>Headline<\/strong>/);
    expect(body).toMatch(/<strong>Next<\/strong>/);
    expect(body).toContain("<strong>bold</strong>");
  });

  test("a link goes through the shared markdown part (allowed scheme, rel)", () => {
    expect(out).toContain('href="https://example.com"');
  });

  test("raw HTML is not rendered, as text or as a tag", () => {
    const raw = html(
      documentOf(
        insightBlock({
          format: "markdown",
          summary: 'before <script>alert(1)</script> <img src=x onerror="boom()"> after',
          highlights: [{ text: "<b>x</b> `code`" }],
        }),
      ),
    );
    expect(raw).not.toContain("<script");
    expect(raw).not.toContain("<img");
    expect(raw).not.toContain("<b>");
    expect(raw).not.toContain("onerror");
  });

  test("a heading-like line inside a code fence is not turned into bold text", () => {
    const fenced = html(
      documentOf(insightBlock({ format: "markdown", summary: "```\n# not a heading\n```" })),
    );
    expect(fenced).toContain("# not a heading");
    expect(fenced).not.toContain("<strong>not a heading</strong>");
  });

  test("highlights and concerns are inline markdown only: no paragraph, list or heading inside an item", () => {
    const items = html(
      documentOf(
        insightBlock({
          format: "markdown",
          highlights: [{ text: "# Big **win**\n\n- one\n- two" }],
          concerns: [{ text: "Watch [this](https://example.com)" }],
        }),
      ),
    );
    const lists = items.match(/<ul[^>]*data-distill-insight-list[\s\S]*?<\/ul>/g) ?? [];
    expect(lists).toHaveLength(2);
    for (const list of lists) {
      // Only the list itself and its <li>s: nothing block-level inside an item.
      expect(list.match(/<ul/g)).toHaveLength(1);
      expect(list).not.toMatch(/<(p|h[1-6]|ol|table|blockquote)[ >]/);
    }
    expect(lists[0]).toContain("<strong>win</strong>");
    expect(lists[1]).toContain('href="https://example.com"');
  });

  test("format: text (and no format) renders the characters as they are", () => {
    for (const format of [{ format: "text" }, {}]) {
      const plain = html(documentOf(insightBlock({ ...format, summary: "# a **b** <i>c</i>" })));
      expect(plain).toContain("# a **b** &lt;i&gt;c&lt;/i&gt;");
      expect(plain).not.toContain("<strong>");
    }
  });

  test("dashboard on screen: the toggle button holds no block or link, only a plain-text summary", () => {
    const dash = html(documentOf(insightBlock({ format: "markdown", summary })), {
      mode: "dashboard",
    });
    const button = /<button[^>]*aria-expanded[^>]*>[\s\S]*?<\/button>/.exec(dash)?.[0] ?? "";
    expect(button).not.toBe("");
    expect(button).not.toMatch(/<(a|p|h[1-6]|strong|ul)[ >]/);
    expect(button).toContain("Headline");
    expect(button).not.toContain("**");
    expect(button).not.toContain("https://example.com");
  });
});

describe("refs on screen", () => {
  const target = (title?: string) => md("target", title);

  test("a ref to a drawn block is a button with no href, named by the label", () => {
    const out = html(
      documentOf(
        target("Trend"),
        insightBlock({ refs: [{ blockId: "target", label: "Revenue trend" }] }),
      ),
    );
    const line = refsLine(out);
    expect(line).toContain("Evidence");
    const [button] = buttonsIn(line);
    expect(button).toContain('type="button"');
    expect(line).not.toContain("href=");
    expect(line).not.toContain("#");
    expect(line).toMatch(/<button[^>]*>[\s\S]*<bdi>Revenue trend<\/bdi>/);
  });

  test("the name falls back to the target's title, then to its id", () => {
    const out = html(
      documentOf(
        target("Trend"),
        md("bare"),
        insightBlock({ refs: [{ blockId: "target" }, { blockId: "bare" }] }),
      ),
    );
    const line = refsLine(out);
    expect(line).toContain("<bdi>Trend</bdi>");
    expect(line).toContain("<bdi>bare</bdi>");
  });

  test("the label is isolated for its own direction: dir=auto and <bdi>", () => {
    const out = html(
      documentOf(target(), insightBlock({ refs: [{ blockId: "target", label: "تقرير" }] })),
    );
    const line = refsLine(out);
    expect(line).toMatch(/dir="auto"/);
    expect(line).toContain("<bdi>تقرير</bdi>");
  });

  test("the refs line sits below the summary and the lists", () => {
    const out = html(
      documentOf(
        target(),
        insightBlock({
          summary: "SUMMARY-TEXT",
          highlights: [{ text: "HIGHLIGHT-TEXT" }],
          refs: [{ blockId: "target" }],
        }),
      ),
    );
    const at = (needle: string) => out.indexOf(needle);
    expect(at("SUMMARY-TEXT")).toBeGreaterThan(-1);
    expect(at("HIGHLIGHT-TEXT")).toBeGreaterThan(at("SUMMARY-TEXT"));
    expect(at("data-distill-insight-refs")).toBeGreaterThan(at("HIGHLIGHT-TEXT"));
  });

  test("a target inside a closed collapsible section is still a button (it is opened first)", () => {
    const out = html(
      documentOf(
        section("closed", "Closed", [md("inside", "Inside")], {
          collapsible: true,
          defaultOpen: false,
        }),
        insightBlock({ refs: [{ blockId: "inside" }] }),
      ),
    );
    expect(out).not.toContain('data-distill-block="inside"');
    expect(buttonsIn(refsLine(out)).length).toBe(1);
  });

  test("a target that is not drawn in the mode is plain text, not a button", () => {
    const out = html(
      documentOf(
        md("only-dashboard", "Dashboard only", { visibility: ["dashboard"] }),
        insightBlock({ refs: [{ blockId: "only-dashboard" }] }),
      ),
      { mode: "report" },
    );
    expect(out).not.toContain('data-distill-block="only-dashboard"');
    const line = refsLine(out);
    expect(line).toContain("<bdi>Dashboard only</bdi>");
    expect(buttonsIn(line)).toHaveLength(0);
  });

  test("on a dashboard the refs wait inside the expanded insight (collapsed: one line)", () => {
    const out = html(documentOf(md("target"), insightBlock({ refs: [{ blockId: "target" }] })), {
      mode: "dashboard",
    });
    expect(out).not.toContain("data-distill-insight-refs");
  });

  test("an unknown ref is dropped by the parser (insight_ref_not_found); the rest still render", () => {
    const parsed = safeParseDocument(
      documentOf(md("a"), insightBlock({ refs: [{ blockId: "a" }, { blockId: "nowhere" }] })),
    );
    expect(parsed.diagnostics.map((d) => d.code)).toContain("insight_ref_not_found");
    // The renderer never sees the dropped ref: no throw, no second item, no text for it.
    const out = html(
      documentOf(md("a"), insightBlock({ refs: [{ blockId: "a" }, { blockId: "nowhere" }] })),
    );
    expect(buttonsIn(refsLine(out))).toHaveLength(1);
  });

  test("a block id with spaces and symbols works (it never reaches the DOM)", () => {
    const out = html(
      documentOf(md("a b#c", "Odd id"), insightBlock({ refs: [{ blockId: "a b#c" }] })),
    );
    expect(buttonsIn(refsLine(out))).toHaveLength(1);
    // The block id stays out of every DOM id (the frames carry generated ids).
    expect(out).not.toMatch(/ id="[^"]*a b#c/);
    expect(out).not.toMatch(/aria-(controls|labelledby)="[^"]*a b#c/);
  });

  test("no refs, no refs line", () => {
    expect(html(documentOf(insightBlock({})))).not.toContain("data-distill-insight-refs");
  });

  test("an insight rendered without a renderer shows refs as plain text", () => {
    const out = render(
      <Insight
        {...makeProps(
          { summary: "s", refs: [{ blockId: "x", label: "Lonely" }] },
          { mode: "report" },
        )}
      />,
    );
    expect(out).toContain("Lonely");
    expect(out).not.toContain("<button");
  });

  test("two renderers on one page write distinct DOM ids for the same block id", () => {
    const document = documentOf(md("target", "T"), insightBlock({ refs: [{ blockId: "target" }] }));
    const both = renderToStaticMarkup(
      <>
        <DistillRenderer document={document} mode="report" />
        <DistillRenderer document={document} mode="report" />
      </>,
    );
    const ids = both.match(/ id="([^"]+-b\d+)"/g) ?? [];
    expect(ids.length).toBeGreaterThan(2);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("refs in print", () => {
  const numbered = documentOf(
    md("loose", "Loose"),
    section("s1", "Sales", [
      section("s11", "Trend", [md("trend", "Revenue trend")]),
      md("leaf", "Leaf"),
    ]),
    section("s2", "Costs", [md("cost", "Costs table")], { numbered: false }),
    insightBlock({
      refs: [
        { blockId: "trend" },
        { blockId: "s1" },
        { blockId: "leaf", label: "Custom" },
        { blockId: "loose" },
        { blockId: "cost" },
      ],
    }),
  );

  test.each(["print", "screen-with-print-target"] as const)(
    "plain text with no button (%s)",
    (kind) => {
      const out =
        kind === "print"
          ? html(numbered, { target: "print" })
          : html(numbered, { target: "print", mode: "dashboard" });
      const line = refsLine(out);
      expect(line).not.toBe("");
      expect(buttonsIn(line)).toHaveLength(0);
      expect(line).not.toContain("href=");
    },
  );

  test("the number of the target's section comes first", () => {
    const line = refsLine(html(numbered, { target: "print" }));
    // the nearest numbered section of the target, or the target's own number when it is a section
    expect(line).toContain("1.1 <bdi>Revenue trend</bdi>");
    expect(line).toContain("1 <bdi>Sales</bdi>");
    expect(line).toContain("1 <bdi>Custom</bdi>");
  });

  test("no number when the target is in no numbered section", () => {
    const line = refsLine(html(numbered, { target: "print" }));
    expect(line).toMatch(/>\s*<bdi>Loose<\/bdi>/);
    expect(line).toMatch(/>\s*<bdi>Costs table<\/bdi>/);
    expect(line).not.toMatch(/\d <bdi>(Loose|Costs table)/);
  });

  test("the same refs on screen are not numbered", () => {
    const line = refsLine(html(numbered, { target: "screen" }));
    expect(line).not.toMatch(/\d(\.\d)* <bdi>/);
  });
});

describe("review badge", () => {
  const withStatus = documentOf(insightBlock({ reviewStatus: "reviewed" }));

  test("shown as text inside the insight when reviewBadge is on and a status is set", () => {
    const out = html(withStatus, { reviewBadge: true });
    expect(out).toMatch(/data-review-status="reviewed"[^>]*>[\s\S]*?Reviewed/);
  });

  test("not shown without reviewBadge, nor without a status", () => {
    expect(html(withStatus, { reviewBadge: false })).not.toContain("data-review-status");
    expect(html(documentOf(insightBlock({})), { reviewBadge: true })).not.toContain(
      "data-review-status",
    );
  });

  test("print follows the same prop", () => {
    expect(html(withStatus, { target: "print", reviewBadge: true })).toContain(
      'data-review-status="reviewed"',
    );
    expect(html(withStatus, { target: "print", reviewBadge: false })).not.toContain(
      "data-review-status",
    );
  });

  test("the three statuses read as three different words", () => {
    const words = (["ai", "reviewed", "edited"] as const).map((reviewStatus) => {
      const out = html(documentOf(insightBlock({ reviewStatus })), { reviewBadge: true });
      return />(AI generated|Reviewed|Edited)</.exec(out)?.[1];
    });
    expect(words).toEqual(["AI generated", "Reviewed", "Edited"]);
  });
});

describe("resolveRefs: which targets are drawn", () => {
  const switchDocument = () => {
    const parsed = safeParseDocument(
      documentOf(
        {
          id: "sw",
          type: "switch",
          props: { control: "tabs" },
          children: [md("one", "One"), md("two", "Two")],
        },
        section("hidden-on-phones", "Wide only", [md("wide", "Wide")], {}),
        insightBlock({}),
      ),
    );
    if (!parsed.success) throw new Error("fixture does not parse");
    return parsed.document;
  };
  const view = (
    blockId: string,
    options: { tier?: "wide" | "narrow"; switchState?: Record<string, string> } = {},
  ) =>
    resolveRefs({
      root: switchDocument().root,
      refs: [{ blockId }],
      mode: "dashboard",
      tier: options.tier ?? "wide",
      target: "screen",
      switchState: options.switchState,
    })[0]!;

  test("the selected switch candidate is a button; the other one is text", () => {
    expect(view("one").path).toBeDefined();
    expect(view("two").path).toBeUndefined();
  });

  test("selecting the other candidate (state.switch) swaps them", () => {
    expect(view("two", { switchState: { sw: "two" } }).path).toBeDefined();
    expect(view("one", { switchState: { sw: "two" } }).path).toBeUndefined();
  });

  test("a state key that is not an own property of state.switch is ignored", () => {
    const polluted = Object.create({ sw: "two" }) as Record<string, string>;
    expect(view("one", { switchState: polluted }).path).toBeDefined();
  });

  test("a block that the document does not hold is text named by the label or the id", () => {
    const [bare, labelled] = resolveRefs({
      root: switchDocument().root,
      refs: [{ blockId: "gone" }, { blockId: "gone", label: " Named " }],
      mode: "dashboard",
      tier: "wide",
      target: "screen",
      switchState: undefined,
    });
    expect(bare).toEqual({ blockId: "gone", name: "gone" });
    expect(labelled).toEqual({ blockId: "gone", name: "Named" });
  });
});

describe("ids that are Object.prototype keys", () => {
  const document = () =>
    documentOf(
      section(
        "sec",
        "Chapter",
        [md("__proto__", "Proto block"), md("constructor", "Ctor block")],
        {},
      ),
      insightBlock({ refs: [{ blockId: "__proto__" }, { blockId: "constructor" }] }),
    );

  test("on screen both resolve to buttons named by their titles", () => {
    const line = refsLine(html(document()));
    expect(buttonsIn(line)).toHaveLength(2);
    expect(line).toContain("<bdi>Proto block</bdi>");
    expect(line).toContain("<bdi>Ctor block</bdi>");
  });

  test("in print both show their section number", () => {
    const line = refsLine(html(document(), { target: "print" }));
    expect(buttonsIn(line)).toHaveLength(0);
    expect(line).toContain("1 <bdi>Proto block</bdi>");
    expect(line).toContain("1 <bdi>Ctor block</bdi>");
  });
});

describe("a target that fell back as invalid", () => {
  // `content: 42` is not a string: the markdown block falls back, and the parser keeps the ref to it.
  const broken = { id: "bad", type: "markdown", title: "Broken", props: { content: 42 } };
  const withBroken = (inside: boolean) =>
    documentOf(
      inside
        ? section("closed", "Closed", [broken], { collapsible: true, defaultOpen: false })
        : broken,
      insightBlock({ refs: [{ blockId: "bad" }] }),
    );

  test("the parser keeps the ref (the premise of these cases)", () => {
    const parsed = safeParseDocument(withBroken(true));
    expect(parsed.diagnostics.map((d) => d.code)).not.toContain("insight_ref_not_found");
  });

  test.each([true, false])(
    "its ref is plain text, not a button that opens nothing (inside a closed section: %p)",
    (inside) => {
      const line = refsLine(html(withBroken(inside)));
      expect(line).toContain("<bdi>Broken</bdi>");
      expect(buttonsIn(line)).toHaveLength(0);
    },
  );
});

describe("refs in print: a target that is not printed has no number", () => {
  const trend = (extra: Record<string, unknown> = {}) => md("trend", "Trend", extra);
  const printed = (document: unknown) => refsLine(html(document, { target: "print" }));

  test("a block hidden in the report is named without the number of its section", () => {
    const line = printed(
      documentOf(
        section("s1", "Sales", [trend({ visibility: ["dashboard"] }), md("shown", "Shown")]),
        insightBlock({ refs: [{ blockId: "trend" }, { blockId: "shown" }] }),
      ),
    );
    expect(line).toMatch(/>\s*<bdi>Trend<\/bdi>/);
    expect(line).not.toMatch(/\d <bdi>Trend/);
    expect(line).toContain("1 <bdi>Shown</bdi>");
  });

  const switchIn = (printAs: string) =>
    documentOf(
      section("s1", "Sales", [
        {
          id: "sw",
          type: "switch",
          props: { control: "tabs", printAs },
          children: [md("one", "One"), md("two", "Two")],
        },
      ]),
      insightBlock({ refs: [{ blockId: "one" }, { blockId: "two" }] }),
    );

  test("an unselected switch candidate printed as `current` has no number; the selected one has", () => {
    const line = printed(switchIn("current"));
    expect(line).toContain("1 <bdi>One</bdi>");
    expect(line).toMatch(/>\s*<bdi>Two<\/bdi>/);
    expect(line).not.toMatch(/\d <bdi>Two/);
  });

  test("with `printAs: all` every candidate is printed, so both have the number", () => {
    const line = printed(switchIn("all"));
    expect(line).toContain("1 <bdi>One</bdi>");
    expect(line).toContain("1 <bdi>Two</bdi>");
  });

  test("with `printAs: hide` neither candidate is printed", () => {
    const line = printed(switchIn("hide"));
    expect(line).not.toMatch(/\d <bdi>/);
  });
});

describe("refs in a print copy drawn under a screen renderer (the hidden print copy of the edit form)", () => {
  // The edit slot draws the insight view with target print and tier print INSIDE a screen renderer. The copy
  // is printed only when the browser prints that live screen tree (styles/print/edit.css), so the refs are
  // plain text (the view's target) but numbered and filtered like the page around them: the screen
  // renderer's order and tier.
  const numbered = documentOf(
    section("s1", "Sales", [
      md("shown", "Shown"),
      md("narrow-hidden", "Narrow hidden", { layout: { narrow: { hidden: true } } }),
    ]),
    insightBlock({ refs: [{ blockId: "shown" }, { blockId: "narrow-hidden" }] }),
  );

  function printCopy(screenTier: "wide" | "narrow", doc: unknown = numbered, mode = "report") {
    const parsed = safeParseDocument(doc);
    if (!parsed.success) throw new Error("fixture does not parse");
    const context = {
      document: parsed.document,
      mode,
      target: "screen",
      tier: screenTier,
      state: { switch: {} },
    } as unknown as RenderContextValue;
    const props = { summary: "s", refs: [{ blockId: "shown" }, { blockId: "narrow-hidden" }] };
    return render(
      <RenderContext.Provider value={context}>
        <InsightView
          {...makeProps(props, { mode: mode as Mode, target: "print", tier: "print" })}
        />
      </RenderContext.Provider>,
    );
  }

  test("numbered plain text with no button, although the renderer around it is a screen one", () => {
    const line = refsLine(printCopy("wide"));
    expect(line).not.toBe("");
    expect(buttonsIn(line)).toHaveLength(0);
    expect(line).toContain("1 <bdi>Shown</bdi>");
  });

  test("a target the screen tier hides gets no number: it is not on the printed page", () => {
    const line = refsLine(printCopy("narrow"));
    expect(line).toContain("1 <bdi>Shown</bdi>");
    expect(line).toContain("<bdi>Narrow hidden</bdi>");
    expect(line).not.toContain("1 <bdi>Narrow hidden</bdi>");
  });

  describe("closed collapsible sections around the target (the page prints the live screen tree, m3.md 3.13)", () => {
    const inner = {
      id: "inner",
      type: "section",
      title: "Inner",
      props: { collapsible: true, defaultOpen: false },
      children: [md("deep", "Deep")],
    };
    const outer = {
      id: "outer",
      type: "section",
      title: "Outer",
      props: { collapsible: true },
      children: [md("shown", "Shown"), inner],
    };
    const refs = ["outer", "shown", "inner", "deep"].map((blockId) => ({ blockId }));
    const numbersFor = (
      openSections: Record<string, boolean> | undefined,
      pageTarget: "screen" | "print" = "screen",
      blocks: Record<string, unknown>[] = [outer],
      wanted: readonly { blockId: string }[] = refs,
    ) => {
      const parsed = safeParseDocument(documentOf(...blocks, insightBlock({})));
      if (!parsed.success) throw new Error("fixture does not parse");
      return resolveRefs({
        root: parsed.document.root,
        refs: wanted,
        mode: "report",
        tier: "print",
        target: "print",
        switchState: undefined,
        openSections,
        page: { tier: pageTarget === "print" ? "print" : "wide", target: pageTarget },
      }).map((view) => view.number);
    };

    test("a target inside a closed section gets no number; the closed section itself keeps its own", () => {
      expect(numbersFor(undefined)).toEqual(["1", "1", "1.1", undefined]);
    });

    test("opening the section gives the number back, closing the outer one takes away all inside it", () => {
      expect(numbersFor({ inner: true })).toEqual(["1", "1", "1.1", "1.1"]);
      expect(numbersFor({ outer: false, inner: true })).toEqual([
        "1",
        undefined,
        undefined,
        undefined,
      ]);
    });

    test("in the print tree every section is open, so the state is not read", () => {
      expect(numbersFor({ outer: false }, "print")).toEqual(["1", "1", "1.1", "1.1"]);
    });

    test("an accordion group follows the rule of the section, not the raw state entry", () => {
      const member = (id: string, child: string) => ({
        id,
        type: "section",
        title: id,
        props: { collapsible: true, accordionGroup: "g" },
        children: [md(child, child)],
      });
      const blocks = [member("a", "in-a"), member("b", "in-b")];
      const wanted = [{ blockId: "in-a" }, { blockId: "in-b" }];
      expect(numbersFor(undefined, "screen", blocks, wanted)).toEqual(["1", undefined]);
      expect(numbersFor({ b: true }, "screen", blocks, wanted)).toEqual([undefined, "2"]);
    });
  });

  test("numbers follow the screen mode's section order, like the headings printed around the copy", () => {
    const ordered = documentOf(
      {
        id: "a",
        type: "section",
        title: "A",
        props: {},
        layout: { report: { order: 2 }, dashboard: { order: 1 } },
        children: [md("shown", "Shown")],
      },
      {
        id: "b",
        type: "section",
        title: "B",
        props: {},
        layout: { report: { order: 1 }, dashboard: { order: 2 } },
        children: [md("narrow-hidden", "Other")],
      },
      insightBlock({ refs: [{ blockId: "shown" }] }),
    );
    const line = refsLine(printCopy("wide", ordered, "dashboard"));
    expect(line).toContain("1 <bdi>Shown</bdi>");
  });
});

describe("many refs into one switch", () => {
  test("the switch is resolved once, not once per ref", () => {
    const ids = Array.from({ length: 2000 }, (_, i) => `m${i}`);
    const parsed = safeParseDocument(
      documentOf({
        id: "sw",
        type: "switch",
        props: { control: "tabs" },
        children: ids.map((id) => md(id, id)),
      }),
    );
    if (!parsed.success || parsed.document.root.status !== "ok") throw new Error("root");
    const start = performance.now();
    const views = resolveRefs({
      root: parsed.document.root,
      refs: ids.map((blockId) => ({ blockId })),
      mode: "dashboard",
      tier: "wide",
      target: "screen",
      switchState: { sw: "m1" },
    });
    expect(performance.now() - start).toBeLessThan(1000);
    expect(views.flatMap((v) => (v.path === undefined ? [] : [v.blockId]))).toEqual(["m1"]);
  });
});
