// Insight claims (design v1/m6.md 3.3, 6) in a real browser: the badge and its detail by keyboard and pointer, the
// 3 print routes, the edit rule, narrow and slide layouts, and axe. The comparison itself is unit tested in
// packages/schema and packages/react/test/claims-renderer.test.tsx.
// Page: apps/playground/src/e2e/claims.tsx; the last test opens the Playground itself.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";

declare global {
  interface Window {
    /** What the page records: apps/playground/src/e2e/claims.tsx. */
    __claims: {
      diagnostics: { code: string; blockId?: string; path?: (string | number)[] }[];
      fetches: number;
    };
  }
}

const ROOT = "[data-distill-root]";
const COPY = "[data-distill-print-copy]";
const BADGE = "[data-distill-claim-badge]";
const LABEL = "数値の確認";
const PDF_OPTIONS = { format: "A4", preferCSSPageSize: true, printBackground: true } as const;

const WRONG_DETAIL = [
  "北部の解約率 <b>{actual}</b>: 本文 12.4%、データ 9.1%",
  "解約率 (地域 = South): 本文 30.0%、データ 20.0%",
];

const block = (page: Page, id: string) => page.locator(`${ROOT} [data-distill-block="${id}"]`);
const badge = (page: Page, id: string) => block(page, id).locator(BADGE);

async function open(page: Page, query = ""): Promise<void> {
  await page.goto(`/claims.html${query}`);
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true", {
    timeout: 15_000,
  });
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  expect(found).not.toBeNull();
  return found!;
}

async function pdfText(page: Page): Promise<string> {
  const pages = parsePdf(await page.pdf(PDF_OPTIONS));
  return pages.flatMap((p) => p.lines.map((l) => l.text)).join("\n");
}

type Box = Awaited<ReturnType<typeof box>>;

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test("the badge is on the insights that differ, the url one once its rows are fetched", async ({
  page,
}) => {
  await open(page);
  await expect(badge(page, "wrong")).toContainText(LABEL);
  await expect(badge(page, "remote-wrong").getByRole("button")).toBeVisible();
  await expect(badge(page, "right")).toHaveCount(0);
  const codes = await page.evaluate(() =>
    window.__claims.diagnostics.map((d) => `${d.code}:${d.blockId}`),
  );
  // Once per claim, under StrictMode.
  expect(codes.filter((c) => c.startsWith("claim_")).sort()).toEqual([
    "claim_mismatch:remote-wrong",
    "claim_mismatch:wrong",
    "claim_mismatch:wrong",
  ]);
  // Top right of the block.
  const frame = await box(block(page, "wrong"));
  const mark = await box(badge(page, "wrong").getByRole("button"));
  expect(frame.x + frame.width - (mark.x + mark.width)).toBeLessThan(40);
  expect(Math.abs(mark.y - frame.y)).toBeLessThan(24);
  await page.screenshot({ path: "../.devflow/evidence/claims-badge.png" });
});

test("keyboard focus shows the detail and Escape hides it", async ({ page }) => {
  await open(page);
  const button = badge(page, "wrong").getByRole("button");
  const tooltip = badge(page, "wrong").getByRole("tooltip", { includeHidden: true });
  await expect(tooltip).toBeHidden();
  await page.locator("#print-button").focus();
  await page.keyboard.press("Tab");
  await expect(button).toBeFocused();
  await expect(tooltip).toBeVisible();
  for (const line of WRONG_DETAIL) await expect(tooltip).toContainText(line);
  await expect(tooltip.locator("b")).toHaveCount(0);
  await expect(button).toHaveAccessibleDescription(/本文 12\.4%、データ 9\.1%/);
  await page.keyboard.press("Escape");
  await expect(tooltip).toBeHidden();
  await expect(button).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(tooltip).toBeHidden();
});

