// When a slot that threw gets another chance (design v1/m5.md 3.3), in a real browser: error boundaries do not run
// in the server rendering the bun tests use. Page: apps/playground/src/e2e/slot-reset.tsx.
import { expect, test, type Page } from "@playwright/test";

declare global {
  interface Window {
    __slot: { attempts: number; events: number; broken: boolean };
  }
}

const read = (page: Page) => page.evaluate(() => ({ ...window.__slot }));
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

async function openThrown(page: Page): Promise<void> {
  await page.goto("/slot-reset.html");
  await expect(page.getByTestId("default")).toBeVisible();
  await expect.poll(async () => (await read(page)).events).toBe(1);
  // From here on the slot would render, if it were tried again.
  await page.evaluate(() => {
    window.__slot.broken = false;
  });
}

test("a different slot component is tried and shown", async ({ page }) => {
  await openThrown(page);
  await press(page, "swap");
  await expect(page.getByTestId("custom")).toHaveText("other");
  await expect(page.getByTestId("default")).toHaveCount(0);
});

test("the same component is not tried again on an unrelated re-render", async ({ page }) => {
  await openThrown(page);
  const { attempts } = await read(page);
  const renders = Number(await page.getByTestId("renders").textContent());
  await press(page, "rerender");
  await expect(page.getByTestId("renders")).toHaveText(String(renders + 1));
  await expect(page.getByTestId("default")).toBeVisible();
  expect((await read(page)).attempts).toBe(attempts);
});

for (const [button, text] of [
  ["tier", "flaky narrow dashboard"],
  ["mode", "flaky wide report"],
  ["document", "flaky wide dashboard"],
] as const) {
  test(`a new ${button} gives the same component another chance`, async ({ page }) => {
    await openThrown(page);
    await press(page, button);
    await expect(page.getByTestId("custom")).toHaveText(text);
  });
}

test("an inline component that always throws is reported once and does not loop", async ({
  page,
}) => {
  await page.goto("/slot-reset.html?inline=1");
  await expect(page.getByTestId("default")).toBeVisible();
  // The host re-rendered from the event, which made a new component.
  await expect(page.getByTestId("renders")).toHaveText("1");
  await press(page, "rerender");
  await expect(page.getByTestId("renders")).toHaveText("2");
  await expect(page.getByTestId("default")).toBeVisible();
  const { attempts, events } = await read(page);
  expect(events).toBe(1);
  // Settled: no further render attempt without a new render of the host.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  expect((await read(page)).attempts).toBe(attempts);
});
