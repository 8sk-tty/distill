// T2.7 accessibility: axe over every clean sample in both modes, and keyboard operation of the two interactive controls
// that exist in the clean samples (the segmented switch = role=tablist, the sortable table header = th[aria-sort] > button).
// Runs on the bare e2e page without any flag. Selectors are roles and data-* attributes only (labels are changing).
//
// Scope of axe: `[data-distill-root]`, i.e. Distill's own output. The e2e page is a bare harness (no <title> or landmarks of
// its own); page-level rules about it would be about the harness, not the product.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { manifest, manifestSampleUrl, MODES } from "../fixtures/samples.ts";

const WIDTH = 1280;
const TAGS = ["wcag2a", "wcag2aa", "wcag21aa"];
const ROOT = "[data-distill-root]";

test.use({ viewport: { width: WIDTH, height: 900 } });

async function open(page: Page, sample: string, mode: string): Promise<void> {
  // manifestSampleUrl adds cursor=paged for a sample with a cursor dataset, so axe checks the real table.
  await page.goto(manifestSampleUrl(sample, { mode, width: WIDTH }));
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");
  await page.evaluate(() => document.fonts.ready);
}

/** Press Tab until `matches` holds for the focused element (the control must be reachable within `max` presses). */
async function tabTo(page: Page, matches: (el: Element) => boolean, max = 60): Promise<void> {
  // The predicate is serialized into the page, so it must not capture anything.
  const source = matches.toString();
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    const hit = await page.evaluate((s) => {
      const el = document.activeElement;
      // oxlint-disable-next-line eslint/no-eval -- indirect eval of a test-supplied predicate source, run in the page under test
      return el !== null && el !== document.body && (0, eval)(`(${s})`)(el) === true;
    }, source);
    if (hit) return;
  }
  throw new Error(`the control was not reached with ${max} Tab presses`);
}

/** The focused element must show a focus indicator: a non-empty outline or box-shadow. */
async function expectFocusVisible(target: Locator): Promise<void> {
  await expect(target).toBeFocused();
  const style = await target.evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      outlineStyle: cs.outlineStyle,
      outlineWidth: cs.outlineWidth,
      boxShadow: cs.boxShadow,
    };
  });
  const outline = style.outlineStyle !== "none" && style.outlineWidth !== "0px";
  const shadow = style.boxShadow !== "none" && style.boxShadow !== "";
  expect(outline || shadow, `no focus indicator: ${JSON.stringify(style)}`).toBe(true);
}

// ---------------------------------------------------------------------------------------------------------------------
// axe
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Samples whose axe run found a real violation are listed here with the finding; the single test is `test.fail()` until the
 * product is fixed (the assertion is not weakened). Keyed `<sample>/<mode>`.
 */
const AXE_DEFECTS: Record<string, string> = {};

