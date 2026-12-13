// example-next: the filters of /filters live in the URL, and /print has a cover and page numbers.
// Needs the opt-in Next server: E2E_NEXT=1 (see playwright.config.ts). The URL helpers and the
// resolver have their own browser-free tests: apps/example-next/src/app/filters/filters.test.ts.
import { expect, test, type Page } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";
import { nextPort } from "../playwright.config.ts";

const base = `http://localhost:${nextPort}`;

test.skip(!process.env.E2E_NEXT, "set E2E_NEXT=1 to run against apps/example-next");
// The first request compiles the route (next dev), so allow a generous timeout.
test.setTimeout(180_000);

async function openReady(page: Page, path: string) {
  await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded" });
  await expectReady(page);
}

async function expectReady(page: Page) {
  const root = page.locator("[data-distill-root]");
  await expect(root).toHaveAttribute("data-distill-ready", "true", { timeout: 120_000 });
  await expect(root).toHaveAttribute("data-distill-errors", "0");
}

/** What a <Link> or `router.refresh()` does: Next's router, as the page sees it. */
type NextRouter = { push(href: string): void; refresh(): void };
const router = (page: Page) => ({
  push: (href: string) =>
    page.evaluate(
      (to) => (window as unknown as { next: { router: NextRouter } }).next.router.push(to),
      href,
    ),
  refresh: () =>
    page.evaluate(() =>
      (window as unknown as { next: { router: NextRouter } }).next.router.refresh(),
    ),
});

/** The controls of samples/clean/filters-dashboard.json, and its two tables. */
function dashboard(page: Page) {
  const bar = page.getByRole("group", { name: "Filters", exact: true });
  const period = bar.getByRole("group", { name: "Period" });
  return {
    region: bar.getByRole("button", { name: /^Region/ }),
    channel: bar.getByRole("combobox", { name: "Channel" }),
    year: bar.getByRole("combobox", { name: "Year" }),
    from: period.getByLabel("From"),
    to: period.getByLabel("To"),
    search: bar.getByRole("searchbox", { name: "Search" }),
    sales: page.locator('[data-distill-block="sales-table"]'),
    orders: page.locator('[data-distill-block="orders-table"]'),
  };
}

/** Puts a mark on the renderer's root element; a renderer that mounts again has no mark. */
const markRoot = (page: Page) =>
  page.evaluate(() =>
    document.querySelector("[data-distill-root]")?.setAttribute("data-test-mark", "1"),
  );
const expectMarked = (page: Page) =>
  expect(page.locator("[data-distill-root]")).toHaveAttribute("data-test-mark", "1");

/** The values of one query parameter of the address bar. */
const param = (page: Page, name: string) => () => new URL(page.url()).searchParams.getAll(name);

/** Every parameter of the address bar as sorted `name=value` lines (the order of writes is not a contract). */
const allParams = (page: Page) =>
  [...new URL(page.url()).searchParams].map(([name, value]) => `${name}=${value}`).sort();

/**
 * Changes controls one after the other inside one browser task, so that Next has no time to bring
 * `useSearchParams` up to date between two changes: what a very fast user (or a slow CI machine)
 * does. A control is found by its label; a select takes an option value, an input a text (a search
 * box sends it at once, as Enter does, instead of after its 300 ms pause), and a checkbox is
 * clicked (no value).
 */
const changeInOneTask = (page: Page, changes: [label: string, value?: string][]) =>
  page.evaluate((list) => {
    for (const [label, value = ""] of list) {
      const control = Array.from(document.querySelectorAll("select, input")).find(
        (el) =>
          (el.getAttribute("aria-label") ?? (el as HTMLInputElement).labels?.[0]?.textContent) ===
          label,
      ) as HTMLSelectElement | HTMLInputElement | undefined;
      if (!control) throw new Error(`no control labelled "${label}"`);
      if (control instanceof HTMLInputElement && control.type === "checkbox") {
        control.click();
      } else if (control instanceof HTMLSelectElement) {
        control.value = value;
        control.dispatchEvent(new Event("change", { bubbles: true }));
      } else {
        // React reads the value through its own tracker: set it with the native setter.
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        set?.call(control, value);
        control.dispatchEvent(new Event("input", { bubbles: true }));
        if (control.type === "search") {
          control.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        }
      }
    }
  }, changes);