// Safari ends the composition before it sends the key that cancelled it: only keyCode 229 marks that key.
test("the Escape of a conversion in the host's field leaves the detail open", async ({ page }) => {
  await open(page);
  const tooltip = badge(page, "wrong").getByRole("tooltip", { includeHidden: true });
  await badge(page, "wrong").getByRole("button").hover();
  await expect(tooltip).toBeVisible();
  const prevented = await page.evaluate(() => {
    const init = { key: "Escape", keyCode: 229, bubbles: true, cancelable: true };
    return !document.body.dispatchEvent(new KeyboardEvent("keydown", init));
  });
  expect(prevented).toBe(false);
  await expect(tooltip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tooltip).toBeHidden();
});

test("the pointer shows the detail, also over the detail itself", async ({ page }) => {
  await open(page);
  const tooltip = badge(page, "wrong").getByRole("tooltip", { includeHidden: true });
  await badge(page, "wrong").getByRole("button").hover();
  await expect(tooltip).toBeVisible();
  await tooltip.hover();
  await expect(tooltip).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(tooltip).toBeHidden();
});

test("a dismissed detail stays away while the badge keeps the focus or the pointer", async ({
  page,
}) => {
  await open(page);
  const button = badge(page, "wrong").getByRole("button");
  const tooltip = badge(page, "wrong").getByRole("tooltip", { includeHidden: true });
  // Focus stays, the pointer comes and goes.
  await button.hover();
  await button.focus();
  await page.keyboard.press("Escape");
  await page.mouse.move(0, 0);
  await expect(tooltip).toBeHidden();
  // The pointer stays, the focus goes.
  await button.hover();
  await expect(tooltip).toBeVisible();
  await page.keyboard.press("Escape");
  await button.blur();
  await expect(tooltip).toBeHidden();
  // A new focus opens it again.
  await page.mouse.move(0, 0);
  await button.focus();
  await expect(tooltip).toBeVisible();
});

for (const mode of ["dashboard", "slides"]) {
  test(`Escape hides a detail opened by the pointer alone (${mode})`, async ({ page }) => {
    await open(page, `?mode=${mode}`);
    if (mode === "slides") {
      await page.locator(`${ROOT} [data-distill-slide-box]`).focus();
      await page.keyboard.press("f");
      await expect(page.locator("[data-distill-presenting]")).toHaveCount(1);
    }
    const tooltip = badge(page, "wrong").getByRole("tooltip", { includeHidden: true });
    await badge(page, "wrong").getByRole("button").hover();
    await expect(tooltip).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tooltip).toBeHidden();
    if (mode === "slides") {
      await expect(page.locator("[data-distill-presenting]")).toHaveCount(1);
      // With the detail closed, Escape belongs to the slides again.
      await page.keyboard.press("Escape");
      await expect(page.locator("[data-distill-presenting]")).toHaveCount(0);
    }
  });
}

for (const [name, query] of [
  ["dashboard", "?editable=1"],
  ["slides", "?mode=slides&editable=1"],
] as const) {
  test(`editable (${name}): the open detail covers neither edit button, and the pointer reaches it`, async ({
    page,
  }) => {
    await open(page, query);
    const root = block(page, "wrong");
    await badge(page, "wrong").getByRole("button").hover();
    const tooltip = badge(page, "wrong").getByRole("tooltip");
    await expect(tooltip).toBeVisible();
    const detail = await box(tooltip);
    for (const control of ["[data-distill-edit-button]", "[data-distill-edit-menu]"]) {
      expect(overlaps(detail, await box(root.locator(control)))).toBe(false);
    }
    // From the badge straight down, then across into the detail.
    const mark = await box(badge(page, "wrong").getByRole("button"));
    const x = mark.x + mark.width / 2;
    await page.mouse.move(x, mark.y + mark.height / 2);
    await page.mouse.move(x, detail.y + 4, { steps: 20 });
    await page.mouse.move(detail.x + detail.width / 2, detail.y + detail.height / 2, {
      steps: 20,
    });
    await expect(tooltip).toBeVisible();
    await page.screenshot({ path: `../.devflow/evidence/claims-editable-${name}.png` });
  });
}

