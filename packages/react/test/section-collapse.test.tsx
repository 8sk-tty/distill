/**
 * Collapsible sections (m3.md 3.12, ADR 0004 R4), server-rendered. On screen a collapsible section has a
 * button heading and a region; a closed region is not mounted (its blocks are not drawn, so they are not
 * counted for ready), yet numbering is unchanged. In print (all three paths have `target === "print"`)
 * every section is open and has a plain heading, no button.
 */
import { describe, expect, spyOn, test } from "bun:test";
import { parseDocument } from "@8sk-tty/distill-schema";
import { renderToStaticMarkup } from "react-dom/server";
import { applyOpenSection } from "../src/containers/section-open.ts";
import { DistillRenderer } from "../src/index.ts";
import type { DistillState } from "../src/index.ts";
import * as tierModule from "../src/layout/tier.ts";
import type { Mode } from "../src/types.ts";

const md = (id: string) => ({ id, type: "markdown", props: { content: id } });
const section = (
  id: string,
  props: Record<string, unknown> | undefined,
  children: unknown[] = [md(`${id}-text`)],
  title: string | null = id.toUpperCase(),
) => ({ id, type: "section", ...(title === null ? {} : { title }), props, children });

const documentOf = (...children: unknown[]) => ({
  version: "1",
  meta: { title: "t" },
  root: { id: "root", type: "grid", children },
});

type Options = {
  mode?: Mode;
  target?: "screen" | "print";
  open?: Record<string, boolean>;
  dir?: "ltr" | "rtl" | "auto";
};

function html(
  document: unknown,
  { mode = "dashboard", target = "screen", open, dir }: Options = {},
) {
  return renderToStaticMarkup(
    <DistillRenderer
      document={document}
      mode={mode}
      target={target}
      dir={dir}
      defaultState={open ? ({ openSections: open } as Partial<DistillState>) : undefined}
    />,
  );
}

const has = (markup: string, id: string) => markup.includes(`data-distill-block="${id}"`);
const buttons = (markup: string) => markup.match(/<button[^>]*aria-expanded[^>]*>/g) ?? [];

describe("a collapsible section on screen", () => {
  const faq = documentOf(
    section("a", { collapsible: true, numbered: true }),
    section("b", { collapsible: true, defaultOpen: false, numbered: true }),
    section("c", { numbered: true }),
  );

  test("the heading holds a button with aria-expanded and aria-controls", () => {
    const markup = html(faq);
    const open = markup.match(/<h2[^>]*><button[^>]*>/g) ?? [];
    expect(open).toHaveLength(2);
    expect(open[0]).toContain('type="button"');
    expect(open[0]).toContain('aria-expanded="true"');
    expect(open[1]).toContain('aria-expanded="false"');
    const controls = /aria-controls="([^"]+)"/.exec(open[0] ?? "")?.[1];
    expect(controls).toBeTruthy();
    expect(markup).toContain(`id="${controls}"`);
  });

  test("the region is labelled by the heading", () => {
    const markup = html(faq);
    const heading = /<h2 id="([^"]+)"[^>]*><button/.exec(markup)?.[1];
    expect(heading).toBeTruthy();
    expect(markup).toMatch(new RegExp(`role="region"[^>]*aria-labelledby="${heading}"`));
  });

  test("the button is at least 44px tall", () => {
    expect(buttons(html(faq))[0]).toMatch(/min-height:\s*44px/);
  });

  test("the button text is the number and the title", () => {
    expect(html(faq)).toMatch(/<button[^>]*>(?:<span[^>]*>[^<]*<\/span>)*<span>1 A<\/span>/);
  });

  test("a closed section keeps its heading but does not draw its blocks", () => {
    const markup = html(faq);
    expect(has(markup, "a-text")).toBe(true);
    expect(has(markup, "b-text")).toBe(false);
    expect(markup).toContain("2 B");
    expect(has(markup, "c-text")).toBe(true);
  });

  test("the closed region element stays (aria-controls stays valid) and is hidden", () => {
    const markup = html(faq);
    const id = /aria-controls="([^"]+)"[^>]*>(?:<span[^>]*>[^<]*<\/span>)*<span>2 B<\/span>/.exec(
      markup,
    )?.[1];
    expect(id).toBeTruthy();
    expect(markup).toMatch(new RegExp(`id="${id}"[^>]*hidden`));
  });

  test("a closed section does not change the number of a later section", () => {
    const doc = documentOf(
      section("a", { collapsible: true, defaultOpen: false, numbered: true }),
      section("b", { numbered: true }),
    );
    expect(html(doc)).toContain("2 B");
  });

  test("a section that is not collapsible has no button and no region wrapper", () => {
    const markup = html(documentOf(section("c", { numbered: true })));
    expect(buttons(markup)).toHaveLength(0);
    expect(markup).not.toContain('role="region"');
  });

  test("the heading stays a direct child of the section element (print CSS selects it that way)", () => {
    const markup = html(documentOf(section("a", { collapsible: true })));
    expect(markup).toMatch(/<section[^>]*data-ds-section-level="1"[^>]*><h2/);
  });

  test("report mode collapses too", () => {
    const markup = html(faq, { mode: "report" });
    expect(has(markup, "b-text")).toBe(false);
    expect(buttons(markup)).toHaveLength(2);
  });
});