/**
 * Holds back what Next does after a `history.replaceState` of the page: the address bar changes at
 * once (as it does), but Next's router is told only when `release` is called, the way a router that
 * is slow to commit tells `useSearchParams` late. `release(n, skip)` hands the n oldest held writes
 * to Next, in order, except the first `skip` of them (Next never hears of those, which is what a
 * router that shows only the last of several quick writes does); the address bar is then put back
 * to the newest write, and Next's own history
 * update on commit moves it to what it committed (see `HistoryUpdater` in next's app-router.js).
 */
const holdNextCatchUp = (page: Page) =>
  page.evaluate(() => {
    const nextPatched = window.history.replaceState;
    const native = History.prototype.replaceState;
    const held: string[] = [];
    let newest = location.href;
    window.history.replaceState = function (data: unknown, unused: string, url?: string | URL) {
      const own = data as { __NA?: boolean; _N?: boolean } | null;
      // The router's own writes (and the ones this function makes) go through as they are.
      if (own?.__NA || own?._N || url === undefined) {
        return nextPatched.call(history, data, unused, url);
      }
      const href = new URL(url, location.href).href;
      held.push(href);
      newest = href;
      const tree = (history.state as Record<string, unknown> | null)
        ?.__PRIVATE_NEXTJS_INTERNALS_TREE;
      native.call(history, { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: tree }, unused, href);
    };
    type Release = (n: number, skip: number) => void;
    (window as unknown as { releaseNext: Release }).releaseNext = (n, skip) => {
      for (const href of held.splice(0, n).slice(skip)) nextPatched.call(history, null, "", href);
      native.call(history, history.state, "", newest);
    };
  });
const releaseNext = (page: Page, n: number, skip = 0) =>
  page.evaluate(
    ([count, left]) =>
      (window as unknown as { releaseNext(n: number, skip: number): void }).releaseNext(
        count,
        left,
      ),
    [n, skip] as const,
  );