test("slides: 20 mismatches low on the slide stay inside it and scroll by the arrow keys", async ({
  page,
}) => {
  await open(page, "?mode=slides&case=many");
  const slide = page.locator(`${ROOT} [data-distill-slide]`).first();
  const button = badge(page, "wrong").getByRole("button");
  await expect(button).toBeVisible();
  const frame = await box(slide);
  expect((await box(button)).y).toBeGreaterThan(frame.y + frame.height / 2);
  await button.focus();
  const tooltip = badge(page, "wrong").getByRole("tooltip");
  const detail = await box(tooltip);
  expect(detail.y).toBeGreaterThanOrEqual(frame.y);
  expect(detail.y + detail.height).toBeLessThanOrEqual(frame.y + frame.height);
  // Nothing clips it: what is on top at its edges is the detail.
  expect(
    await tooltip.evaluate((element) => {
      const r = element.getBoundingClientRect();
      return [r.top + 2, r.bottom - 2].every((y) =>
        element.contains(document.elementFromPoint(r.left + r.width / 2, y)),
      );
    }),
  ).toBe(true);
  const scrolled = () => tooltip.evaluate((element) => element.scrollTop);
  await page.screenshot({ path: "../.devflow/evidence/claims-slides-many.png" });
  await page.keyboard.press("ArrowDown");
  await expect.poll(scrolled).toBeGreaterThan(0);
  for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowDown");
  await expect(tooltip.locator("p").last()).toBeInViewport();
  const end = await scrolled();
  await page.keyboard.press("ArrowUp");
  await expect.poll(scrolled).toBeLessThan(end);
  await expect(button).toBeFocused();
});

test("dashboard: a long list of mismatches is limited in height and scrolls", async ({ page }) => {
  await open(page, "?case=many");
  await badge(page, "wrong").getByRole("button").focus();
  const tooltip = badge(page, "wrong").getByRole("tooltip");
  expect((await box(tooltip)).height).toBeLessThanOrEqual(260);
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => tooltip.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  const result = await new AxeBuilder({ page }).include(`[data-distill-block="wrong"]`).analyze();
  expect(result.violations).toEqual([]);
  // Tab moves into the list, which keeps it open; Escape closes it and returns to the badge.
  await page.keyboard.press("Tab");
  await expect(tooltip).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(badge(page, "wrong").getByRole("tooltip", { includeHidden: true })).toBeHidden();
  await expect(badge(page, "wrong").getByRole("button")).toBeFocused();
});

/** The badge lies inside the card and on no text of the block. */
async function expectBadgeClear(page: Page): Promise<void> {
  const root = block(page, "wrong");
  const mark = await box(badge(page, "wrong").getByRole("button"));
  const card = await box(root.locator("[data-ds-card]"));
  expect(mark.y).toBeGreaterThanOrEqual(card.y);
  expect(mark.x + mark.width).toBeLessThanOrEqual(card.x + card.width);
  const texts = await root.locator("[data-ds-card]").evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const out: { x: number; y: number; width: number; height: number }[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement?.closest("[class~='ds:sr-only']")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      // A truncated line is cut at the box that holds it.
      const limit = node.parentElement!.getBoundingClientRect();
      for (const r of range.getClientRects()) {
        const right = Math.min(r.right, limit.right);
        out.push({ x: r.x, y: r.y, width: right - r.x, height: r.height });
      }
    }
    return out;
  });
  expect(texts.length).toBeGreaterThan(0);
  expect(texts.filter((text) => overlaps(mark, text))).toEqual([]);
}

for (const width of [1280, 375]) {
  for (const kind of ["notitle", "long"]) {
    for (const mode of ["dashboard", "report", "slides"]) {
      test(`the badge is inside the card and on no text: ${kind}, ${mode}, ${width} px`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 800 });
        await open(page, `?mode=${mode}&case=${kind}`);
        await expectBadgeClear(page);
        if (kind === "notitle" && mode === "slides" && width === 1280) {
          await page.screenshot({ path: "../.devflow/evidence/claims-slides-notitle.png" });
        }
      });
    }
  }
}

test("no badge without showClaimWarnings; the diagnostics are still sent", async ({ page }) => {
  await open(page, "?warnings=off");
  await expect(block(page, "remote-table").locator("tbody tr")).toHaveCount(2);
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__claims.diagnostics.filter((d) => d.code === "claim_mismatch").length,
      ),
    )
    .toBe(3);
  await expect(page.locator(BADGE)).toHaveCount(0);
});

