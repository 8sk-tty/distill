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
    __claims: { diagnostics: { code: string; blockId?: string }[]; fetches: number };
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
    root.getByRole("heading").first(),
  ]) {
    expect(overlaps(mark, await box(control))).toBe(false);
  }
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
