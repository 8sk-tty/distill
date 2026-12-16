// M3 T7: the provisional text of a saved edit. A host that saves somewhere else and hands the page a new document later
// (apps/playground/src/e2e/edit-provisional.tsx) leaves the renderer to show the saved text until `document` changes. The
// main e2e page (editable=1) replaces the document inside its handler, so edit.spec.ts never reaches this path.
import { expect, type Page, test } from "@playwright/test";

const ROOT = "[data-distill-root]";

test.use({ viewport: { width: 1280, height: 900 } });

const note = (page: Page) => page.locator('[data-distill-block="note-info"]');

async function open(page: Page, mode: "later" | "during"): Promise<void> {
  await page.goto(`/edit-provisional.html?mode=${mode}`);
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true", {
    timeout: 30_000,
  });
}

async function saveText(page: Page, text: string): Promise<void> {
  const root = note(page);
  await root.locator("[data-distill-edit-button]").click();
  await root.locator("textarea").fill(text);
  await root.locator("[data-distill-edit-save]").click();
  await expect(root.locator("[data-distill-edit-form]")).toHaveCount(0);
}

test("the saved text shows at once, stays when the document with it arrives, and goes when an unrelated one does", async ({
  page,
}) => {
  await open(page, "later");
  await saveText(page, "Provisional text.");
  // The page was not given a new document: the text on screen is the renderer's stand-in.
  await expect(note(page).locator("aside")).toContainText("Provisional text.");
  expect(
    await page.evaluate(
      () => (window as unknown as { __provisional: { calls: unknown[] } }).__provisional.calls,
    ),
  ).toHaveLength(1);

  await page.getByRole("button", { name: "Deliver document", exact: true }).click();
  await expect(note(page).locator("aside")).toContainText("Provisional text.");

  await page.getByRole("button", { name: "Deliver unrelated document" }).click();
  await expect(note(page).locator("aside")).toContainText("Sales grew in every month of the half.");
  await expect(note(page).locator("aside")).not.toContainText("Provisional text.");
});

test("mark reviewed shows the reviewed badge at once, and the menu follows the new state", async ({
  page,
}) => {
  await open(page, "later");
  const root = note(page);
  await root.locator("[data-distill-edit-menu]").click();
  await root.getByRole("button", { name: "Mark as reviewed" }).click();
  await expect(root.locator("[data-review-status]")).toHaveAttribute(
    "data-review-status",
    "reviewed",
  );
  await expect(root.locator("[data-distill-edit-menu]")).toHaveCount(0);
  await page.getByRole("button", { name: "Deliver unrelated document" }).click();
  await expect(root.locator("[data-review-status]")).toHaveCount(0);
  await expect(root.locator("[data-distill-edit-menu]")).toHaveCount(1);
});

test("a document that arrives while the host is still saving is shown as it is: no stale stand-in is set", async ({
  page,
}) => {
  await open(page, "during");
  await saveText(page, "Lost to an older fetch.");
  await expect(note(page).locator("[data-distill-edit-status]")).toHaveText("Saved");
  await expect(note(page).locator("aside")).toContainText("Sales grew in every month of the half.");
  await expect(note(page).locator("aside")).not.toContainText("Lost to an older fetch.");
});
