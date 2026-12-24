// Lines in a shadow root: `@property` in a shadow root's stylesheet has no effect, so the initial values Tailwind keeps
// there (`--tw-outline-style`, `--tw-border-style`) have to come from Distill's own rules (styles/index.css).
import { expect, test } from "@playwright/test";

for (const shadow of ["", "&shadow=styled"]) {
  test(`focus rings and the trace text's border are drawn${shadow ? " in a shadow root" : ""}`, async ({
    page,
  }) => {
    await page.goto(`/e2e.html?sample=clean/kpi-dashboard&width=900&mode=dashboard${shadow}`);
    const input = page.locator("[data-distill-chart-trace]").first();
    await expect(input).toBeAttached();
    await input.focus();
    await page.keyboard.press("ArrowRight");
    const ring = page.locator("[data-distill-chart-trace-ring]").first();
    await expect(ring).toBeVisible();
    await expect(ring).toHaveCSS("outline-style", "solid");
    await expect(ring).toHaveCSS("outline-width", "2px");
    const text = page.locator("[data-distill-chart-trace-text] > span");
    await expect(text).toHaveCSS("border-top-style", "solid");
    await expect(text).toHaveCSS("border-top-width", "1px");
  });

  test(`the slide toolbar has a focus ring${shadow ? " in a shadow root" : ""}`, async ({
    page,
  }) => {
    await page.goto(`/e2e.html?sample=clean/kpi-dashboard&width=900&mode=slides${shadow}`);
    const button = page.locator("[data-distill-slides-toolbar] button:enabled").first();
    await expect(button).toBeVisible();
    await page.keyboard.press("Tab");
    await button.focus();
    await expect(button).toHaveCSS("outline-style", "solid");
    await expect(button).toHaveCSS("outline-width", "2px");
  });
}
