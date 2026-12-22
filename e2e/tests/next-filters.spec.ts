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
 * Changes controls one after the other. A control is found by its label; a select takes an option
 * value, an input a text (a search box sends it at once, as Enter does, instead of after its 300 ms
 * pause), and a checkbox is clicked (no value). A label that starts with "?" is not a control: the
 * host app sets that query parameter of the address bar with `history.replaceState`, the way a tab
 * switcher of the page around the dashboard would.
 *
 * With no `gapMs` everything happens inside one browser task, so that Next has no time to bring
 * `useSearchParams` up to date between two changes: what a very fast user (or a slow CI machine)
 * does. With a `gapMs` the changes are that many milliseconds apart: Next brings the page up to
 * date after each one (it shows every write, in order). `thenPush` is a client navigation (a
 * <Link>) made in the same task after the last change.
 */
const changeControls = (
  page: Page,
  changes: [label: string, value?: string][],
  { gapMs = 0, thenPush }: { gapMs?: number; thenPush?: string } = {},
) =>
  page.evaluate(
    async ([list, gap, push]) => {
      for (const [label, value = ""] of list) {
        if (label.startsWith("?")) {
          const url = new URL(location.href);
          url.searchParams.set(label.slice(1), value);
          history.replaceState(null, "", url);
          continue;
        }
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
        if (gap > 0) await new Promise((resolve) => setTimeout(resolve, gap));
      }
      if (push) {
        (window as unknown as { next: { router: NextRouter } }).next.router.push(push);
      }
    },
    [changes, gapMs, thenPush] as const,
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
    await changeControls(page, [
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

  // The tests below run against the real Next router, which brings `useSearchParams` up to date in
  // one of two ways: after a quick burst of writes it shows only the last one, and with a pause
  // between writes it shows every one, in order. Each test runs both ways (all in one task, and 40 ms
  // apart) and checks the same thing: the dashboard and the address bar end on what the user did
  // last, and the dashboard shows nothing older on the way (it does not wait for Next).
  for (const gapMs of [0, 40]) {
    const pace = gapMs === 0 ? "in one task" : "40 ms apart";
    // Next has had time to show every write, and to show a wrong one if the page let it.
    const settle = (page: Page) => page.waitForTimeout(600);

    test(`a change that is undone, and a change made on top of it (${pace})`, async ({ page }) => {
      await openReady(page, "/filters?ref=mail");
      const ui = dashboard(page);
      await ui.region.click();

      await changeControls(page, [["North"], ["North"], ["Channel", "Online"]], { gapMs });
      await expect(ui.channel).toHaveValue("Online");
      await expect(ui.region).not.toContainText("selected");
      await expect.poll(() => allParams(page)).toEqual(["f.channel=Online", "ref=mail"]);
      await settle(page);
      await expect(ui.region).not.toContainText("selected");
      expect(allParams(page)).toEqual(["f.channel=Online", "ref=mail"]);
    });

    test(`a value that is ticked, unticked and a change made on top of it (${pace})`, async ({
      page,
    }) => {
      await openReady(page, "/filters?ref=mail");
      const ui = dashboard(page);
      await ui.region.click();

      // East on and off again leaves the URL the first write made: the same search twice.
      await changeControls(page, [["North"], ["East"], ["East"], ["Channel", "Online"]], {
        gapMs,
      });
      await expect(ui.channel).toHaveValue("Online");
      await expect(ui.region).toContainText("1 selected");
      await expect
        .poll(() => allParams(page))
        .toEqual(["f.channel=Online", "f.region=North", "ref=mail"]);
      await settle(page);
      await expect(ui.region).toContainText("1 selected");
      expect(allParams(page)).toEqual(["f.channel=Online", "f.region=North", "ref=mail"]);
    });

    test(`a parameter the host sets between two changes is kept (${pace})`, async ({ page }) => {
      await openReady(page, "/filters?ref=mail");
      const ui = dashboard(page);
      await ui.region.click();

      await changeControls(page, [["North"], ["?f.tab", "2"], ["Channel", "Online"]], { gapMs });
      await expect(ui.channel).toHaveValue("Online");
      await expect
        .poll(() => allParams(page))
        .toEqual(["f.channel=Online", "f.region=North", "f.tab=2", "ref=mail"]);
      await settle(page);
      await expect(ui.region).toContainText("1 selected");
      expect(allParams(page)).toEqual([
        "f.channel=Online",
        "f.region=North",
        "f.tab=2",
        "ref=mail",
      ]);
    });

    test(`a link to a URL the page has just written is a navigation, not its own write (${pace})`, async ({
      page,
    }) => {
      await openReady(page, "/filters?ref=mail");
      const ui = dashboard(page);
      await ui.region.click();

      // North, then North and East, then a <Link> back to North: the URL of the first write.
      await changeControls(page, [["North"], ["East"]], {
        gapMs,
        thenPush: "/filters?ref=mail&f.region=North&f.channel=Partner",
      });
      await expect
        .poll(() => allParams(page))
        .toEqual(["f.channel=Partner", "f.region=North", "ref=mail"]);
      await expect(ui.channel).toHaveValue("Partner");
      await expect(ui.region).toContainText("1 selected");
      await settle(page);
      await expect(ui.region).toContainText("1 selected");
      expect(allParams(page)).toEqual(["f.channel=Partner", "f.region=North", "ref=mail"]);
    });
  }

  test("a slow machine and irregular changes: the dashboard never shows an older state, and ends on the last", async ({
    page,
  }) => {
    await openReady(page, "/filters?ref=mail");
    const ui = dashboard(page);
    await ui.region.click();
    // Every commit of Next's router takes longer, so the ones for older writes arrive while newer
    // changes are being made.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });

    await page.evaluate(async () => {
      const w = window as unknown as { __wrong: string[]; __expected: string };
      const names = ["North", "East", "South", "West"];
      const boxes = () =>
        Array.from(document.querySelectorAll("input")).filter((el) =>
          names.includes(el.labels?.[0]?.textContent ?? ""),
        );
      const ticked = () =>
        boxes()
          .filter((el) => el.checked)
          .map((el) => el.labels?.[0]?.textContent)
          .sort()
          .join(",");
      w.__wrong = [];
      w.__expected = "";
      // One check per frame: a frame that shows anything but what the user has set so far is wrong.
      const watch = () => {
        if (ticked() !== w.__expected) w.__wrong.push(`${w.__expected} / ${ticked()}`);
        requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);

      const on = new Set<string>();
      let seed = 7;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < 24; i++) {
        const name = names[Math.floor(random() * names.length)] ?? "North";
        boxes()
          .find((el) => el.labels?.[0]?.textContent === name)
          ?.click();
        if (!on.delete(name)) on.add(name);
        w.__expected = [...on].sort().join(",");
        await new Promise((resolve) => setTimeout(resolve, Math.floor(random() * 70)));
      }
    });

    const last = await page.evaluate(
      () => (window as unknown as { __expected: string }).__expected,
    );
    // `last` is sorted; the URL lists the values in option order.
    await expect.poll(() => [...param(page, "f.region")()].sort().join(",")).toBe(last);
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => (window as unknown as { __wrong: string[] }).__wrong)).toEqual(
      [],
    );
    expect([...param(page, "f.region")()].sort().join(",")).toBe(last);
    await expect(ui.region).toContainText(
      last === "" ? "Region" : `${last.split(",").length} selected`,
    );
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
    // `next dev` compiles the page on its first visit, and the URL changes only after that.
    await expect(page).toHaveURL(/\/print$/, { timeout: 60_000 });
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
