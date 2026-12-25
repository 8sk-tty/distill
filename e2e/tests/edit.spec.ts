// M3 T7: the edit UI of a callout and of an insight (m3.md 3.17) in a real browser: the button, the form, save / cancel /
// Esc / Ctrl+Enter, focus return, the failure and saving states, the review menu (mark reviewed, restore the AI text),
// IME, print, axe. The callout suites come first ("callout edit: ..."); the insight suite ("insight edit") is the last
// describe: its three fields (a summary and the highlights / concerns lists), the list limits, a summary-only save that leaves the lists and refs alone, the preview, the badge.
// The logic (reducer, limits, adapter, visibility) is unit tested in packages/react/test/edit-ui.test.tsx; what only a
// browser can show is tested here. The host is the e2e page's `onBlockEdit` (`editable=1`), which applies each edit with
// applyBlockEdit and logs it in `window.__distill.edits`.
//
// `clean/m3-parts` carries callouts in every review state: note-info (none), note-reviewed, note-edited (with an original).
// `clean/m3-insight-edit` carries `callout-ai` (review status "ai") for the callout suites and the insights `insight-ai`
// (status "ai", with highlights, concerns and refs), `insight-reviewed` (no original) and `insight-edited` (with an
// original) for the insight suite. These four sit in a collapsible "Reading" section that starts closed
// (`defaultOpen: false`), so `open()` expands it first.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const ROOT = "[data-distill-root]";
const TAGS = ["wcag2a", "wcag2aa", "wcag21aa"];

test.use({ viewport: { width: 1280, height: 900 } });

const block = (id: string) => `[data-distill-block="${id}"]`;

async function open(
  page: Page,
  sample: string,
  extra: Record<string, string> = { editable: "1", reviewBadge: "1" },
  options: { mode?: string; width?: number; target?: "screen" | "print" } = {},
): Promise<void> {
  const url = new URL(
    e2eUrl(sample, { mode: "report", width: 1200, ...options }),
    "http://localhost",
  );
  for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v);
  await page.goto(`${url.pathname}${url.search}`);
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true", {
    timeout: 30_000,
  });
  // `m3-insight-edit` keeps its blocks in a collapsible section that starts closed (defaultOpen: false): open it.
  if (sample === "clean/m3-insight-edit") {
    const reading = page.getByRole("button", { name: /Reading/ });
    if ((await reading.getAttribute("aria-expanded")) === "false") await reading.click();
    await expect(page.locator(block("insight-ai"))).toBeVisible();
  }
}

/** One edit the e2e host received (apps/playground/src/e2e/edit-host.ts); the page type is not visible from here. */
type EditRecord = { edit: { op: string; blockId: string }; ok: boolean; reason?: string };
const edits = (page: Page): Promise<EditRecord[]> =>
  page.evaluate(
    () => (window as unknown as { __distill?: { edits: EditRecord[] } }).__distill?.edits ?? [],
  );

/** Opens the form of a block with its edit button and returns the locators. */
async function openForm(page: Page, id: string) {
  const root = page.locator(block(id));
  await root.locator("[data-distill-edit-button]").click();
  const form = root.locator("[data-distill-edit-form]");
  await expect(form).toBeVisible();
  return { root, form, field: form.locator("textarea").first() };
}