test('print route `target="print"`: no badge', async ({ page }) => {
  await open(page, "?target=print");
  await expect(page.getByText("北部の解約率は").first()).toBeVisible();
  await expect(page.locator(BADGE)).toHaveCount(0);
  expect(await pdfText(page)).not.toContain(LABEL);
});

for (const mode of ["dashboard", "slides"]) {
  test(`print route print button (${mode}): no badge`, async ({ page }) => {
    await page.addInitScript(() => {
      window.print = () => void document.body.setAttribute("data-printed", "");
    });
    await open(page, `?mode=${mode}`);
    await expect(badge(page, "wrong").getByRole("button")).toBeVisible();
    await page.locator("#print-button").click();
    await expect(page.locator("body")).toHaveAttribute("data-printed", "");
    await expect(page.locator(COPY)).toContainText("北部の解約率は");
    await expect(page.locator(`${COPY} ${BADGE}`)).toHaveCount(0);
    expect(await pdfText(page)).not.toContain(LABEL);
  });

  test(`print route Ctrl+P (${mode}): no badge, and it is back on screen`, async ({ page }) => {
    await open(page, `?mode=${mode}`);
    await expect(badge(page, "wrong").getByRole("button")).toBeVisible();
    // `page.pdf()` fires `beforeprint`, as Ctrl+P does.
    const text = await pdfText(page);
    expect(text).toContain("12.4%");
    expect(text).not.toContain(LABEL);
    await expect(badge(page, "wrong").getByRole("button")).toBeVisible();
  });
}

test("an edited text is not compared; restoring the AI text compares again", async ({ page }) => {
  await open(page, "?editable=1");
  const root = block(page, "wrong");
  await expect(badge(page, "wrong").getByRole("button")).toBeVisible();
  await root.locator("[data-distill-edit-button]").click();
  const form = root.locator("[data-distill-edit-form]");
  await form.locator("textarea").first().fill("直した本文。");
  await form.locator("textarea").first().press("ControlOrMeta+Enter");
  await expect(root).toContainText("直した本文。");
  await expect(form).toHaveCount(0);
  await expect(badge(page, "wrong")).toHaveCount(0);
  await root.locator("[data-distill-edit-menu]").click();
  await root.locator("[data-distill-edit-menu-list] [data-distill-edit-action]").last().click();
  await expect(badge(page, "wrong").getByRole("button")).toBeVisible();
});

test("375 px: no overflow, and the badge covers none of the header controls", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await open(page, "?editable=1");
  const root = block(page, "wrong");
  await root.hover();
  const button = badge(page, "wrong").getByRole("button");
  const mark = await box(button);
  for (const control of [
    root.locator("[data-distill-edit-button]"),
    root.locator("[data-distill-edit-menu]"),
    root.locator("[data-review-status]"),
  ]) {
    expect(overlaps(mark, await box(control))).toBe(false);
  }
  // The heading's box runs under the badge; its text does not.
  await expectBadgeClear(page);
  await button.focus();
  const tooltip = await box(badge(page, "wrong").getByRole("tooltip"));
  expect(tooltip.x).toBeGreaterThanOrEqual(0);
  expect(tooltip.x + tooltip.width).toBeLessThanOrEqual(375);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await page.screenshot({ path: "../.devflow/evidence/claims-375.png" });
});

test("slides: the badge is not clipped and does not change the insight's height", async ({
  page,
}) => {
  await open(page, "?mode=slides&warnings=off");
  const without = await box(block(page, "wrong"));
  await open(page, "?mode=slides");
  const button = badge(page, "wrong").getByRole("button");
  await expect(button).toBeVisible();
  expect((await box(block(page, "wrong"))).height).toBe(without.height);
  // What is on top at the edges of the badge and of its open detail is that element: nothing clips or covers it.
  const onTop = (target: Locator) =>
    target.evaluate((element) => {
      const r = element.getBoundingClientRect();
      return [r.top + 2, r.bottom - 2].every((y) =>
        element.contains(document.elementFromPoint(r.left + r.width / 2, y)),
      );
    });
  expect(await onTop(button)).toBe(true);
  await button.focus();
  expect(await onTop(badge(page, "wrong").getByRole("tooltip"))).toBe(true);
  await page.screenshot({ path: "../.devflow/evidence/claims-slides.png" });
});

