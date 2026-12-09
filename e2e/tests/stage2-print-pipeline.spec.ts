// T2.1: the button-print pipeline (useDistillPrint) and the direct target="print" marker.
// `window.print` is stubbed (it records what the page looked like at the moment of the call) and
// `afterprint` / "the user returns" are dispatched by the spec. Locators are scoped by the copy's
// wrapper: the screen tree and the copy contain the same blocks.
import { expect, test, type Page } from "@playwright/test";

const PRINTING = "html[data-distill-printing]";
const COPY = "[data-distill-print-copy]";

interface PrintCall {
  marker: boolean;
  copyReady: string | null;
  copyErrors: string | null;
  copyText: string;
  firstItemRow: string | null;
  remoteRows: number;
  portalParent: string | undefined;
  portalInert: boolean;
  portalAriaHidden: string | null | undefined;
  portalLeft: string | undefined;
}

declare global {
  interface Window {
    __printLog: PrintCall[];
    /** Recorded by the fixture's remote resolver (apps/playground/src/e2e-print/pages.tsx). */
    __printProbe?: { resolverCalls: { purpose: string; page: number; pageSize: number }[] };
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__printLog = [];
    window.print = () => {
      const copy = document.querySelector<HTMLElement>("[data-distill-print-copy]");
      const portal = copy?.closest<HTMLElement>("[data-distill-print-portal]");
      window.__printLog.push({
        marker: document.documentElement.hasAttribute("data-distill-printing"),
        copyReady: copy?.getAttribute("data-distill-ready") ?? null,
        copyErrors: copy?.getAttribute("data-distill-errors") ?? null,
        copyText: copy?.textContent ?? "",
        firstItemRow:
          copy?.querySelector('[data-distill-block="items-table"] tbody tr')?.textContent ?? null,
        remoteRows:
          copy?.querySelectorAll('[data-distill-block="remote-table"] tbody tr').length ?? 0,
        portalParent: portal?.parentElement?.tagName,
        portalInert: portal?.hasAttribute("inert") ?? false,
        portalAriaHidden: portal?.getAttribute("aria-hidden"),
        portalLeft: portal?.style.left,
      });
    };
  });
});

async function openButtonPage(page: Page) {
  await page.goto("/e2e-print.html?fixture=button-print");
  const screenRoot = page.locator("[data-distill-root]");
  await expect(screenRoot).toHaveAttribute("data-distill-ready", "true");
  return screenRoot;
}

/** Switch → "Beta view", sort the items table by Amount ascending (first row becomes Row Alpha). */
async function operateScreen(page: Page) {
  await page.getByRole("combobox", { name: "View" }).selectOption({ index: 1 });
  const table = page.locator('[data-distill-root] [data-distill-block="items-table"]');
  await table.getByRole("button", { name: "Amount" }).click();
  await expect(table.locator("thead th").nth(1)).toHaveAttribute("aria-sort", "ascending");
  await expect(table.locator("tbody tr").first()).toContainText("Row Alpha");
}

const printCalls = (page: Page) => page.evaluate(() => window.__printLog);
const click = (page: Page) => page.locator("#print-button").click();

