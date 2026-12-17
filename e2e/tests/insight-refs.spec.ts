// M3 T6 e2e: the insight's `refs` (m3.md 3.18) are buttons that reveal their target: they open every closed collapsible
// section on the way (outermost first, accordion siblings closed), scroll, and move focus to the target's heading.
// The document is built here and served through `docUrl` (like fixtures `unsupportedChartUrl`), so it is not a sample.
//   ins           insight at the top, refs to every target below
//   outer (closed) > inner (closed) > deep        a nested closed path
//   acc-a (open, group "g") > ins-acc, acc-a-text   the second insight lives in the member that closes
//   acc-b (closed, group "g") > acc-b-text
//   "a b#c"       a block id that is no valid CSS selector or URL fragment
//   ins-focus     refs to blocks that have no heading of their own but hold one (an untitled grid around a
//                 titled note, an untitled markdown block whose text has a heading with a link)
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const ROOT = "[data-distill-root]";
const DOC_PATH = "/__e2e__/insight-refs.json";
const ODD_ID = "a b#c";

const note = (id: string, title: string) => ({
  id,
  type: "markdown",
  title,
  props: { content: `Body of ${title}.` },
});
const section = (
  id: string,
  title: string,
  props: Record<string, unknown>,
  children: unknown[],
) => ({
  id,
  type: "section",
  title,
  props: { numbered: true, ...props },
  children,
});

const refsDocument = {
  version: "1",
  minRenderer: "0.3.0",
  meta: { title: "Insight refs", locale: "en-US" },
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "ins",
        type: "insight",
        title: "Insight",
        props: {
          summary: "Everything rests on the blocks below.",
          format: "markdown",
          refs: [
            { blockId: "deep" },
            { blockId: "inner", label: "The inner section" },
            { blockId: ODD_ID },
            { blockId: "acc-b-text" },
          ],
          reviewStatus: "ai",
        },
      },
      note(ODD_ID, "Odd id target"),
      section("outer", "Outer", { collapsible: true, defaultOpen: false }, [
        note("outer-note", "Outer note"),
        section("inner", "Inner", { collapsible: true, defaultOpen: false }, [
          note("deep", "Deep target"),
        ]),
      ]),
      section("acc-a", "Member A", { collapsible: true, defaultOpen: true, accordionGroup: "g" }, [
        {
          id: "ins-acc",
          type: "insight",
          title: "Insight in A",
          props: { summary: "Read B.", refs: [{ blockId: "acc-b-text", label: "Member B text" }] },
        },
        note("acc-a-text", "A text"),
      ]),
      section("acc-b", "Member B", { collapsible: true, defaultOpen: false, accordionGroup: "g" }, [
        note("acc-b-text", "B target"),
      ]),
      {
        id: "ins-focus",
        type: "insight",
        title: "Insight on blocks without a heading",
        props: {
          summary: "See the wrapper and the text.",
          refs: [
            { blockId: "wrap", label: "The wrapper" },
            { blockId: "text-with-heading", label: "The text" },
          ],
        },
      },
      { id: "wrap", type: "grid", children: [note("wrap-child", "Child heading")] },
      {
        id: "text-with-heading",
        type: "markdown",
        props: { content: "## See [the docs](https://example.com)\n\nBody of the text." },
      },
    ],
  },
};

async function open(page: Page, options: Parameters<typeof e2eUrl>[1] = {}, extra = "") {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: refsDocument }));
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.goto(
    `${e2eUrl("clean/pie-chart", { mode: "report", width: 1000, ...options })}&docUrl=${encodeURIComponent(DOC_PATH)}${extra}`,
  );
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");
}

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);
const ref = (page: Page, name: RegExp | string, within = "ins") =>
  block(page, within).locator("[data-distill-insight-refs] button", { hasText: name });

/** A section's own open / closed toggle: its heading comes before its children, so it is the first one in the block. */
const toggleOf = (page: Page, id: string) =>
  block(page, id).locator("button[aria-expanded]").first();