test("slides, editable: the badge covers none of the header controls", async ({ page }) => {
  await open(page, "?mode=slides&editable=1");
  const root = block(page, "wrong");
  await root.hover();
  const mark = await box(badge(page, "wrong").getByRole("button"));
  for (const control of [
    root.locator("[data-distill-edit-button]"),
    root.locator("[data-distill-edit-menu]"),
    root.locator("[data-review-status]"),
  ]) {
    expect(overlaps(mark, await box(control))).toBe(false);
  }
  // The heading is as wide as the card: what counts is its text.
  const text = await root
    .getByRole("heading")
    .first()
    .evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect().toJSON() as Box;
    });
  expect(overlaps(mark, text)).toBe(false);
});

test("axe: the badge and its open detail", async ({ page }) => {
  await open(page);
  await badge(page, "wrong").getByRole("button").focus();
  await expect(badge(page, "wrong").getByRole("tooltip")).toBeVisible();
  // The insight only: the table beside it names a region and a section alike, which axe reports by itself.
  const result = await new AxeBuilder({ page }).include(`[data-distill-block="wrong"]`).analyze();
  expect(result.violations).toEqual([]);
});

const overflows = (page: Page) =>
  page.evaluate(() =>
    window.__claims.diagnostics
      .filter((d) => d.code === "slide_block_overflow")
      .map((d) => d.blockId),
  );

/** Time for a plan made again to be drawn and its late diagnostics sent. */
const settle = (page: Page) => page.waitForTimeout(500);

const titleWidth = (page: Page) =>
  block(page, "wrong")
    .locator("[data-ds-block-title]")
    .evaluate((element) => (element as HTMLElement).offsetWidth);

const titleLines = (page: Page) =>
  block(page, "wrong")
    .getByRole("heading")
    .first()
    .evaluate((element) =>
      Math.round(
        (element as HTMLElement).offsetHeight / parseFloat(getComputedStyle(element).lineHeight),
      ),
    );

test("slides, editable with onBlockEdit: the plan has the room the slide draws", async ({
  page,
}) => {
  await open(page, "?mode=slides&case=fit&warnings=off");
  // A 16 px character each: the title fits beside the narrow room (about 100 px), not the wide one (215).
  const n = Math.floor(((await titleWidth(page)) - 150) / 16);
  await open(page, `?mode=slides&case=fit&editable=1&n=${n}`);
  await expect(badge(page, "wrong").getByRole("button")).toBeVisible();
  await settle(page);
  expect(await titleLines(page)).toBe(2);
  expect(await overflows(page)).toEqual([]);
});

/** The space between each item of the slide and the next: 16 px when planned as tall as drawn. */
const itemGaps = (page: Page) =>
  page.locator("[data-distill-slide-item]").evaluateAll((elements) => {
    const items = elements as HTMLElement[];
    return items
      .slice(1)
      .map((item, i) => item.offsetTop - items[i]!.offsetTop - items[i]!.offsetHeight);
  });

for (const [name, kind] of [
  ["", "fit"],
  [", of a row with a custom block too", "kept"],
] as const) {
  test(`slides: showClaimWarnings turned on makes a new plan${name}`, async ({ page }) => {
    await open(page, `?mode=slides&case=${kind}&warnings=off`);
    // Fits one line without the room, not with the narrow one.
    const n = Math.floor(((await titleWidth(page)) - 40) / 16);
    await open(page, `?mode=slides&case=${kind}&toggle=1&n=${n}`);
    expect(await titleLines(page)).toBe(1);
    await page.locator("#warnings-button").click();
    await expect(badge(page, "wrong").getByRole("button")).toBeVisible();
    await settle(page);
    expect(await titleLines(page)).toBe(2);
    expect(await overflows(page)).toEqual([]);
    expect(await itemGaps(page)).toEqual([16]);
  });
}