test.describe("example-next /filters", () => {
  test.use({ viewport: { width: 1280, height: 900 }, locale: "en-US" });

  test("a URL with filter parameters opens with those filters applied", async ({ page }) => {
    await openReady(
      page,
      "/filters?f.region=North&f.region=South&f.channel=Partner&f.year=2025&f.period=2025-06-01..2025-12-31",
    );
    const ui = dashboard(page);
    await expect(ui.region).toContainText("2 selected");
    await expect(ui.channel).toHaveValue("Partner");
    await expect(ui.year).toHaveValue("2025");
    await expect(ui.from).toHaveValue("2025-06-01");
    await expect(ui.to).toHaveValue("2025-12-31");

    // Inline rows: June (South) and September (North) are the only ones that pass.
    await expect(ui.sales).toContainText("$29,595");
    await expect(ui.sales).toContainText("$23,352");
    await expect(ui.sales).not.toContainText("$31,271");
    await expect(ui.sales).not.toContainText("$25,028");
    // Ref rows: the resolver got the region filter too.
    await expect(ui.orders).toContainText("North");
    await expect(ui.orders).toContainText("South");
    await expect(ui.orders).not.toContainText("East");
    await expect(ui.orders).not.toContainText("West");
  });

  test("a bare /filters shows the document's defaults", async ({ page }) => {
    await openReady(page, "/filters");
    const ui = dashboard(page);
    await expect(ui.year).toHaveValue("2026");
    await expect(ui.from).toHaveValue("2025-04-01");
    await expect(ui.to).toHaveValue("");
    await expect(ui.channel).toHaveValue("");
    await expect(ui.region).not.toContainText("selected");
  });

  test("changing a filter updates the URL, and a reload keeps it", async ({ page }) => {
    await openReady(page, "/filters?ref=mail");
    const ui = dashboard(page);
    // The document's defaults.
    await expect(ui.year).toHaveValue("2026");
    await expect(ui.from).toHaveValue("2025-04-01");

    await ui.channel.selectOption("Online");
    await expect.poll(param(page, "f.channel")).toEqual(["Online"]);

    await ui.region.click();
    await page.getByRole("checkbox", { name: "North", exact: true }).click();
    await page.getByRole("checkbox", { name: "East", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect.poll(param(page, "f.region")).toEqual(["North", "East"]);

    // A cleared filter stays in the URL, empty: otherwise a reload would bring its default back.
    await ui.year.selectOption("");
    await expect.poll(param(page, "f.year")).toEqual([""]);
    await ui.search.fill("Customer 1");
    await expect.poll(param(page, "f.q")).toEqual(["Customer 1"]);
    // Parameters that are not filters are left alone.
    expect(param(page, "ref")()).toEqual(["mail"]);
    // Every step above kept the values of the steps before it. This is the whole address bar a
    // reload will start from: the filters the user changed, and no default the user never touched.
    expect(allParams(page)).toEqual([
      "f.channel=Online",
      "f.q=Customer 1",
      "f.region=East",
      "f.region=North",
      "f.year=",
      "ref=mail",
    ]);

    await page.reload({ waitUntil: "domcontentloaded" });
    await expectReady(page);
    await expect(ui.channel).toHaveValue("Online");
    await expect(ui.region).toContainText("2 selected");
    await expect(ui.year).toHaveValue("");
    await expect(ui.from).toHaveValue("2025-04-01");
    await expect(ui.search).toHaveValue("Customer 1");
  });

  test("changes made before the address bar has caught up all stay in the URL", async ({
    page,
  }) => {
    await openReady(page, "/filters?ref=mail");
    const ui = dashboard(page);
    await ui.region.click();

    // Six changes in one task, two of them to the same filter: all but the first are made while the
    // page still shows the URL from before it (Next brings `useSearchParams` up to date after
    // `replaceState`). The search box sends its text at once (Enter), so it is inside the race too.
    await changeInOneTask(page, [
      ["North"],
      ["East"],
      ["Year", ""],
      ["Channel", "Online"],
      ["From", "2025-06-01"],
      ["Search", "Customer 1"],
    ]);
    // Enter reached the search box in the same task: its text is in the address bar already, with
    // no wait (the 300 ms pause would have put it there after Next had caught up).
    expect(param(page, "f.q")()).toEqual(["Customer 1"]);
    await expect
      .poll(() => allParams(page))
      .toEqual([
        "f.channel=Online",
        "f.period=2025-06-01..",
        "f.q=Customer 1",
        "f.region=East",
        "f.region=North",
        "f.year=",
        "ref=mail",
      ]);
    // The page has caught up with the URL; whatever the last write was, it is what is shown.
    await expect(ui.from).toHaveValue("2025-06-01");
    await expect(ui.year).toHaveValue("");
    await expect(ui.channel).toHaveValue("Online");
    await expect(ui.region).toContainText("2 selected");
    await expect(ui.search).toHaveValue("Customer 1");
  });

  test("an older address bar update that arrives late does not undo a newer change", async ({
    page,
  }) => {
    await openReady(page, "/filters?ref=mail");
    const ui = dashboard(page);
    await ui.region.click();
    await holdNextCatchUp(page);

    // Two changes the page has written, and Next has been told of neither yet.
    await changeInOneTask(page, [["North"]]);
    await changeInOneTask(page, [["East"]]);
    await expect(ui.region).toContainText("2 selected");

    // Next catches up with the first write only. Its own history update puts the address bar back
    // to that older URL; the page must keep the newer change it made (East), not take the old one.
    await releaseNext(page, 1);
    await expect.poll(param(page, "f.region")).toEqual(["North"]);
    await expect(ui.region).toContainText("2 selected");
    // A change made in that gap is written on top of the newest write, not on the older bar.
    await changeInOneTask(page, [["Channel", "Online"]]);
    await expect(ui.channel).toHaveValue("Online");

    await releaseNext(page, 2);
    await expect
      .poll(() => allParams(page))
      .toEqual(["f.channel=Online", "f.region=East", "f.region=North", "ref=mail"]);
    await expect(ui.region).toContainText("2 selected");
    await expect(ui.channel).toHaveValue("Online");
  });

  test("a URL the page wrote and Next never showed does not make a later link to it be ignored", async ({
    page,
  }) => {
    await openReady(page, "/filters?ref=mail");
    const ui = dashboard(page);
    await ui.region.click();
    await holdNextCatchUp(page);

    // North on, East on, East off: three writes, the last one the same URL as the first. Next is
    // told only of the last, so the one in between (North and East) is never shown.
    await changeInOneTask(page, [["North"], ["East"], ["East"]]);
    await expect(ui.region).toContainText("1 selected");
    await releaseNext(page, 3, 2);
    await expect.poll(param(page, "f.region")).toEqual(["North"]);
    await expect(ui.region).toContainText("1 selected");

    // A link to that in-between URL is a new address bar, not the page's own write arriving.
    await router(page).push("/filters?ref=mail&f.region=North&f.region=East");
    await expect.poll(param(page, "f.region")).toEqual(["North", "East"]);
    await expect(ui.region).toContainText("2 selected");
  });

  test("a write that goes back to the URL on screen does not make a later link be ignored", async ({
    page,
  }) => {
    await openReady(page, "/filters?ref=mail");
    const ui = dashboard(page);
    await ui.region.click();
    await holdNextCatchUp(page);

    // North on, then off: the second write is the URL already on screen, so `useSearchParams`
    // does not change and the first write is never shown.
    await changeInOneTask(page, [["North"], ["North"]]);
    await releaseNext(page, 2, 1);
    await expect.poll(param(page, "f.region")).toEqual([]);
    await expect(ui.region).not.toContainText("selected");

    await router(page).push("/filters?ref=mail&f.region=North");
    await expect.poll(param(page, "f.region")).toEqual(["North"]);
    await expect(ui.region).toContainText("1 selected");
  });

  test("a client navigation to other filters applies them", async ({ page }) => {
    await openReady(page, "/filters?f.region=North");
    const ui = dashboard(page);
    await expect(ui.region).toContainText("1 selected");
    await expect(ui.orders).toContainText("North");
    await expect(ui.orders).not.toContainText("East");

    await router(page).push("/filters?f.region=East");
    await expect(ui.orders).toContainText("East");
    await expect(ui.orders).not.toContainText("North");
    await expect(ui.region).toContainText("1 selected");
  });

  test("a link back to the URL the page was opened with applies that URL's filters", async ({
    page,
  }) => {
    await openReady(page, "/filters?f.region=North");
    const ui = dashboard(page);
    await ui.region.click();
    await page.getByRole("checkbox", { name: "North", exact: true }).click();
    await page.getByRole("checkbox", { name: "East", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect.poll(param(page, "f.region")).toEqual(["East"]);
    await expect(ui.orders).toContainText("East");
    await expect(ui.orders).not.toContainText("North");

    await router(page).push("/filters?f.region=North");
    await expect(ui.orders).toContainText("North");
    await expect(ui.orders).not.toContainText("East");
    await expect(ui.region).toContainText("1 selected");
    expect(param(page, "f.region")()).toEqual(["North"]);
  });

  test("a change the user makes keeps the renderer mounted, and typing keeps every character", async ({
    page,
  }) => {
    await openReady(page, "/filters");
    const ui = dashboard(page);
    await markRoot(page);
    await ui.search.click();
    // One key at a time, without a pause: the URL is written while the user is still typing.
    await ui.search.pressSequentially("Customer 12", { delay: 0 });
    await expect.poll(param(page, "f.q")).toEqual(["Customer 12"]);
    await expect(ui.search).toBeFocused();
    await expect(ui.search).toHaveValue("Customer 12");
    await expectMarked(page);
    // The ref table follows the typed text, not a part of it.
    await expect(ui.orders).toContainText("Customer 12");
    await expect(ui.orders).not.toContainText("Customer 11");
  });

  test("router.refresh() after typing keeps the renderer, the focus and the typed text", async ({
    page,
  }) => {
    await openReady(page, "/filters");
    const ui = dashboard(page);
    await markRoot(page);
    await ui.search.click();
    await ui.search.pressSequentially("Customer 12", { delay: 0 });
    await expect.poll(param(page, "f.q")).toEqual(["Customer 12"]);

    // The server renders the page again with the URL's parameters (the typed text among them).
    const served = page.waitForResponse(
      (response) => response.url().includes("/filters") && response.request().headers().rsc === "1",
    );
    await router(page).refresh();
    await served;

    await expect(ui.search).toBeFocused();
    await expect(ui.search).toHaveValue("Customer 12");
    await expectMarked(page);
    await expect(ui.orders).toContainText("Customer 12");
    expect(param(page, "f.q")()).toEqual(["Customer 12"]);
  });

  test("Back from another page shows the filters of the URL", async ({ page }) => {
    await openReady(page, "/filters");
    const ui = dashboard(page);
    await ui.region.click();
    await page.getByRole("checkbox", { name: "North", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect.poll(param(page, "f.region")).toEqual(["North"]);
    await expect(ui.orders).not.toContainText("East");

    await router(page).push("/print");
    await expect(page).toHaveURL(/\/print$/);
    await expectReady(page);
    await page.goBack();
    await expect(page).toHaveURL(/\/filters\?f\.region=North/);
    await expectReady(page);
    await expect(ui.region).toContainText("1 selected");
    await expect(ui.orders).toContainText("North");
    await expect(ui.orders).not.toContainText("East");
  });

  test("sorting a column of the ref table sorts all the rows, not only the first page", async ({
    page,
  }) => {
    await openReady(page, "/filters");
    const ui = dashboard(page);
    const firstRow = () => ui.orders.getByRole("row").nth(1);
    // The document's default sort is newest first.
    await expect(firstRow()).toContainText("Customer 240");

    // The accessible name of the header button is "Sort by Customer"; find it by its column.
    await ui.orders.locator("th", { hasText: "Customer" }).getByRole("button").click();
    // The table is virtualized, so only the rows near the top are in the DOM. Sorted by customer
    // (as text) the top is Customer 1, 10, 100, 101, ...; those are the oldest orders (ORD-10001...),
    // which are the last rows of the unsorted data, and the renderer asks for 100 rows at a time.
    // They are on top only if the resolver sorts before it slices: a sort inside the first page
    // would start at "Customer 141" (verified by running this test against such a resolver).
    await expect(ui.orders).toContainText("ORD-10100");
    await expect(ui.orders).toContainText("Customer 100");
    await expect(ui.orders).not.toContainText("Customer 141");
    await expect(ui.orders).not.toContainText("Customer 240");
  });

  test("a parameter that is not a filter of the document survives a change", async ({ page }) => {
    await openReady(page, "/filters?f.tab=2&f.region=North");
    const ui = dashboard(page);
    await ui.channel.selectOption("Online");
    await expect.poll(param(page, "f.channel")).toEqual(["Online"]);
    expect(param(page, "f.tab")()).toEqual(["2"]);
    expect(param(page, "f.region")()).toEqual(["North"]);
  });
});

test.describe("example-next /print", () => {
  test.use({ viewport: { width: 1000, height: 1200 } });

  test("the PDF has a cover, and page numbers on every page after it", async ({ page }) => {
    await openReady(page, "/print");
    const pages = parsePdf(
      await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true }),
    );
    expect(pages.length).toBeGreaterThan(1);

    // The cover is a page of its own: the report's title, none of its blocks, no page number.
    expect(pages[0]?.text).toContain("月次ビジネスレポート");
    expect(pages[0]?.text).not.toContain("MRR 推移");
    expect(pages.map((p) => p.text.match(/\d+ \/ \d+/g) ?? [])).toEqual(
      pages.map((_, i) => (i === 0 ? [] : [`${i + 1} / ${pages.length}`])),
    );
  });
});