/** What has focus: its tag and the block that contains it. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return {
      tag: el?.tagName ?? null,
      text: el?.textContent?.trim() ?? "",
      block: el?.closest("[data-distill-block]")?.getAttribute("data-distill-block") ?? null,
    };
  });

test.describe("insight refs on screen", () => {
  test("refs are buttons: no href, no hash, review badge and markdown inside the insight", async ({
    page,
  }) => {
    await open(page);
    const refs = block(page, "ins").locator("[data-distill-insight-refs]");
    await expect(refs).toContainText("Evidence");
    await expect(refs.locator("button")).toHaveCount(4);
    await expect(refs.locator("a, [href]")).toHaveCount(0);
    await expect(block(page, "ins").locator("[data-review-status='ai']")).toHaveCount(0);
    // The badge shows only when the host asks for it (`reviewBadge`): off here.
    await expect(block(page, "ins")).not.toContainText("AI generated");
    const before = page.url();
    await ref(page, "Odd id target").click();
    expect(page.url()).toBe(before);
    expect(await page.evaluate(() => location.hash)).toBe("");
  });

  test("a ref in a closed nested path opens both sections, scrolls, and focuses the target heading", async ({
    page,
  }) => {
    await open(page);
    await expect(block(page, "deep")).toHaveCount(0);
    await ref(page, "Deep target").click();
    await expect(block(page, "deep")).toHaveCount(1);
    await expect(toggleOf(page, "outer")).toHaveAttribute("aria-expanded", "true");
    await expect(toggleOf(page, "inner")).toHaveAttribute("aria-expanded", "true");
    // The block sits two sections deep, so its title is an h4 (a title one level below the enclosing section heading).
    await expect
      .poll(() => focused(page))
      .toEqual({
        tag: "H4",
        text: "Deep target",
        block: "deep",
      });
    await expect(block(page, "deep").locator("h4")).toBeInViewport();
    expect(await page.evaluate(() => location.hash)).toBe("");
  });

  test("a ref to a closed section opens its ancestors and focuses the section's own toggle", async ({
    page,
  }) => {
    await open(page);
    await ref(page, "The inner section").click();
    await expect(toggleOf(page, "outer")).toHaveAttribute("aria-expanded", "true");
    // The section itself stays closed: the ref leads to it, not into it.
    await expect(toggleOf(page, "inner")).toHaveAttribute("aria-expanded", "false");
    await expect.poll(() => focused(page)).toMatchObject({ tag: "BUTTON", block: "inner" });
  });

  test("a block id with a space and a hash works", async ({ page }) => {
    await open(page);
    await ref(page, "Odd id target").click();
    await expect
      .poll(() => focused(page))
      .toEqual({
        tag: "H3",
        text: "Odd id target",
        block: ODD_ID,
      });
    expect(await page.evaluate(() => location.hash)).toBe("");
  });

  test("accordion: a ref into another member closes this one (the insight unmounts) and still focuses the target", async ({
    page,
  }) => {
    await open(page);
    await expect(block(page, "ins-acc")).toHaveCount(1);
    await ref(page, "Member B text", "ins-acc").click();
    await expect(toggleOf(page, "acc-b")).toHaveAttribute("aria-expanded", "true");
    await expect(block(page, "ins-acc")).toHaveCount(0);
    await expect(block(page, "acc-a-text")).toHaveCount(0);
    await expect
      .poll(() => focused(page))
      .toEqual({
        tag: "H3",
        text: "B target",
        block: "acc-b-text",
      });
    expect(await page.evaluate(() => location.hash)).toBe("");
  });

  test("a ref to a block that is already open just scrolls and focuses", async ({ page }) => {
    await open(page);
    await ref(page, "Odd id target").click();
    await ref(page, "Odd id target").click();
    await expect.poll(() => focused(page)).toMatchObject({ tag: "H3", block: ODD_ID });
  });

  test("focus goes to the target's own heading only: not to a block inside it, nor to a link in its text", async ({
    page,
  }) => {
    await open(page);
    // An untitled grid has no heading of its own: the titled note inside it is another block.
    await ref(page, "The wrapper", "ins-focus").click();
    await expect.poll(() => focused(page)).toMatchObject({ tag: "DIV", block: "wrap" });
    // An untitled markdown block: the heading inside its text is content, and so is the link in it.
    await ref(page, "The text", "ins-focus").click();
    await expect
      .poll(() => focused(page))
      .toMatchObject({ tag: "DIV", block: "text-with-heading" });
  });

  test("the tabindex a reveal adds goes away when focus leaves, so the page gets no stray focusable element", async ({
    page,
  }) => {
    await open(page);
    // A frame target (an untitled grid): tabindex -1 only while it holds focus.
    const wrap = block(page, "wrap");
    await expect(wrap).not.toHaveAttribute("tabindex", /.*/);
    await ref(page, "The wrapper", "ins-focus").click();
    await expect.poll(() => focused(page)).toMatchObject({ tag: "DIV", block: "wrap" });
    await expect(wrap).toHaveAttribute("tabindex", "-1");
    await ref(page, "The text", "ins-focus").focus();
    await expect(wrap).not.toHaveAttribute("tabindex", /.*/);

    // A heading target (a titled block): the same, on the heading.
    const heading = block(page, ODD_ID).locator("h3").first();
    await expect(heading).not.toHaveAttribute("tabindex", /.*/);
    await ref(page, "Odd id target").click();
    await expect.poll(() => focused(page)).toMatchObject({ tag: "H3", block: ODD_ID });
    await expect(heading).toHaveAttribute("tabindex", "-1");
    await ref(page, "Odd id target").focus();
    await expect(heading).not.toHaveAttribute("tabindex", /.*/);

    // Revealing the same block again after that still focuses it (the one-shot listener is not spent for good).
    await ref(page, "Odd id target").click();
    await expect.poll(() => focused(page)).toMatchObject({ tag: "H3", block: ODD_ID });
    await expect(heading).toHaveAttribute("tabindex", "-1");
  });

  test("the review badge sits inside the insight when the host asks for it (reviewBadge=1)", async ({
    page,
  }) => {
    await open(page, {}, "&reviewBadge=1");
    await expect(block(page, "ins").locator("[data-review-status='ai']")).toHaveCount(1);
    await expect(block(page, "ins").locator("[data-review-status='ai']")).toContainText(
      "AI generated",
    );
  });
});

test.describe("insight refs: accessibility", () => {
  for (const mode of ["report", "dashboard"] as const) {
    test(`axe: the insight with refs (${mode}) has no WCAG 2.1 A/AA violations`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await open(page, { mode });
      if (mode === "dashboard") {
        await page.locator("[data-distill-block='ins'] button[aria-expanded]").first().click();
      }
      await expect(page.locator("[data-distill-insight-refs]").first()).toBeVisible();
      const results = await new AxeBuilder({ page })
        .include(ROOT)
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(
        results.violations.map((v) => ({
          rule: v.id,
          nodes: v.nodes.map((n) => n.target.join(" ")),
        })),
      ).toEqual([]);
      expect(results.passes.length).toBeGreaterThan(0);
    });
  }
});