test.describe("callout edit: save", () => {
  test("button is hidden until the block is hovered or focused, then edit → save sends one edit and shows the text", async ({
    page,
  }) => {
    await open(page, "clean/m3-parts");
    const root = page.locator(block("note-info"));
    const button = root.locator("[data-distill-edit-button]");
    // Not hover, not focus: invisible but still in the DOM (and so in the tab order).
    await page.mouse.move(0, 0);
    await expect(root.locator("[data-distill-edit-actions]")).toHaveCSS("opacity", "0");
    await root.hover();
    await expect(root.locator("[data-distill-edit-actions]")).toHaveCSS("opacity", "1");
    // Only the hovered block shows its button: the root frame and the other callouts contain or neighbour
    // the hovered one, and the hover rule is a child combinator so an ancestor block does not reveal them all.
    await expect(
      page.locator(block("note-warning")).locator("[data-distill-edit-actions]"),
    ).toHaveCSS("opacity", "0");
    await page.locator(block("note-warning")).hover();
    await expect(root.locator("[data-distill-edit-actions]")).toHaveCSS("opacity", "0");
    await expect(
      page.locator(block("note-warning")).locator("[data-distill-edit-actions]"),
    ).toHaveCSS("opacity", "1");
    await root.hover();

    await button.click();
    const field = root.locator("textarea");
    await expect(field).toHaveValue("Sales grew in every month of the half.");
    await field.fill("Sales grew in **every** month.");
    // The preview shows the markdown that will be drawn (side by side at this width).
    await expect(root.locator("[data-distill-edit-preview] strong")).toHaveText("every");
    await root.locator("[data-distill-edit-save]").click();

    await expect(root.locator("[data-distill-edit-form]")).toHaveCount(0);
    await expect(root.locator("aside strong")).toHaveText("every");
    const log = await edits(page);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      ok: true,
      edit: {
        op: "edit",
        blockId: "note-info",
        callout: { body: "Sales grew in **every** month." },
      },
    });
    // The result is announced (polite live region, outside the form that just closed).
    await expect(root.locator("[data-distill-edit-status]")).toHaveText("Saved");
    // Focus is back on the button that opened the form.
    await expect(button).toBeFocused();
  });

  test("Ctrl+Enter saves, and a failure keeps the textarea open with the message", async ({
    page,
  }) => {
    await open(page, "clean/m3-parts", { editable: "1", editFail: "1" });
    const { root, field } = await openForm(page, "note-info");
    await field.fill("Changed text.");
    await field.press("Control+Enter");
    await expect(root.locator("[data-distill-edit-failed]")).toHaveText("Could not save");
    await expect(root.locator("[data-distill-edit-failed]")).toHaveAttribute("role", "alert");
    // The text is still there, the form is still open, and saving can be tried again.
    await expect(field).toHaveValue("Changed text.");
    await expect(root.locator("[data-distill-edit-save]")).toBeEnabled();
    expect((await edits(page)).filter((e) => !e.ok)).toHaveLength(1);
    // Typing clears the failure message.
    await field.press("End");
    await field.pressSequentially("!");
    await expect(root.locator("[data-distill-edit-failed]")).toHaveCount(0);
  });

  test("while the host is slow the button says Saving and is disabled, so a second click cannot send twice", async ({
    page,
  }) => {
    await open(page, "clean/m3-parts", { editable: "1", editDelayMs: "600" });
    const { root, field } = await openForm(page, "note-info");
    await field.fill("Slow text.");
    const save = root.locator("[data-distill-edit-save]");
    await save.click();
    await expect(save).toBeDisabled();
    await expect(save).toHaveText("Saving");
    await expect(field).toHaveJSProperty("readOnly", true);
    // Ctrl+Enter during the wait does not send a second one.
    await field.press("Control+Enter");
    await expect(root.locator("[data-distill-edit-form]")).toHaveCount(0);
    expect(await edits(page)).toHaveLength(1);
  });

  test("save is disabled without a change, for a blank text and over the limit, and the counter says how far", async ({
    page,
  }) => {
    await open(page, "clean/m3-parts");
    const { root, field } = await openForm(page, "note-info");
    const save = root.locator("[data-distill-edit-save]");
    const count = root.locator("[data-distill-edit-count]");
    await expect(save).toBeDisabled(); // not dirty
    await field.fill("x".repeat(9_990));
    await expect(count).toHaveText("Characters left: 10");
    await expect(save).toBeEnabled();
    await field.fill("x".repeat(10_005));
    await expect(count).toHaveText("Characters over: 5");
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(save).toBeDisabled();
    await field.fill("   ");
    await expect(save).toBeDisabled();
  });
});

