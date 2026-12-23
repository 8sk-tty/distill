// example-next /initial and /initial/slides (spike S11): rows the Server Component fetched are passed
// as `initialData`, so the first load calls no resolver in the browser and hydrates without warnings.
// Needs E2E_NEXT=1 (see playwright.config.ts).
import { expect, test, type Page } from "@playwright/test";
import { nextPort } from "../playwright.config.ts";

const base = `http://localhost:${nextPort}`;

test.skip(!process.env.E2E_NEXT, "set E2E_NEXT=1 to run against apps/example-next");
// The first request compiles the route (next dev), so allow a generous timeout.
test.setTimeout(180_000);

const demo = (page: Page) =>
  page.evaluate(
    () => (window as { __distillDemo?: { calls: number; codes: string[] } }).__distillDemo,
  );

/** Opens a route and returns what the console and the page complained about. */
async function open(page: Page, path: string) {
  const complaints: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") complaints.push(message.text());
  });
  page.on("pageerror", (error) => complaints.push(error.message));
  await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded" });
  const root = page.locator("[data-distill-root]");
  await expect(root).toHaveAttribute("data-distill-ready", "true", { timeout: 120_000 });
  await expect(root).toHaveAttribute("data-distill-errors", "0");
  return complaints;
}

const hydration = (complaints: string[]) => complaints.filter((text) => /hydrat/i.test(text));

test("dashboard: the server-rendered HTML already has the rows", async ({ request }) => {
  const html = await (await request.get(`${base}/initial`, { timeout: 120_000 })).text();
  expect(html).toContain('title="ORD-10000"');
});

test("dashboard: the first load shows the server's rows without calling a resolver", async ({
  page,
}) => {
  const complaints = await open(page, "/initial");
  await expect(page.locator("[data-distill-table] tbody")).toContainText("ORD-10000");
  expect((await demo(page))?.calls ?? 0).toBe(0);
  expect((await demo(page))?.codes ?? []).not.toContain("initial_data_unused");
  expect(hydration(complaints)).toEqual([]);

  // The prefetched rows are used once: a new query goes to the browser's resolver.
  await page.getByRole("button", { name: /金額/ }).click();
  await expect.poll(async () => (await demo(page))?.calls).toBe(1);
});

test("slides: the table on the second slide also comes from initialData", async ({ page }) => {
  const complaints = await open(page, "/initial/slides");
  await page.getByRole("button", { name: /^(次へ|Next)$/ }).click();
  await expect(page.locator("[data-distill-table] tbody")).toContainText("ORD-10000");
  expect((await demo(page))?.calls ?? 0).toBe(0);
  expect((await demo(page))?.codes ?? []).not.toContain("initial_data_unused");
  expect(hydration(complaints)).toEqual([]);
});
