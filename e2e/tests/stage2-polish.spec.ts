// Stage 2 polish: UI messages as accessible names (insight toggle, list names, KPI ▲▼ words, table region and
// sort buttons) and the report-mode date column. The samples are ja-JP, so the names are the Japanese defaults
// of packages/react/src/i18n. Locators are roles and accessible names, never class names.
import { expect, test, type Page } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);

async function open(
  page: Page,
  sample: string,
  options: Parameters<typeof e2eUrl>[1],
  viewportWidth: number,
) {
  await page.setViewportSize({ width: viewportWidth, height: 900 });
  await page.goto(e2eUrl(sample, { width: viewportWidth, ...options }));
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
}

test.describe("accessible names from messages", () => {
  test("insight: the toggle keeps the summary in its name and its action word follows the state", async ({
    page,
  }) => {
    await open(page, "clean/monthly-report", { mode: "dashboard" }, 1280);
    const summary = block(page, "summary");
    const summaryText = (await summary
      .locator("[data-distill-settled] button span")
      .first()
      .textContent())!.trim();
    const toggle = summary.getByRole("button", { name: summaryText });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toHaveAccessibleName(`${summaryText} 詳細を表示`);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(toggle).toHaveAccessibleName(`${summaryText} 詳細を閉じる`);
  });

  test("insight: the highlights and the concerns are two named lists", async ({ page }) => {
    await open(page, "clean/monthly-report", { mode: "report" }, 1280);
    const summary = block(page, "summary");
    await expect(summary.getByRole("list", { name: "ハイライト" })).toHaveCount(1);
    await expect(summary.getByRole("list", { name: "懸念点" })).toHaveCount(1);
    await expect(summary.getByRole("list")).toHaveCount(2);
  });

  test("kpi: a rising comparison is read as 増加, a falling one as 減少, a flat one has no word (the arrows stay hidden)", async ({
    page,
  }) => {
    await open(page, "clean/kpi-dashboard", { mode: "dashboard" }, 1280);
    const items = block(page, "kpi").getByRole("listitem");
    const count = await items.count();
    const words: string[] = [];
    for (let i = 0; i < count; i++) {
      const item = items.nth(i);
      const arrows = await item.locator('[aria-hidden="true"]').allTextContents();
      // the screen-reader word is the element right after the hidden arrow (not the label or the value text)
      const spoken = await item.locator('[aria-hidden="true"] + *').allTextContents();
      const up = arrows.some((a) => a.includes("▲"));
      const down = arrows.some((a) => a.includes("▼"));
      if (up) expect(spoken).toEqual(["増加"]);
      if (down) expect(spoken).toEqual(["減少"]);
      if (!up && !down) expect(spoken).toEqual([]);
      words.push(up ? "up" : down ? "down" : "none");
    }
    // the sample really exercises a direction
    expect(words.some((w) => w !== "none")).toBe(true);
  });

  test("table: the scroll region is named by the block title and every sort button says what it sorts", async ({
    page,
  }) => {
    await open(page, "clean/monthly-report", { mode: "dashboard", rows: 300 }, 1280);
    const table = block(page, "orders-table");
    // the focusable scroll region (the card may expose a region of the same name around it)
    const scroller = table
      .getByRole("region", { name: "受注明細" })
      .and(table.locator('[tabindex="0"]'));
    await expect(scroller).toHaveCount(1);
    await expect(scroller.getByRole("table")).toHaveCount(1);
    const headers = table.locator("thead th");
    const labels = await headers.allTextContents();
    expect(labels.length).toBeGreaterThan(1);
    for (const label of labels) {
      await expect(
        table.getByRole("button", { name: `${label.replace(/[↑↓]/g, "").trim()}で並べ替え` }),
      ).toHaveCount(1);
    }
  });
});

test.describe("report mode, screen: the date column", () => {
  // 702 px is the box a 768 px viewport leaves for the report column in the playground page.
  test("the datetime column is not cut with an ellipsis at a 702 px container", async ({
    page,
  }) => {
    await open(page, "clean/monthly-report", { mode: "report", rows: 300 }, 702);
    const table = block(page, "orders-table");
    const index = (await table.locator("thead th").allTextContents()).findIndex((t) =>
      t.includes("受注日時"),
    );
    expect(index).toBeGreaterThanOrEqual(0);
    const cells = table.locator(`tbody tr:not([aria-hidden]) td:nth-child(${index + 1})`);
    await expect(cells.first()).toBeVisible();
    const clipped = await cells.evaluateAll(
      (els) => els.filter((el) => el.scrollWidth > el.clientWidth).length,
    );
    expect(clipped).toBe(0);
    const header = table.locator(`thead th:nth-child(${index + 1})`);
    expect(await header.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
  });
});