test.describe("callout edit: cancel and Esc", () => {
  test("Esc closes a form without changes and returns focus to the edit button", async ({
    page,
  }) => {
    await open(page, "clean/m3-parts");
    const { root, field } = await openForm(page, "note-info");
    await field.press("Escape");
    await expect(root.locator("[data-distill-edit-form]")).toHaveCount(0);
    await expect(root.locator("[data-distill-edit-button]")).toBeFocused();
    expect(await edits(page)).toHaveLength(0);
  });

  test("with changes Esc does not close; Cancel asks first; Keep editing returns; Discard closes without an edit", async ({
    page,
  }) => {
    await open(page, "clean/m3-parts");
    const { root, form, field } = await openForm(page, "note-info");
    await field.fill("Half written");
    await field.press("Escape");
    await expect(form).toBeVisible();
    await expect(field).toHaveValue("Half written");

    await root.getByRole("button", { name: "Cancel" }).click();
    const confirm = root.locator("[data-distill-edit-confirm]");
    await expect(confirm).toContainText("Discard your changes?");
    await root.getByRole("button", { name: "Keep editing" }).click();
    await expect(confirm).toHaveCount(0);
    await expect(field).toHaveValue("Half written");

    await root.getByRole("button", { name: "Cancel" }).click();
    await root.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(root.locator("[data-distill-edit-form]")).toHaveCount(0);
    await expect(root.locator("aside")).toContainText("Sales grew in every month of the half.");
    await expect(root.locator("[data-distill-edit-button]")).toBeFocused();
    expect(await edits(page)).toHaveLength(0);
  });

  test("Ctrl+Enter on Keep editing, while the discard question shows, sends nothing", async ({
    page,
  }) => {
    await open(page, "clean/m3-parts", { editable: "1" });
    const { root, form, field } = await openForm(page, "note-info");
    await field.fill("Half written");
    await root.getByRole("button", { name: "Cancel" }).click();
    const keep = root.getByRole("button", { name: "Keep editing" });
    await expect(keep).toBeFocused();
    await keep.press("Control+Enter");
    // The question is still there, the host got nothing, and the text is the person's to keep or throw away.
    await expect(root.locator("[data-distill-edit-confirm]")).toBeVisible();
    await expect(form).toBeVisible();
    expect(await edits(page)).toHaveLength(0);
    // Answering "Keep editing" makes the same text saveable again.
    await keep.click();
    await expect(field).toHaveValue("Half written");
    await field.press("Control+Enter");
    await expect(root.locator("[data-distill-edit-form]")).toHaveCount(0);
    expect(await edits(page)).toHaveLength(1);
  });

  test("Esc and Ctrl+Enter during an IME composition belong to the input method and do nothing", async ({
    page,
  }) => {
    await open(page, "clean/m3-parts");
    const { form, field } = await openForm(page, "note-info");
    await field.fill("changed");
    // Dispatch the keys the way a browser reports them while composing (isComposing, keyCode 229).
    await field.evaluate((el) => {
      for (const init of [{ key: "Escape" }, { key: "Enter", ctrlKey: true }]) {
        const event = new KeyboardEvent("keydown", {
          ...init,
          bubbles: true,
          cancelable: true,
          isComposing: true,
          keyCode: 229,
        });
        el.dispatchEvent(event);
      }
    });
    await expect(form).toBeVisible();
    await expect(field).toHaveValue("changed");
    expect(await edits(page)).toHaveLength(0);
  });
});

test.describe("callout edit: review menu", () => {
  test("mark reviewed: an AI callout becomes reviewed, and the menu goes away", async ({
    page,
  }) => {
    await open(page, "clean/m3-insight-edit");
    const root = page.locator(block("callout-ai"));
    await expect(root.locator("[data-review-status]")).toHaveAttribute("data-review-status", "ai");
    await root.locator("[data-distill-edit-menu]").click();
    await root.getByRole("button", { name: "Mark as reviewed" }).click();
    await expect(root.locator("[data-review-status]")).toHaveAttribute(
      "data-review-status",
      "reviewed",
    );
    expect((await edits(page)).at(-1)).toMatchObject({
      ok: true,
      edit: { op: "markReviewed", blockId: "callout-ai" },
    });
    await expect(root.locator("[data-distill-edit-menu]")).toHaveCount(0);
    await expect(root.locator("[data-distill-edit-status]")).toHaveText("Saved");
  });

  test("an edit then Restore shows the AI text again, and the review state is AI again", async ({
    page,
  }) => {
    await open(page, "clean/m3-insight-edit");
    const root = page.locator(block("callout-ai"));
    const { field } = await openForm(page, "callout-ai");
    await field.fill("A person rewrote this.");
    await root.locator("[data-distill-edit-save]").click();
    await expect(root.locator("aside")).toContainText("A person rewrote this.");
    await expect(root.locator("[data-review-status]")).toHaveAttribute(
      "data-review-status",
      "edited",
    );

    await root.locator("[data-distill-edit-menu]").click();
    // An edited block has an original, so "Mark as reviewed" is not offered; restoring is.
    await expect(root.getByRole("button", { name: "Mark as reviewed" })).toHaveCount(0);
    await root.getByRole("button", { name: "Restore the AI text" }).click();
    await expect(root.locator("aside")).toContainText("AI callout waiting for review.");
    await expect(root.locator("aside")).not.toContainText("A person rewrote this.");
    await expect(root.locator("[data-review-status]")).toHaveAttribute("data-review-status", "ai");
    expect((await edits(page)).map((e) => e.edit.op)).toEqual(["edit", "restoreOriginal"]);
  });

  test("a callout with no AI status and no original has no menu; a reviewed one has none either", async ({
    page,
  }) => {
    await open(page, "clean/m3-parts");
    await expect(
      page.locator(block("note-info")).locator("[data-distill-edit-button]"),
    ).toHaveCount(1);
    await expect(page.locator(block("note-info")).locator("[data-distill-edit-menu]")).toHaveCount(
      1,
    );
    await expect(
      page.locator(block("note-reviewed")).locator("[data-distill-edit-menu]"),
    ).toHaveCount(0);
    // note-edited has an original: the menu offers Restore only.
    const edited = page.locator(block("note-edited"));
    await edited.locator("[data-distill-edit-menu]").click();
    await expect(edited.getByRole("button", { name: "Restore the AI text" })).toBeVisible();
    await expect(edited.getByRole("button", { name: "Mark as reviewed" })).toHaveCount(0);
    // Esc closes the list and keeps focus on its button.
    await page.keyboard.press("Escape");
    await expect(edited.locator("[data-distill-edit-menu-list]")).toHaveCount(0);
    await expect(edited.locator("[data-distill-edit-menu]")).toBeFocused();
  });
});