test.describe("button print", () => {
  test("carries the switch and sort state into the offscreen copy, then cleans up on afterprint", async ({
    page,
  }) => {
    const screenRoot = await openButtonPage(page);
    await operateScreen(page);
    await expect(page.locator(COPY)).toHaveCount(0);
    await expect(page.locator(PRINTING)).toHaveCount(0);
    await expect(page.getByTestId("print-status")).toHaveText("idle");

    await click(page);
    await expect.poll(async () => (await printCalls(page)).length).toBe(1);
    const [call] = await printCalls(page);

    // window.print() ran inside the marker, after the copy's own readiness (and fonts / frames).
    expect(call?.marker).toBe(true);
    expect(call?.copyReady).toBe("true");
    expect(call?.copyErrors).toBe("0");
    // The copy is a direct child of <body>, inert, hidden from assistive tech, placed offscreen.
    expect(call?.portalParent).toBe("BODY");
    expect(call?.portalInert).toBe(true);
    expect(call?.portalAriaHidden).toBe("true");
    expect(call?.portalLeft).toBe("0px");
    // Switch state: select defaults to printAs "current", so only the chosen candidate prints.
    expect(call?.copyText).toContain("BETA-BODY");
    expect(call?.copyText).not.toContain("ALPHA-BODY");
    // Sort state: the copy lists the rows in the screen's order.
    expect(call?.firstItemRow).toContain("Row Alpha");

    // The dialog is "open": copy and marker stay until afterprint. Status stays preparing.
    await expect(page.locator(COPY)).toHaveCount(1);
    await expect(page.locator(PRINTING)).toHaveCount(1);
    await expect(page.getByTestId("print-status")).toHaveText("preparing");
    // The screen tree is untouched: still one root, still ready, same state.
    await expect(screenRoot).toHaveCount(1);
    await expect(screenRoot).toHaveAttribute("data-distill-ready", "true");
    await expect(page.getByRole("combobox", { name: "View" })).toHaveValue(/beta/);

    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await expect(page.locator(COPY)).toHaveCount(0);
    await expect(page.locator("[data-distill-print-portal]")).toHaveCount(0);
    await expect(page.locator(PRINTING)).toHaveCount(0);
    await expect(page.getByTestId("print-status")).toHaveText("idle");
    await expect(screenRoot).toHaveAttribute("data-distill-ready", "true");
  });

  test("fetches print data through the copy (purpose print, up to print.maxRows)", async ({
    page,
  }) => {
    await openButtonPage(page);
    const probe = () => page.evaluate(() => window.__printProbe?.resolverCalls ?? []);
    expect((await probe()).every((c) => c.purpose === "screen")).toBe(true);

    await click(page);
    await expect.poll(async () => (await printCalls(page)).length).toBe(1);
    const [call] = await printCalls(page);
    expect((await probe()).some((c) => c.purpose === "print")).toBe(true);
    // maxRows 20 of 30 rows reach the copy before window.print() ran.
    expect(call?.remoteRows).toBe(20);
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await expect(page.locator(COPY)).toHaveCount(0);
  });

  for (const returned of ["focus", "visibilitychange"] as const) {
    test(`cleans up when the user returns (${returned}) and afterprint never comes`, async ({
      page,
    }) => {
      await openButtonPage(page);
      await click(page);
      await expect.poll(async () => (await printCalls(page)).length).toBe(1);
      await expect(page.locator(COPY)).toHaveCount(1);
      // The return events right after window.print() are ignored for a short grace period, so poll.
      await expect
        .poll(async () => {
          await page.evaluate(
            (kind) => (kind === "focus" ? window : document).dispatchEvent(new Event(kind)),
            returned,
          );
          return page.locator(COPY).count();
        })
        .toBe(0);
      await expect(page.locator(PRINTING)).toHaveCount(0);
      await expect(page.getByTestId("print-status")).toHaveText("idle");
    });
  }

  test("a second print() while one runs does not print twice; a later one starts a fresh run", async ({
    page,
  }) => {
    await openButtonPage(page);
    await page.evaluate(() => {
      const button = document.querySelector<HTMLButtonElement>("#print-button");
      button?.click();
      button?.click();
    });
    await expect.poll(async () => (await printCalls(page)).length).toBe(1);
    await expect(page.locator(COPY)).toHaveCount(1);
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await expect(page.locator(COPY)).toHaveCount(0);
    expect(await printCalls(page)).toHaveLength(1);

    await click(page);
    await expect.poll(async () => (await printCalls(page)).length).toBe(2);
    await expect(page.locator(PRINTING)).toHaveCount(1);
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await expect(page.locator(PRINTING)).toHaveCount(0);
  });
});

test.describe("print() from a layout effect on mount (StrictMode page)", () => {
  test("the early call survives the StrictMode simulated unmount: exactly one window.print()", async ({
    page,
  }) => {
    await page.goto("/e2e-print.html?fixture=mount-print");
    await expect.poll(async () => (await printCalls(page)).length).toBe(1);
    const [call] = await printCalls(page);
    expect(call?.marker).toBe(true);
    expect(call?.copyReady).toBe("true");
    // Stays at one while the dialog would be open, then ends on afterprint.
    await page.waitForTimeout(500);
    expect(await printCalls(page)).toHaveLength(1);
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await expect(page.locator(PRINTING)).toHaveCount(0);
    await expect(page.getByTestId("print-status")).toHaveText("idle");
  });
});

test.describe("direct target=print", () => {
  test("sets html[data-distill-printing] while mounted and mounts no extra copy", async ({
    page,
  }) => {
    await page.goto("/e2e-print.html?fixture=direct-print");
    await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
    await expect(page.locator("[data-distill-root]")).toHaveAttribute(
      "data-distill-target",
      "print",
    );
    await expect(page.locator(PRINTING)).toHaveCount(1);
    await expect(page.locator(COPY)).toHaveCount(0);
    expect(await printCalls(page)).toHaveLength(0);
  });

  test("the marker is not set on a plain screen page", async ({ page }) => {
    await openButtonPage(page);
    await expect(page.locator(PRINTING)).toHaveCount(0);
  });
});

test("an unknown fixture name shows a visible message", async ({ page }) => {
  await page.goto("/e2e-print.html?fixture=nope");
  await expect(page.getByText("unknown fixture: nope")).toBeVisible();
});