describe("the toggle glyph points along the inline direction", () => {
  const faq = documentOf(
    section("a", { collapsible: true }),
    section("b", { collapsible: true, defaultOpen: false }),
  );
  // the glyph is the first aria-hidden span inside each heading button
  const glyphs = (markup: string) =>
    [
      ...markup.matchAll(
        /<button[^>]*aria-expanded[^>]*><span aria-hidden="true">([^<]*)<\/span>/g,
      ),
    ].map((m) => m[1]);

  test("ltr: closed points right (\u25B8), open points down (\u25BE)", () => {
    expect(glyphs(html(faq, { dir: "ltr" }))).toEqual(["\u25BE", "\u25B8"]);
  });

  test("rtl: closed points left, toward the start of the line (\u25C2); open still points down", () => {
    expect(glyphs(html(faq, { dir: "rtl" }))).toEqual(["\u25BE", "\u25C2"]);
  });

  test("an rtl locale with dir=auto mirrors it too", () => {
    const arabic = { ...documentOf(section("a", { collapsible: true, defaultOpen: false })) };
    const markup = html({ ...arabic, meta: { title: "t", locale: "ar-SA" } }, { dir: "auto" });
    expect(glyphs(markup)).toEqual(["\u25C2"]);
  });
});

describe("defaultOpen and state.openSections", () => {
  const doc = documentOf(
    section("open", { collapsible: true }),
    section("shut", { collapsible: true, defaultOpen: false }),
  );

  test("state wins over defaultOpen, both ways", () => {
    const markup = html(doc, { open: { open: false, shut: true } });
    expect(has(markup, "open-text")).toBe(false);
    expect(has(markup, "shut-text")).toBe(true);
  });

  test("no entry means defaultOpen", () => {
    const markup = html(doc);
    expect(has(markup, "open-text")).toBe(true);
    expect(has(markup, "shut-text")).toBe(false);
  });

  test("an entry for an id that is not a collapsible section is ignored", () => {
    const markup = html(doc, { open: { "open-text": false, nothing: true } });
    expect(has(markup, "open-text")).toBe(true);
  });
});

describe("accordion group", () => {
  const doc = documentOf(
    section("a", { collapsible: true, accordionGroup: "g" }),
    section("b", { collapsible: true, accordionGroup: "g" }),
    section("c", { collapsible: true, accordionGroup: "g", defaultOpen: false }),
    section("solo", { collapsible: true }),
  );

  test("only the first defaultOpen member is open by default; others stay as they are", () => {
    const markup = html(doc);
    expect(has(markup, "a-text")).toBe(true);
    expect(has(markup, "b-text")).toBe(false);
    expect(has(markup, "c-text")).toBe(false);
    expect(has(markup, "solo-text")).toBe(true);
  });

  test("a state-opened member closes the others of its group, not other sections", () => {
    const markup = html(doc, { open: { c: true } });
    expect(has(markup, "a-text")).toBe(false);
    expect(has(markup, "c-text")).toBe(true);
    expect(has(markup, "solo-text")).toBe(true);
  });
});

describe("a collapsible section without a title", () => {
  test("is always open and has no button", () => {
    const doc = documentOf(
      section("a", { collapsible: true, defaultOpen: false }, [md("a-text")], null),
    );
    const markup = html(doc);
    expect(has(markup, "a-text")).toBe(true);
    expect(buttons(markup)).toHaveLength(0);
  });
});