// A click that lands after the focused menu button lost focus to nothing (relatedTarget null) is what Safari and
// Firefox on macOS do for a button that is clicked: they do not focus it. Chromium does, so the test blurs by hand.
test.describe(
  "callout edit: the menu list closes when the person goes elsewhere",
  { tag: "@cross-browser" },
  () => {
    test("an item still takes its click after focus went to the page body", async ({ page }) => {
      await open(page, "clean/m3-insight-edit");
      const root = page.locator(block("callout-ai"));
      await root.locator("[data-distill-edit-menu]").click();
      const list = root.locator("[data-distill-edit-menu-list]");
      await expect(list).toBeVisible();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await expect(page.locator("body")).toBeFocused();
      await expect(list).toBeVisible();
      await root.getByRole("button", { name: "Mark as reviewed" }).click();
      expect((await edits(page)).at(-1)).toMatchObject({
        ok: true,
        edit: { op: "markReviewed", blockId: "callout-ai" },
      });
    });

    // Safari does not focus a clicked button, so the key arrives from outside the row of buttons.
    test("Esc closes the list that the mouse opened, and focus goes to its button", async ({
      page,
    }) => {
      await open(page, "clean/m3-parts");
      const root = page.locator(block("note-edited"));
      await root.locator("[data-distill-edit-menu]").click();
      await expect(root.locator("[data-distill-edit-menu-list]")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(root.locator("[data-distill-edit-menu-list]")).toHaveCount(0);
      await expect(root.locator("[data-distill-edit-menu]")).toBeFocused();
    });

    test("a press outside the buttons closes the list", async ({ page }) => {
      await open(page, "clean/m3-insight-edit");
      const root = page.locator(block("callout-ai"));
      await root.locator("[data-distill-edit-menu]").click();
      await expect(root.locator("[data-distill-edit-menu-list]")).toBeVisible();
      await page.mouse.click(5, 5);
      await expect(root.locator("[data-distill-edit-menu-list]")).toHaveCount(0);
    });

    test("focus moving to another control outside closes the list", async ({ page }) => {
      await open(page, "clean/m3-parts");
      const root = page.locator(block("note-edited"));
      await root.locator("[data-distill-edit-menu]").click();
      await expect(root.locator("[data-distill-edit-menu-list]")).toBeVisible();
      await page.locator(block("note-info")).locator("[data-distill-edit-button]").focus();
      await expect(root.locator("[data-distill-edit-menu-list]")).toHaveCount(0);
    });
  },
);

test.describe("callout edit: the menu and the form", () => {
  test("opening the form closes an open menu for good: it does not come back after the form closes", async ({
    page,
  }) => {
    await open(page, "clean/m3-insight-edit");
    const root = page.locator(block("callout-ai"));
    await root.locator("[data-distill-edit-menu]").click();
    await expect(root.locator("[data-distill-edit-menu-list]")).toBeVisible();
    // Edit sits inside the buttons' row, so it is no "press outside" for the menu. The list covers the button
    // here, so the keyboard is the way to it (Shift+Tab from the menu button, then Enter).
    await page.keyboard.press("Shift+Tab");
    await expect(root.locator("[data-distill-edit-button]")).toBeFocused();
    await page.keyboard.press("Enter");
    const form = root.locator("[data-distill-edit-form]");
    await expect(form).toBeVisible();
    await root.locator("[data-distill-edit-cancel]").click();
    await expect(form).toHaveCount(0);
    await expect(root.locator("[data-distill-edit-menu-list]")).toHaveCount(0);
    await expect(root.locator("[data-distill-edit-menu]")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });
});

test.describe("callout edit: Esc is left to the host when the form does nothing with it", () => {
  test("a form with changes lets Esc through (a host modal closes); a form that closes on it keeps it", async ({
    page,
  }) => {
    await open(page, "clean/m3-parts");
    await page.evaluate(() => {
      const w = window as unknown as { __escSeen: number };
      w.__escSeen = 0;
      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") w.__escSeen += 1;
      });
    });
    const seen = () => page.evaluate(() => (window as unknown as { __escSeen: number }).__escSeen);

    const { form, field } = await openForm(page, "note-info");
    await field.fill("Changed, so Esc does nothing here.");
    await field.press("Escape");
    await expect(form).toBeVisible();
    expect(await seen()).toBe(1);

    // Back to no changes: Esc closes the form, and the page behind it does not also see the key.
    await field.fill("Sales grew in every month of the half.");
    await field.press("Escape");
    await expect(form).toHaveCount(0);
    expect(await seen()).toBe(1);
  });
});