for (const host of ["pass", "row"]) {
  for (const mode of ["dashboard", "report", "slides"]) {
    for (const kind of ["long", "fit&n=6"]) {
      test(`blockHeader slot (${host}, ${mode}, ${kind}): the title does not move and is not covered`, async ({
        page,
      }) => {
        const query = `?mode=${mode}&case=${kind}&header=${host}`;
        /** Where the title starts in the card. */
        const start = async () => {
          const card = await box(block(page, "wrong").locator("[data-ds-card]"));
          const heading = await box(block(page, "wrong").getByRole("heading").first());
          return { x: heading.x - card.x, y: heading.y - card.y };
        };
        await open(page, `${query}&warnings=off`);
        const without = await start();
        await open(page, query);
        await expect(badge(page, "wrong").getByRole("button")).toBeVisible();
        expect(await start()).toEqual(without);
        await expectBadgeClear(page);
      });
    }
  }
}

for (const [name, id, query] of [
  ["a following badge", "below", "?case=covered"],
  ["a sticky table header", "long-table", "?case=sticky"],
] as const) {
  test(`the open detail is above ${name}`, async ({ page }) => {
    await open(page, query);
    const button = badge(page, "wrong").getByRole("button");
    await button.focus();
    const tooltip = badge(page, "wrong").getByRole("tooltip");
    await expect(tooltip).toBeVisible();
    const under =
      id === "below"
        ? badge(page, id).getByRole("button")
        : block(page, id).locator("thead th").last();
    const a = await box(tooltip);
    const b = await box(under);
    expect(overlaps(a, b)).toBe(true);
    const point = {
      x: (Math.max(a.x, b.x) + Math.min(a.x + a.width, b.x + b.width)) / 2,
      y: (Math.max(a.y, b.y) + Math.min(a.y + a.height, b.y + b.height)) / 2,
    };
    expect(
      await tooltip.evaluate(
        (element, at) => element.contains(document.elementFromPoint(at.x, at.y)),
        point,
      ),
    ).toBe(true);
    // Closed, the badge's anchor is back where it was.
    await button.blur();
    await expect(tooltip).toHaveCount(0);
    expect(await badge(page, "wrong").evaluate((e) => getComputedStyle(e).zIndex)).toBe("10");
  });
}

test("Escape closes only the detail while an edit form is open, then reaches the form", async ({
  page,
}) => {
  await open(page, "?editable=1");
  const root = block(page, "wrong");
  const form = root.locator("[data-distill-edit-form]");
  const tooltip = badge(page, "remote-wrong").getByRole("tooltip", { includeHidden: true });
  const hover = async () => {
    await page.mouse.move(0, 0);
    await badge(page, "remote-wrong").getByRole("button").hover();
    await expect(tooltip).toBeVisible();
  };
  // Unchanged, Esc closes the form: not with the Esc that closes the detail.
  await root.locator("[data-distill-edit-button]").click();
  await hover();
  await page.keyboard.press("Escape");
  await expect(tooltip).toBeHidden();
  await settle(page);
  await expect(form).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  // With changed text the form keeps itself open on Esc, and its discard question is not answered early.
  await root.locator("[data-distill-edit-button]").click();
  await form.locator("textarea").first().fill("直した本文。");
  await form.locator("[data-distill-edit-cancel]").click();
  const asked = form.locator("[data-distill-edit-confirm]");
  await expect(asked).toBeVisible();
  await hover();
  await page.keyboard.press("Escape");
  await expect(tooltip).toBeHidden();
  await settle(page);
  await expect(asked).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(asked).toHaveCount(0);
});

