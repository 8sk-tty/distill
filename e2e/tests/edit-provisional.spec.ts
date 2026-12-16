// M3 T7: the provisional text of a saved edit. A host that saves somewhere else and hands the page a new document later
// (apps/playground/src/e2e/edit-provisional.tsx) leaves the renderer to show the saved text until `document` changes. The
// main e2e page (editable=1) replaces the document inside its handler, so edit.spec.ts never reaches this path.
import { expect, type Page, test } from "@playwright/test";

const ROOT = "[data-distill-root]";

test.use({ viewport: { width: 1280, height: 900 } });

const note = (page: Page) => page.locator('[data-distill-block="note-info"]');

async function open(page: Page, mode: "later" | "during" | "slow" | "switch"): Promise<void> {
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

test("restore, then mark reviewed, before the host sends a document: the second starts from what is on screen", async ({
  page,
}) => {
  await open(page, "later");
  const root = page.locator('[data-distill-block="note-edited"]');
  await expect(root.locator("aside")).toContainText("Edited note text.");
  await root.locator("[data-distill-edit-menu]").click();
  await root.getByRole("button", { name: "Restore the AI text" }).click();
  await expect(root.locator("aside")).toContainText("Original AI note text.");
  await expect(root.locator("[data-review-status]")).toHaveAttribute("data-review-status", "ai");

  await root.locator("[data-distill-edit-menu]").click();
  await root.getByRole("button", { name: "Mark as reviewed" }).click();
  // The AI text, now reviewed: not the document's own "Edited note text.", which is what an operation computed from
  // the document's props (and replacing the first stand-in) would bring back.
  await expect(root.locator("[data-review-status]")).toHaveAttribute(
    "data-review-status",
    "reviewed",
  );
  await expect(root.locator("aside")).toContainText("Original AI note text.");
  await expect(root.locator("aside")).not.toContainText("Edited note text.");
  expect(
    await page.evaluate(() =>
      (window as unknown as { __provisional: { calls: { op: string }[] } }).__provisional.calls.map(
        (c) => c.op,
      ),
    ),
  ).toEqual(["restoreOriginal", "markReviewed"]);
});

test.describe("a document that arrives while a form is open", () => {
  const warning = (page: Page) => page.locator('[data-distill-block="note-warning"]');
  const calls = (page: Page) =>
    page.evaluate(
      () => (window as unknown as { __provisional: { calls: unknown[] } }).__provisional.calls,
    );

  async function openTyped(page: Page, text: string) {
    await open(page, "later");
    const root = note(page);
    await root.locator("[data-distill-edit-button]").click();
    await root.locator("textarea").fill(text);
    return root;
  }

  test("another block at the same place gets no form, and what was typed for the first is never sent", async ({
    page,
  }) => {
    await openTyped(page, "Typed for note-info.");
    await page.getByRole("button", { name: "Deliver swapped blocks" }).click();
    // note-warning now stands where note-info was: the form (typed for note-info) is not shown over it.
    await expect(warning(page).locator("[data-distill-edit-form]")).toHaveCount(0);
    await expect(warning(page).locator("aside")).toContainText("Cost grew");
    // ... and no form of any block carries the first block's text under another block's id.
    for (const form of await page.locator("[data-distill-edit-form]").all()) {
      await expect(form).toHaveAttribute("data-block-id", "note-info");
    }
    expect(await calls(page)).toHaveLength(0);
  });

  test("a document that left the block's text alone keeps the form and what was typed, and saves it for the same block", async ({
    page,
  }) => {
    const root = await openTyped(page, "Typed and kept.");
    await page.getByRole("button", { name: "Deliver unrelated document" }).click();
    await expect(root.locator("[data-distill-edit-form]")).toBeVisible();
    await expect(root.locator("textarea")).toHaveValue("Typed and kept.");
    await root.locator("[data-distill-edit-save]").click();
    await expect(root.locator("[data-distill-edit-form]")).toHaveCount(0);
    expect(await calls(page)).toMatchObject([
      { op: "edit", blockId: "note-info", callout: { body: "Typed and kept." } },
    ]);
  });

  test("a document that changed the block's text closes the form: the typing was made on text that is gone", async ({
    page,
  }) => {
    const root = await openTyped(page, "Typed over old text.");
    await page.getByRole("button", { name: "Deliver rewritten document" }).click();
    await expect(root.locator("aside")).toContainText("Someone else rewrote this.");
    await expect(root.locator("[data-distill-edit-form]")).toHaveCount(0);
    expect(await calls(page)).toHaveLength(0);
  });
});

test.describe("a save that is still running when something else happens", () => {
  test("a document that closes the form under a running save leaves the menu disabled until the host answers", async ({
    page,
  }) => {
    await open(page, "slow");
    const root = note(page);
    await root.locator("[data-distill-edit-button]").click();
    await root.locator("textarea").fill("Saving while the document changes.");
    await root.locator("[data-distill-edit-save]").click();
    await page.getByRole("button", { name: "Deliver rewritten document" }).click();
    // The form is gone (its text was rewritten under it), but the host is still working on the save.
    await expect(root.locator("[data-distill-edit-form]")).toHaveCount(0);
    const menu = root.locator("[data-distill-edit-menu]");
    await expect(menu).toBeDisabled();
    // The host answers: the save counts as saved (nothing failed), and the menu works again.
    await expect(root.locator("[data-distill-edit-status]")).toHaveText("Saved");
    await expect(menu).toBeEnabled();
    await menu.click();
    await root.getByRole("button", { name: "Mark as reviewed" }).click();
    await expect(root.locator("[data-review-status]")).toHaveAttribute(
      "data-review-status",
      "reviewed",
    );
    await expect(root.locator("[data-distill-edit-status]")).toHaveText("Saved");
  });

  test("a block that went away while the host worked still shows the saved text when it comes back", async ({
    page,
  }) => {
    await open(page, "switch");
    const root = note(page);
    await root.locator("[data-distill-edit-button]").click();
    await root.locator("textarea").fill("Saved while the page was elsewhere.");
    await root.locator("[data-distill-edit-save]").click();
    // Only the selected tab is mounted: the other tab unmounts this block before the host answers.
    const tabs = page.getByRole("tab");
    await tabs.nth(1).click();
    await expect(note(page)).toHaveCount(0);
    await page.waitForTimeout(900);
    await tabs.nth(0).click();
    await expect(note(page).locator("aside")).toContainText("Saved while the page was elsewhere.");
  });
});