describe("accordion group: only the members that render count", () => {
  const hiddenNarrow = { layout: { narrow: { hidden: true } } };
  const doc = documentOf(
    { ...section("first", { collapsible: true, accordionGroup: "g" }), ...hiddenNarrow },
    section("second", { collapsible: true, accordionGroup: "g" }),
  );

  test("wide: the first member is the open one", () => {
    const markup = html(doc);
    expect([has(markup, "first-text"), has(markup, "second-text")]).toEqual([true, false]);
  });

  test("narrow: the first member is hidden, so the one that is drawn starts open", () => {
    const stub = spyOn(tierModule, "useTier").mockImplementation(() => "narrow");
    try {
      const markup = html(doc);
      expect(markup).not.toContain('data-distill-block="first-text"');
      expect(has(markup, "second-text")).toBe(true);
      expect(buttons(markup).join("")).toContain('aria-expanded="true"');
    } finally {
      stub.mockRestore();
    }
  });
});

// Review of 8bb3f67: the state a click makes (`applyOpenSection`) goes through the renderer's sanitizer on
// the next render; an id named `__proto__` has to survive both.
describe("a section named __proto__", () => {
  const doc = documentOf(section("__proto__", { collapsible: true, defaultOpen: false }));

  test("opens when it is clicked: the state the click makes reaches the section", () => {
    expect(has(html(doc), "__proto__-text")).toBe(false);
    const clicked = applyOpenSection(
      { switch: {}, sort: {} },
      parseDocument(doc),
      "__proto__",
      true,
    );
    expect(Object.hasOwn(clicked.openSections ?? {}, "__proto__")).toBe(true);
    const markup = renderToStaticMarkup(<DistillRenderer document={doc} state={clicked} />);
    expect(has(markup, "__proto__-text")).toBe(true);
    expect(buttons(markup).join("")).toContain('aria-expanded="true"');
  });

  test("closes again when it is clicked again", () => {
    const parsed = parseDocument(doc);
    const opened = applyOpenSection({ switch: {}, sort: {} }, parsed, "__proto__", true);
    const closed = applyOpenSection(opened, parsed, "__proto__", false);
    const markup = renderToStaticMarkup(<DistillRenderer document={doc} state={closed} />);
    expect(has(markup, "__proto__-text")).toBe(false);
  });
});

describe("a nested accordion group in the renderer", () => {
  const g = { collapsible: true, accordionGroup: "g" };
  const nested = documentOf(
    section("outer", g, [md("outer-text"), section("inner", { ...g, defaultOpen: false })]),
    section("other", { ...g, defaultOpen: false }),
  );

  test("an inner section opened together with its outer one shows (the state is not cut to one)", () => {
    const state = { openSections: { outer: true, inner: true } } as Partial<DistillState>;
    const markup = renderToStaticMarkup(
      <DistillRenderer document={nested} state={{ switch: {}, sort: {}, ...state }} />,
    );
    expect([
      has(markup, "outer-text"),
      has(markup, "inner-text"),
      has(markup, "other-text"),
    ]).toEqual([true, true, false]);
  });
});

describe("print (all three paths are target print)", () => {
  const doc = documentOf(
    section("a", { collapsible: true, numbered: true }),
    section("b", { collapsible: true, defaultOpen: false, numbered: true }),
    section("c", { collapsible: true, accordionGroup: "g", defaultOpen: false }),
    section("d", { collapsible: true, accordionGroup: "g" }),
  );

  test.each(["dashboard", "report"] as const)(
    "%s: every section is open, with no button",
    (mode) => {
      const markup = html(doc, { mode, target: "print", open: { a: false, d: false } });
      for (const id of ["a", "b", "c", "d"]) expect(has(markup, `${id}-text`)).toBe(true);
      expect(buttons(markup)).toHaveLength(0);
      expect(markup).toContain("1 A");
      expect(markup).toContain("2 B");
    },
  );

  test("the heading is a plain heading directly under the section element", () => {
    const markup = html(doc, { target: "print" });
    expect(markup).toMatch(/<section[^>]*data-ds-section-level="1"[^>]*><h2[^>]*>1 A<\/h2>/);
  });
});
