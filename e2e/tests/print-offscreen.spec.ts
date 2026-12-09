// The offscreen copy of a button print must not change the host page's scrolling (height, width, RTL) while
// the run waits, and must still lay out for real (210mm wide, full height), because charts measure it.
import { expect, test } from "@playwright/test";

for (const dir of ["ltr", "rtl"] as const) {
  test(`button print (${dir}): the document scroll size does not grow while the copy is mounted`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      // Records the call and returns: the run stays open until `afterprint` (never sent here).
      (window as unknown as { __printCalls: number }).__printCalls = 0;
      window.print = () => void ((window as unknown as { __printCalls: number }).__printCalls += 1);
    });
    await page.goto("/e2e-print.html?fixture=pdf-button");
    await page.evaluate((d) => void (document.documentElement.dir = d), dir);
    await expect(page.locator("[data-distill-root]")).toHaveAttribute(
      "data-distill-ready",
      "true",
      { timeout: 30_000 },
    );
    // A short screen tree, so that a copy taller than the page would show up as growth of the document.
    await page.addStyleTag({ content: "[data-distill-root]{max-height:300px;overflow:hidden}" });
    const size = () =>
      page.evaluate(() => ({
        h: document.documentElement.scrollHeight,
        w: document.documentElement.scrollWidth,
        ch: document.documentElement.clientHeight,
      }));
    const before = await size();

    await page.locator("#print-button").click();
    await expect
      .poll(
        () => page.evaluate(() => (window as unknown as { __printCalls: number }).__printCalls),
        { timeout: 30_000 },
      )
      .toBe(1);

    const copy = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>("[data-distill-print-copy]");
      const r = el?.getBoundingClientRect();
      return { mounted: Boolean(el), width: r?.width ?? 0, height: r?.height ?? 0 };
    });
    expect(copy.mounted, "the copy is mounted while print() waits").toBe(true);
    // Real layout: 210mm = 793.7 px wide, and a report taller than the page (not clipped away to nothing).
    expect(copy.width).toBeGreaterThan(780);
    expect(copy.width).toBeLessThan(800);
    expect(copy.height).toBeGreaterThan(before.ch);

    const after = await size();
    expect(after.h, "document scroll height").toBe(before.h);
    expect(after.w, "document scroll width").toBe(before.w);
  });
}
