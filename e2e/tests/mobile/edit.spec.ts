// M3 T7, mobile: the callout edit UI on a 390 px phone with a touch screen. The textarea is full width, the edit / preview
// pair is a tab list (not side by side), every button is a touch target of at least 44 px, the edit button is visible
// without hover (pointer: coarse), and the page does not scroll sideways.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { e2eUrl } from "../../fixtures/samples.ts";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const ROOT = "[data-distill-root]";
const BLOCK = '[data-distill-block="note-info"]';

test("callout edit at 390 px: visible button, full-width textarea, tabs, 44 px targets, no sideways scroll", async ({
  page,
}) => {
  await page.goto(`${e2eUrl("clean/m3-parts", { mode: "report" })}&editable=1`);
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true", {
    timeout: 30_000,
  });
  const block = page.locator(BLOCK);

  // pointer: coarse, no hover: the button is there to touch.
  await expect(block.locator("[data-distill-edit-actions]")).toHaveCSS("opacity", "1");
  for (const target of [
    block.locator("[data-distill-edit-button]"),
    block.locator("[data-distill-edit-menu]"),
  ]) {
    const box = await target.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
  }

  await block.locator("[data-distill-edit-button]").tap();
  const form = block.locator("[data-distill-edit-form]");
  await expect(form).toBeVisible();

  // Tabs, not two columns: the preview is a hidden panel behind the "Preview" tab.
  const tabs = form.getByRole("tab");
  await expect(tabs).toHaveCount(2);
  await expect(form.locator("[data-distill-edit-preview]")).toBeHidden();

  const field = form.locator("textarea");
  const formBox = await form.boundingBox();
  const fieldBox = await field.boundingBox();
  expect(fieldBox!.width).toBeGreaterThanOrEqual(formBox!.width * 0.9);

  for (const target of [
    ...(await tabs.all()),
    form.locator("[data-distill-edit-save]"),
    form.locator("[data-distill-edit-cancel]"),
  ]) {
    const box = await target.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
  }

  // Type, switch to the preview, see the markdown, come back with the text kept (both panels stay mounted).
  await field.fill("Mobile **bold** text.");
  await form.getByRole("tab", { name: "Preview" }).tap();
  await expect(form.locator("[data-distill-edit-preview] strong")).toHaveText("bold");
  await expect(field).toBeHidden();
  await form.getByRole("tab", { name: "Source" }).tap();
  await expect(field).toHaveValue("Mobile **bold** text.");

  const scroll = await page.evaluate(() => ({
    inner: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.inner);

  const results = await new AxeBuilder({ page })
    .include(ROOT)
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  const summary = results.violations.map((v) => ({
    rule: v.id,
    nodes: v.nodes.map((n) => n.target.join(" ")),
  }));
  expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);

  await form.locator("[data-distill-edit-save]").tap();
  await expect(block.locator("[data-distill-edit-form]")).toHaveCount(0);
  await expect(block.locator("aside strong")).toHaveText("bold");
  const log = await page.evaluate(
    () => (window as unknown as { __distill?: { edits: unknown[] } }).__distill?.edits ?? [],
  );
  expect(log).toHaveLength(1);
});

test("insight edit at 390 px: three full-width fields behind the Source tab, the preview with the list items behind Preview", async ({
  page,
}) => {
  await page.goto(`${e2eUrl("clean/m3-insight-edit", { mode: "report" })}&editable=1`);
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true", {
    timeout: 30_000,
  });
  // The sample's "Reading" section starts closed (defaultOpen: false).
  await page.getByRole("button", { name: /Reading/ }).tap();
  const block = page.locator('[data-distill-block="insight-ai"]');
  await block.locator("[data-distill-edit-button]").tap();
  const form = block.locator("[data-distill-edit-form]");
  await expect(form).toBeVisible();

  const fields = form.locator("textarea");
  await expect(fields).toHaveCount(3);
  const formBox = await form.boundingBox();
  for (const field of await fields.all()) {
    const box = await field.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(formBox!.width * 0.9);
  }
  await expect(form.locator("[data-distill-edit-preview]")).toBeHidden();

  await fields.nth(1).fill("**One**\nTwo");
  await form.getByRole("tab", { name: "Preview" }).tap();
  // Two highlights typed here, and the one concern the sample already has.
  await expect(form.locator("[data-distill-edit-preview] li")).toHaveCount(3);
  await expect(fields.nth(1)).toBeHidden();
  await form.getByRole("tab", { name: "Source" }).tap();
  await expect(fields.nth(1)).toHaveValue("**One**\nTwo");

  const scroll = await page.evaluate(() => ({
    inner: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.inner);
});