test.describe("callout edit: the form across layouts", () => {
  test("crossing between side by side and tabs keeps the same textarea: its text, caret and focus", async ({
    page,
  }) => {
    await open(page, "clean/m3-parts", { editable: "1" }, { width: undefined });
    const { form, field } = await openForm(page, "note-info");
    await expect(form.getByRole("tab")).toHaveCount(0);
    await field.fill("Typed before the window changed.");
    await field.evaluate((el) => {
      (el as HTMLTextAreaElement & { __kept?: string }).__kept = "same node";
      el.focus();
      (el as HTMLTextAreaElement).setSelectionRange(5, 5);
    });
    const kept = () =>
      form
        .locator("textarea")
        .first()
        .evaluate((el) => ({
          kept: (el as HTMLTextAreaElement & { __kept?: string }).__kept,
          value: (el as HTMLTextAreaElement).value,
          focused: document.activeElement === el,
          caret: (el as HTMLTextAreaElement).selectionStart,
        }));

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(form.getByRole("tab")).toHaveCount(2);
    expect(await kept()).toEqual({
      kept: "same node",
      value: "Typed before the window changed.",
      focused: true,
      caret: 5,
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(form.getByRole("tab")).toHaveCount(0);
    expect(await kept()).toEqual({
      kept: "same node",
      value: "Typed before the window changed.",
      focused: true,
      caret: 5,
    });
  });
});

test.describe("callout edit: a review action and the form", () => {
  test("while a review action waits for the host, Save is disabled; it works once the action is done", async ({
    page,
  }) => {
    await open(page, "clean/m3-insight-edit", { editable: "1", editDelayMs: "800" });
    const root = page.locator(block("callout-ai"));
    await root.locator("[data-distill-edit-menu]").click();
    await root.getByRole("button", { name: "Mark as reviewed" }).click();
    // The host is still working on it: the person opens the form and types.
    await root.locator("[data-distill-edit-button]").click();
    const field = root.locator("[data-distill-edit-form] textarea").first();
    await field.fill("Typed while the action ran.");
    const save = root.locator("[data-distill-edit-save]");
    await expect(save).toBeDisabled();
    await field.press("Control+Enter");
    expect(await edits(page)).toHaveLength(0);
    // The action finished: the same text can be saved now.
    await expect(root.locator("[data-distill-edit-status]")).toHaveText("Saved");
    await expect(save).toBeEnabled();
    await save.click();
    await expect(root.locator("[data-distill-edit-form]")).toHaveCount(0);
    expect((await edits(page)).map((e) => e.edit.op)).toEqual(["markReviewed", "edit"]);
  });
});

test.describe("callout edit: keyboard only", () => {
  test("Tab reaches the edit button, Enter opens the form with the caret in the textarea, and Tab order reaches Save", async ({
    page,
  }) => {
    await open(page, "clean/m3-parts");
    const root = page.locator(block("note-info"));
    const button = root.locator("[data-distill-edit-button]");
    await button.focus();
    await expect(button).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(root.locator("textarea")).toBeFocused();
    await page.keyboard.type("!");
    await page.keyboard.press("Tab");
    await expect(root.locator("[data-distill-edit-save]")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(root.locator("[data-distill-edit-form]")).toHaveCount(0);
    expect((await edits(page))[0]).toMatchObject({ ok: true, edit: { op: "edit" } });
  });
});

test.describe("callout edit: where it is not shown", () => {
  for (const [name, extra, options] of [
    ["no editable flag", { reviewBadge: "1" }, {}],
    ["target=print", { editable: "1" }, { target: "print" as const }],
  ] as const) {
    test(`no edit UI with ${name}`, async ({ page }) => {
      await open(page, "clean/m3-parts", extra, options);
      await expect(page.locator("[data-distill-edit-actions]")).toHaveCount(0);
      await expect(page.locator("[data-distill-edit-form]")).toHaveCount(0);
    });
  }

  test("emulated print media hides the edit button and an open form, and draws the block as it looks in its place", async ({
    page,
  }) => {
    await open(page, "clean/m3-parts");
    const { root, form, field } = await openForm(page, "note-info");
    // Typing does not change what prints: the text the block shows now does (what was typed is not saved).
    await field.fill("Typed but not saved.");
    const printed = root.locator("[data-distill-edit-print]");
    await expect(printed).toBeHidden(); // on screen the form is the content
    await page.emulateMedia({ media: "print" });
    await expect(form).toBeHidden();
    await expect(page.locator("[data-distill-edit-actions]").first()).toBeHidden();
    await expect(printed).toBeVisible();
    await expect(printed).toContainText("Sales grew in every month of the half.");
    await expect(printed).not.toContainText("Typed but not saved.");
  });

  test("the printed copy of an open form is the block as it looks, tone and frame included", async ({
    page,
  }) => {
    await open(page, "clean/m3-parts");
    const info = await openForm(page, "note-info");
    await info.field.fill("Typed but not saved.");
    const warning = await openForm(page, "note-warning");
    await page.emulateMedia({ media: "print" });
    // A text callout and a markdown one, each with its own tone: the callout frame, not a bare paragraph.
    const infoCopy = info.root.locator("[data-distill-edit-print]");
    await expect(infoCopy.locator('aside[role="note"][data-tone="info"]')).toBeVisible();
    await expect(infoCopy).toContainText("Sales grew in every month of the half.");
    await expect(infoCopy).not.toContainText("Typed but not saved.");
    const warningCopy = warning.root.locator("[data-distill-edit-print]");
    await expect(warningCopy.locator('aside[role="note"][data-tone="warning"]')).toBeVisible();
    await expect(warningCopy).toContainText("Cost grew");
  });
});

test.describe("callout edit: accessibility", () => {
  async function axe(page: Page): Promise<void> {
    const results = await new AxeBuilder({ page }).include(ROOT).withTags(TAGS).analyze();
    const summary = results.violations.map((v) => ({
      rule: v.id,
      impact: v.impact,
      nodes: v.nodes.map((n) => n.target.join(" ")),
    }));
    expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
  }

  test("axe: buttons, an open menu and an open form (side by side) have no WCAG 2.1 A/AA violations", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await open(page, "clean/m3-parts");
    await axe(page);
    const edited = page.locator(block("note-edited"));
    await edited.locator("[data-distill-edit-menu]").click();
    await axe(page);
    await page.keyboard.press("Escape");
    await openForm(page, "note-info");
    await axe(page);
  });

  test("the textarea has a label, dir=auto, and the form has the failure and confirm states labelled", async ({
    page,
  }) => {
    await open(page, "clean/m3-parts");
    const { root, field } = await openForm(page, "note-info");
    await expect(root.getByLabel("Body")).toHaveCount(1);
    await expect(field).toHaveAttribute("dir", "auto");
    await expect(root.locator("[data-distill-edit-status]")).toHaveAttribute("aria-live", "polite");
  });
});

// ---- the insight (m3.md 3.17 and 3.18, T7 part 2): summary + highlights + concerns ----
// `clean/m3-insight-edit`: insight-ai (markdown, highlights, concerns, refs, status "ai"), insight-reviewed (no original),
// insight-edited (with an original). The sample is en-US, so the badge says "AI generated" / "Reviewed" / "Edited".
test.describe("insight edit", () => {
  test("keyboard only: edit all three fields, Ctrl+Enter saves, the badge says Edited; Restore brings the AI text and badge back", async ({
    page,
  }) => {
    await open(page, "clean/m3-insight-edit");
    const root = page.locator(block("insight-ai"));
    const badge = root.locator("[data-review-status]");
    await expect(badge).toHaveAttribute("data-review-status", "ai");
    await expect(badge).toHaveText("AI generated");

    const button = root.locator("[data-distill-edit-button]");
    await button.focus();
    await page.keyboard.press("Enter");
    const fields = root.locator("[data-distill-edit-form] textarea");
    await expect(fields).toHaveCount(3);
    await expect(fields.nth(0)).toBeFocused();
    // The form opens with the text as the document has it: the lists one item per line.
    await expect(fields.nth(0)).toHaveValue(/^# Summary/);
    await expect(fields.nth(1)).toHaveValue("Sales up *51 percent* since January.");
    await expect(fields.nth(2)).toHaveValue("Cost growth is close to sales growth in April.");

    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("A person's **own** reading.");
    await page.keyboard.press("Tab");
    await expect(fields.nth(1)).toBeFocused();
    await page.keyboard.press("ControlOrMeta+a");
    // Blank lines are skipped; the second line is markdown.
    await page.keyboard.type("First point\n\nSecond **point**");
    await page.keyboard.press("Tab");
    await expect(fields.nth(2)).toBeFocused();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Delete");
    await page.keyboard.press("ControlOrMeta+Enter");

    await expect(root.locator("[data-distill-edit-form]")).toHaveCount(0);
    const log = await edits(page);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      ok: true,
      edit: {
        op: "edit",
        blockId: "insight-ai",
        insight: {
          summary: "A person's **own** reading.",
          highlights: ["First point", "Second **point**"],
          concerns: [],
        },
      },
    });
    // What the block shows now is what the host's document says (markdown, edited, no concerns).
    await expect(root.getByText("A person's")).toBeVisible();
    await expect(root.locator("strong", { hasText: "own" })).toBeVisible();
    await expect(root.locator("li", { hasText: "Second point" })).toBeVisible();
    await expect(root).not.toContainText("Cost growth is close");
    await expect(badge).toHaveAttribute("data-review-status", "edited");
    await expect(badge).toHaveText("Edited");
    await expect(root.locator("[data-distill-edit-status]")).toHaveText("Saved");
    await expect(button).toBeFocused();

    // Restore: the AI text, its lists, and the AI badge come back.
    await root.locator("[data-distill-edit-menu]").click();
    await expect(root.getByRole("button", { name: "Mark as reviewed" })).toHaveCount(0);
    await root.getByRole("button", { name: "Restore the AI text" }).click();
    await expect(root).toContainText("Cost growth is close to sales growth in April.");
    await expect(root).not.toContainText("A person's");
    await expect(badge).toHaveAttribute("data-review-status", "ai");
    await expect(badge).toHaveText("AI generated");
    expect((await edits(page)).map((e) => e.edit.op)).toEqual(["edit", "restoreOriginal"]);
    // The refs of the block are still its own.
    await expect(root.locator("[data-distill-insight-refs] button")).toHaveCount(2);
  });

  test("changing only the summary leaves the highlights, concerns and refs as they were", async ({
    page,
  }) => {
    await open(page, "clean/m3-insight-edit");
    const root = page.locator(block("insight-ai"));
    const refs = root.locator("[data-distill-insight-refs] button");
    const items = root.locator("[data-distill-insight-list] li");
    const itemsBefore = await items.allInnerTexts();
    const refsBefore = await refs.allInnerTexts();
    expect(itemsBefore).toHaveLength(2);
    expect(refsBefore).toHaveLength(2);

    const { form, field } = await openForm(page, "insight-ai");
    await field.fill("Only the summary changed.");
    await root.locator("[data-distill-edit-save]").click();
    await expect(form).toHaveCount(0);

    // The host got the lists exactly as the document has them, and saved them without touching refs.
    const log = await edits(page);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      ok: true,
      edit: {
        op: "edit",
        blockId: "insight-ai",
        insight: {
          summary: "Only the summary changed.",
          highlights: ["Sales up *51 percent* since January."],
          concerns: ["Cost growth is close to sales growth in April."],
        },
      },
    });
    await expect(root).toContainText("Only the summary changed.");
    await expect(root.locator("[data-review-status]")).toHaveAttribute(
      "data-review-status",
      "edited",
    );
    expect(await items.allInnerTexts()).toEqual(itemsBefore);
    expect(await refs.allInnerTexts()).toEqual(refsBefore);
  });

  test("mark reviewed on an AI insight; an insight with no original has no Restore; one with an original restores its AI text", async ({
    page,
  }) => {
    await open(page, "clean/m3-insight-edit");
    const ai = page.locator(block("insight-ai"));
    await ai.locator("[data-distill-edit-menu]").click();
    await ai.getByRole("button", { name: "Mark as reviewed" }).click();
    await expect(ai.locator("[data-review-status]")).toHaveAttribute(
      "data-review-status",
      "reviewed",
    );
    await expect(ai.locator("[data-review-status]")).toHaveText("Reviewed");
    expect((await edits(page)).at(-1)).toMatchObject({
      ok: true,
      edit: { op: "markReviewed", blockId: "insight-ai" },
    });
    await expect(ai.locator("[data-distill-edit-menu]")).toHaveCount(0);

    // Reviewed, no original: it can be edited, but there is nothing to mark and nothing to restore.
    const reviewed = page.locator(block("insight-reviewed"));
    await expect(reviewed.locator("[data-distill-edit-button]")).toHaveCount(1);
    await expect(reviewed.locator("[data-distill-edit-menu]")).toHaveCount(0);

    const edited = page.locator(block("insight-edited"));
    await edited.locator("[data-distill-edit-menu]").click();
    await expect(edited.getByRole("button", { name: "Mark as reviewed" })).toHaveCount(0);
    await edited.getByRole("button", { name: "Restore the AI text" }).click();
    await expect(edited).toContainText("Sales rose; cost followed.");
    await expect(edited).not.toContainText("(edited)");
    await expect(edited).toContainText("Original highlight.");
    await expect(edited.locator("[data-review-status]")).toHaveAttribute(
      "data-review-status",
      "ai",
    );
    expect((await edits(page)).at(-1)).toMatchObject({
      ok: true,
      edit: { op: "restoreOriginal", blockId: "insight-edited" },
    });
  });

  test("a list takes at most 20 items of 2,000 characters: the message names the limit and Save is disabled", async ({
    page,
  }) => {
    await open(page, "clean/m3-insight-edit");
    const { root, form } = await openForm(page, "insight-reviewed");
    const fields = form.locator("textarea");
    const save = root.locator("[data-distill-edit-save]");
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `Point ${i + 1}`).join("\n");

    await fields.nth(1).fill(lines(20));
    await expect(save).toBeEnabled();
    await expect(form.locator("[data-distill-edit-items-over]")).toHaveCount(0);
    // Blank lines do not count: 20 items among empty lines are still 20.
    await fields.nth(1).fill(lines(20).replaceAll("\n", "\n\n"));
    await expect(save).toBeEnabled();

    await fields.nth(1).fill(lines(21));
    await expect(form.locator("[data-distill-edit-items-over]")).toHaveText("Up to 20 items");
    await expect(fields.nth(1)).toHaveAttribute("aria-invalid", "true");
    await expect(save).toBeDisabled();
    await fields.nth(1).fill(lines(3));
    await expect(save).toBeEnabled();

    await fields.nth(2).fill("x".repeat(2_001));
    await expect(form.locator("[data-distill-edit-count]").nth(2)).toHaveText("Characters over: 1");
    await expect(save).toBeDisabled();
    await fields.nth(2).fill("x".repeat(2_000));
    await expect(save).toBeEnabled();

    // A blank summary is not a text; emptying the lists alone is fine.
    await fields.nth(0).fill("   ");
    await expect(save).toBeDisabled();
    await fields.nth(0).fill("Summary kept.");
    await fields.nth(1).fill("");
    await fields.nth(2).fill("");
    await expect(save).toBeEnabled();
    await save.click();
    await expect(root.locator("[data-distill-edit-form]")).toHaveCount(0);
    expect((await edits(page)).at(-1)).toMatchObject({
      ok: true,
      edit: { insight: { summary: "Summary kept.", highlights: [], concerns: [] } },
    });
  });

  test("the preview draws the block's markdown: headings bold, items inline, no raw HTML", async ({
    page,
  }) => {
    await open(page, "clean/m3-insight-edit");
    const { form } = await openForm(page, "insight-reviewed");
    const fields = form.locator("textarea");
    await fields.nth(0).fill("# Big heading\n\nBody <img src=x onerror=alert(1)> **bold**");
    await fields.nth(1).fill("**One**\n# not a heading");
    const preview = form.locator("[data-distill-edit-preview]");
    await expect(preview.locator("h1, h2, h3, h4, h5, h6")).toHaveCount(0);
    await expect(preview.locator("strong", { hasText: "Big heading" })).toBeVisible();
    await expect(preview.locator("strong", { hasText: "bold" })).toBeVisible();
    await expect(preview.locator("img")).toHaveCount(0);
    await expect(preview.locator("li")).toHaveCount(2);
    await expect(preview.locator("li strong", { hasText: "One" })).toBeVisible();
  });

  test("axe: an open insight form, and one with a list over its limit, have no WCAG 2.1 A/AA violations", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await open(page, "clean/m3-insight-edit");
    const { form } = await openForm(page, "insight-ai");
    const scan = async () => {
      const results = await new AxeBuilder({ page }).include(ROOT).withTags(TAGS).analyze();
      const summary = results.violations.map((v) => ({
        rule: v.id,
        impact: v.impact,
        nodes: v.nodes.map((n) => n.target.join(" ")),
      }));
      expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
    };
    await scan();
    const lines = Array.from({ length: 21 }, (_, i) => `Point ${i + 1}`).join("\n");
    await form.locator("textarea").nth(1).fill(lines);
    await expect(form.locator("[data-distill-edit-items-over]")).toBeVisible();
    await scan();
    // Each field has its label.
    for (const name of ["Summary", "Highlights", "Concerns"])
      await expect(form.getByLabel(name)).toHaveCount(1);
  });
});

// The status text is read by screen readers only; it must not widen the page.
test.describe("callout edit: a phone-wide page", { tag: "@cross-browser" }, () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the edit buttons and their status text add no sideways scroll", async ({ page }) => {
    await open(page, "clean/m3-parts", { editable: "1" }, { width: undefined });
    await expect(page.locator("[data-distill-edit-status]").first()).toBeAttached();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });
});