for (const sample of Object.keys(manifest.clean)) {
  for (const mode of MODES) {
    test(`axe: clean/${sample} (${mode}, ${WIDTH}px) has no WCAG 2.1 A/AA violations`, async ({
      page,
    }) => {
      // axe walks the whole rendered tree (a virtualized table, charts) and the first request of a cold vite server compiles;
      // the 30 s default timed out under 4 parallel workers.
      test.setTimeout(90_000);
      const defect = AXE_DEFECTS[`${sample}/${mode}`];
      test.fail(defect !== undefined, defect);
      await open(page, `clean/${sample}`, mode);
      const results = await new AxeBuilder({ page }).include(ROOT).withTags(TAGS).analyze();
      const summary = results.violations.map((v) => ({
        rule: v.id,
        impact: v.impact,
        nodes: v.nodes.map((n) => n.target.join(" ")),
      }));
      expect(summary, "axe violations").toEqual([]);
      // Guard against a vacuous pass: axe must have actually checked something inside the root.
      expect(results.passes.length).toBeGreaterThan(0);
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Keyboard: segmented switch (role=tablist)
// ---------------------------------------------------------------------------------------------------------------------

// The clean/kpi-dashboard switch renders a native <select> (covered by axe above); the tab strip is the `segmented` control,
// whose sample is reserved/segmented-switch.
const TABS_SAMPLE = "reserved/segmented-switch";

test.describe("keyboard: segmented switch", () => {
  const selectedTab = (page: Page) =>
    page.locator(`${ROOT} [role="tab"][aria-selected="true"]`).first();

  test("Tab reaches the selected tab, with a visible focus indicator", async ({ page }) => {
    await open(page, TABS_SAMPLE, "dashboard");
    const tabs = page.locator(`${ROOT} [role="tablist"] [role="tab"]`);
    expect(await tabs.count()).toBeGreaterThan(1);
    // Roving tabindex: exactly one tab is in the Tab order, and it is the selected one.
    await expect(page.locator(`${ROOT} [role="tab"][tabindex="0"]`)).toHaveCount(1);
    await tabTo(page, (el) => el.getAttribute("role") === "tab");
    await expectFocusVisible(selectedTab(page));
  });

  test("Arrow keys, Home and End move focus and selection (wrapping)", async ({ page }) => {
    await open(page, TABS_SAMPLE, "dashboard");
    const tabs = page.locator(`${ROOT} [role="tablist"] [role="tab"]`);
    const n = await tabs.count();
    await tabTo(page, (el) => el.getAttribute("role") === "tab");
    const first = tabs.nth(0);
    await first.focus(); // normalize the start: the sample's initial value is not part of this contract
    await page.keyboard.press("Home");
    await expect(first).toBeFocused();
    await expect(first).toHaveAttribute("aria-selected", "true");

    await page.keyboard.press("ArrowRight");
    await expect(tabs.nth(1)).toBeFocused();
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(first).toHaveAttribute("aria-selected", "false");
    await expectFocusVisible(tabs.nth(1));

    await page.keyboard.press("ArrowLeft");
    await expect(first).toBeFocused();
    await expect(first).toHaveAttribute("aria-selected", "true");

    await page.keyboard.press("ArrowLeft"); // wraps to the last
    await expect(tabs.nth(n - 1)).toBeFocused();
    await expect(tabs.nth(n - 1)).toHaveAttribute("aria-selected", "true");

    await page.keyboard.press("ArrowRight"); // wraps to the first
    await expect(first).toBeFocused();
    await page.keyboard.press("End");
    await expect(tabs.nth(n - 1)).toBeFocused();
    await expect(tabs.nth(n - 1)).toHaveAttribute("aria-selected", "true");
    // Only the focused/selected tab stays in the Tab order.
    await expect(page.locator(`${ROOT} [role="tab"][tabindex="0"]`)).toHaveCount(1);
  });

  for (const key of ["Enter", "Space"] as const) {
    test(`${key} on a focused tab selects it`, async ({ page }) => {
      await open(page, TABS_SAMPLE, "dashboard");
      const tabs = page.locator(`${ROOT} [role="tablist"] [role="tab"]`);
      await tabTo(page, (el) => el.getAttribute("role") === "tab");
      // Pick a tab that is not selected; focus it without activating (programmatic focus), then operate it with the key.
      const idx = await tabs.evaluateAll((els) =>
        els.findIndex((e) => e.getAttribute("aria-selected") !== "true"),
      );
      expect(idx).toBeGreaterThanOrEqual(0);
      const target = tabs.nth(idx);
      await target.focus();
      await expect(target).toHaveAttribute("aria-selected", "false");
      await page.keyboard.press(key);
      await expect(target).toHaveAttribute("aria-selected", "true");
      await expect(target).toBeFocused();
      await expectFocusVisible(target);
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// Keyboard: sortable table header (th[aria-sort] > button)
// ---------------------------------------------------------------------------------------------------------------------

test.describe("keyboard: sortable table header", () => {
  const sortHeaders = (page: Page) => page.locator(`${ROOT} th[aria-sort]`);

  test("Tab reaches a sort button, with a visible focus indicator", async ({ page }) => {
    await open(page, "clean/kpi-dashboard", "dashboard");
    expect(await sortHeaders(page).count()).toBeGreaterThan(0);
    await tabTo(page, (el) => el.tagName === "BUTTON" && el.closest("th[aria-sort]") !== null);
    await expectFocusVisible(page.locator(`${ROOT} th[aria-sort] button:focus`));
  });

  for (const key of ["Enter", "Space"] as const) {
    test(`${key} sorts the column and focus stays on the same header button`, async ({ page }) => {
      await open(page, "clean/kpi-dashboard", "dashboard");
      await tabTo(page, (el) => el.tagName === "BUTTON" && el.closest("th[aria-sort]") !== null);
      // The sample sorts its first column by default; one more Tab moves to the next header, which starts unsorted.
      await page.keyboard.press("Tab");
      const th = page.locator(`${ROOT} th[aria-sort]:has(button:focus)`);
      await expect(th).toHaveCount(1);
      const index = await th.evaluate((el) =>
        Array.from(el.parentElement?.children ?? []).indexOf(el),
      );
      const before = await th.getAttribute("aria-sort");
      expect(before).toBe("none");

      await page.keyboard.press(key);
      const same = sortHeaders(page).nth(index);
      await expect(same).toHaveAttribute("aria-sort", "ascending");
      // Focus is not lost after sorting: still on the button of the same column header, indicator still shown.
      const focused = same.locator("button");
      await expect(focused).toBeFocused();
      await expectFocusVisible(focused);

      await page.keyboard.press(key);
      await expect(sortHeaders(page).nth(index)).toHaveAttribute("aria-sort", "descending");
      await expect(focused).toBeFocused();
      // Every other header goes back to "none" (one sort key at a time).
      const others = await sortHeaders(page).evaluateAll(
        (els, i) => els.filter((_, j) => j !== i).map((e) => e.getAttribute("aria-sort")),
        index,
      );
      expect(others.every((v) => v === "none")).toBe(true);
    });
  }
});
