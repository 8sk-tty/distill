// The exported blocks mounted bare (inside the block environment, no <DistillRenderer>, so no render context): they must
// render, raise no page error or console error, and have run their effects. The server-render test
// (packages/react/test/blocks-bare-render.test.tsx) never runs effects, so the no-context branch of `useBlockDiagnostic`
// (blocks/diagnostic-path.ts: nothing to report to, do nothing) is only reached here. packages/react/test has no DOM
// environment and adding one is a new dependency, hence Playwright. Page: apps/playground/bare-blocks.html.
import { expect, test } from "@playwright/test";

test("blocks mounted bare render, run their effects and raise no error", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console.error: ${message.text()}`);
  });

  await page.goto("/bare-blocks.html");

  // chart: the line chart draws a path, and the pie draws the three slices that can be drawn (the fourth value is
  // negative: chart_value_skipped is reported from an effect, which has nowhere to go and must not break the drawing).
  const line = page.getByTestId("bare-chart-line");
  await expect(line.locator("svg.recharts-surface").first()).toBeVisible();
  await expect(line.locator("path.recharts-line-curve").first()).toBeVisible();
  const pie = page.getByTestId("bare-chart-pie");
  await expect(pie.locator("path.recharts-sector")).toHaveCount(3);

  // image: the data URI is an <img>; the blocked one keeps its frame with the alt text and the message, no <img>.
  await expect(page.getByTestId("bare-image-ok").locator("img")).toHaveCount(1);
  const blocked = page.getByTestId("bare-image-blocked");
  await expect(blocked.locator('[data-distill-image-state="blocked"]')).toBeVisible();
  await expect(blocked).toContainText("Blocked figure");
  await expect(blocked.locator("img")).toHaveCount(0);

  // The image block settles from an effect (right after its diagnostic effect): the effects ran. StrictMode runs
  // effects twice in development, so a block may settle more than once: compare the distinct statuses.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const { settled } = (
            window as unknown as { __bare: { settled: Record<string, string[]> } }
          ).__bare;
          return Object.fromEntries(
            Object.entries(settled).map(([id, list]) => [id, [...new Set(list)]]),
          );
        }),
      { message: "effects of the image block" },
    )
    .toMatchObject({ "image-blocked": ["error"], "image-ok": ["success"] });

  // kpi_grid: four comparisons on one card, the fourth is cut (kpi_comparisons_truncated is reported from an effect).
  const kpi = page.getByTestId("bare-kpi");
  await expect(kpi).toContainText("Sales");
  await expect(kpi).toContainText("C3");
  await expect(kpi).not.toContainText("C4");

  // table: a grouped table on inline data shows its group headings and rows.
  const table = page.getByTestId("bare-table");
  await expect(table).toContainText("Bare table");
  await expect(table).toContainText("North Plant");
  await expect(table).toContainText("Harbor");

  expect(problems).toEqual([]);
});