// Both listen for the key outside their own elements. After a click in Safari the focus is on the body; here
// it is put there by hand, so that Chromium takes the same path.
for (const shadow of ["", "&shadow=1"]) {
  for (const first of ["the menu", "the detail"] as const) {
    test(
      `Escape closes only the detail before the edit menu, ${first} opened first${shadow && ", in a shadow root"}`,
      { tag: "@cross-browser" },
      async ({ page }) => {
        await open(page, `?editable=1${shadow}`);
        const menu = block(page, "wrong").locator("[data-distill-edit-menu]");
        const list = block(page, "wrong").locator("[data-distill-edit-menu-list]");
        const tooltip = badge(page, "remote-wrong").getByRole("tooltip", { includeHidden: true });
        const hover = async () => {
          await badge(page, "remote-wrong").getByRole("button").hover();
          await expect(tooltip).toBeVisible();
        };
        const blur = () =>
          page.evaluate(() => {
            let active = document.activeElement;
            while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
            (active as HTMLElement | null)?.blur();
          });
        if (first === "the menu") {
          await menu.click();
          await blur();
          await hover();
        } else {
          await hover();
          // By key: the pointer stays on the badge.
          await menu.press("Enter");
          await blur();
        }
        await expect(list).toBeVisible();
        await expect(tooltip).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(tooltip).toBeHidden();
        await settle(page);
        await expect(list).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(list).toHaveCount(0);
      },
    );
  }
}

// The box of a cut table cell (ui/full-text.ts) listens on the window too, and stays open when the focus moves.
test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 900, height: 600 } });

  for (const shadow of ["", "&shadow=1"]) {
    test(
      `Escape closes the box of a cut cell, then the detail${shadow && ", in a shadow root"}`,
      { tag: "@cross-browser" },
      async ({ page }) => {
        await open(page, `?case=cut${shadow}`);
        const full = page.locator("[data-distill-full-text]");
        const tooltip = badge(page, "wrong").getByRole("tooltip", { includeHidden: true });
        await block(page, "cut-table").locator("tbody td").first().tap();
        await expect(full).toBeVisible();
        // As Tab to a badge in view: nothing scrolls, so the box stays.
        await badge(page, "wrong")
          .getByRole("button")
          .evaluate((e: HTMLElement) => e.focus({ preventScroll: true }));
        await expect(tooltip).toBeVisible();
        await settle(page);
        await expect(full).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(full).toHaveCount(0);
        await settle(page);
        await expect(tooltip).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(tooltip).toBeHidden();
      },
    );
  }
});

test("shadow root: Escape in a scrolling detail returns the focus to the badge", async ({
  page,
}) => {
  await open(page, "?case=many&shadow=1");
  const button = badge(page, "wrong").getByRole("button");
  await button.focus();
  const tooltip = badge(page, "wrong").getByRole("tooltip");
  await expect(tooltip).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(tooltip).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(badge(page, "wrong").getByRole("tooltip", { includeHidden: true })).toBeHidden();
  await expect(button).toBeFocused();
});

test("slides: a block `when` hides does not shift the paths of the claims", async ({ page }) => {
  const paths = () =>
    page.evaluate(() =>
      window.__claims.diagnostics
        .filter((d) => d.code === "claim_mismatch")
        .map((d) => `${d.blockId}:${d.path!.join(".")}`)
        .sort(),
    );
  const expected = [
    "a:root.children.1.props.claims.0",
    "b:root.children.2.props.claims.0",
    "inline:root.children.3.props.claims.0",
  ];
  await open(page, "?mode=slides&case=when");
  // Every slide is drawn once, so that each insight is checked.
  const walk = async () => {
    await page.locator(`${ROOT} [data-distill-slide-box]`).focus();
    await page.keyboard.press("Home");
    for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
    await settle(page);
  };
  await walk();
  await expect.poll(paths).toEqual(expected);
  await page.locator("#show-button").click();
  await settle(page);
  await walk();
  expect(await paths()).toEqual(expected);
});

test("the Playground passes showClaimWarnings", async ({ page }) => {
  const column = { key: "n", label: "n", type: "number" };
  const claims = [{ dataset: "d", where: { n: 1 }, field: "n", value: 2 }];
  const document = {
    version: "1",
    meta: { title: "claims", locale: "ja-JP" },
    datasets: { d: { type: "inline", columns: [column], rows: [{ n: 1 }] } },
    root: {
      id: "root",
      type: "grid",
      children: [{ id: "i", type: "insight", props: { summary: "2 でした。", claims } }],
    },
  };
  await page.goto("/");
  await page.getByTestId("json-editor").fill(JSON.stringify(document));
  await expect(page.locator(BADGE).getByRole("button")).toBeVisible();
});
