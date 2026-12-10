// What the filters of the filters-dashboard sample do to the data (ADR 0002 D-5), in the browser: inline rows and
// chart points, the blocks that are never filtered, what the `orders` resolver is asked, and the controlled state.
// The bar itself is covered by filters.spec.ts; the summary on screen and in the print paths by filters-print.spec.ts.
// Everything runs in the `controlled` scenario: the parent feeds what onStateChange reports back as `state`.
// Expected rows come from the sample JSON through the plain predicates written here, with the row count as a literal.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";
import { SAMPLES_DIR } from "../fixtures/samples.ts";

const DOC_URL = "/__e2e__/filters-dashboard.json";
const ROOT = "[data-distill-root]";
const READY = `${ROOT}[data-distill-ready="true"]`;

test.use({ viewport: { width: 1280, height: 900 }, locale: "en-US" });

interface Sale {
  date: string;
  year: number;
  region: string;
  channel: string;
  product: string;
}
const SAMPLE = readFileSync(join(SAMPLES_DIR, "clean/filters-dashboard.json"), "utf8");
const SALES = (JSON.parse(SAMPLE) as { datasets: { sales: { rows: Sale[] } } }).datasets.sales.rows;

type Filters = Record<string, unknown>;
interface ResolverCall {
  sourceKey: string;
  page: number;
  aborted: boolean;
  purpose: string;
  filters: unknown;
}
interface E2eWindow {
  __distill: {
    events: unknown[];
    stateChanges: { filters?: Filters }[];
    resolverCalls: Pick<ResolverCall, "sourceKey" | "page" | "aborted">[];
    resolverQueries: Pick<ResolverCall, "purpose" | "filters">[];
  };
  __distillParent: { setState(state: unknown): void };
}

/** Opens the sample. With `delay` the page cannot be ready yet, so only the bar is waited for. */
async function open(page: Page, params: Record<string, string> = {}) {
  await page.route(`**${DOC_URL}`, (route) =>
    route.fulfill({ contentType: "application/json", body: SAMPLE }),
  );
  const search = new URLSearchParams({
    scenario: "controlled",
    docUrl: DOC_URL,
    width: "1280",
    ...params,
  });
  await page.goto(`/e2e.html?${search}`);
  const bar = page.getByRole("group", { name: "Filters", exact: true });
  if (params.mode !== "report") await expect(bar).toBeVisible();
  if (!params.delay) await expect(page.locator(READY)).toBeVisible();
  const period = bar.getByRole("group", { name: "Period" });
  return {
    bar,
    region: bar.getByRole("button", { name: /^Region/ }),
    channel: bar.getByRole("combobox", { name: "Channel" }),
    year: bar.getByRole("combobox", { name: "Year" }),
    status: bar.getByRole("button", { name: /^Status/ }),
    from: period.getByLabel("From"),
    to: period.getByLabel("To"),
    search: bar.getByRole("searchbox", { name: "Search" }),
  };
}
type Ui = Awaited<ReturnType<typeof open>>;

/** Opens a multi_select, ticks the choices and closes it again. */
async function tick(page: Page, button: Locator, choices: string[]): Promise<void> {
  await button.click();
  for (const name of choices) await page.getByRole("checkbox", { name, exact: true }).check();
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-expanded", "false");
}

const parentSets = (page: Page, filters: Filters) =>
  page.evaluate((f) => {
    (window as unknown as E2eWindow).__distillParent.setState({
      switch: {},
      sort: {},
      filters: f,
    });
  }, filters);

const reported = (page: Page) =>
  page.evaluate(
    () => (window as unknown as E2eWindow).__distill.stateChanges.at(-1)?.filters ?? null,
  );

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);

/** "2025-04-15" as the table prints it: "Apr 15, 2025". */
const day = (date: string) =>
  new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(date));

/** The sales table shows exactly the `count` rows `keep` selects, and both charts draw one point for each. */
async function expectSales(page: Page, count: number, keep: (sale: Sale) => boolean) {
  const days = SALES.filter(keep).map((s) => day(s.date));
  expect(days, "the sample does not have the expected number of such rows").toHaveLength(count);
  const rows = block(page, "sales-table").locator("tbody tr");
  await expect(rows).toHaveCount(count);
  await expect(rows.locator("td:first-child")).toHaveText(days);
  await expect(block(page, "revenue-chart").locator(".recharts-bar-rectangle")).toHaveCount(count);
  await expect(block(page, "units-chart").locator(".recharts-line-dot")).toHaveCount(count);
}

/** The sample's two defaults: year 2026, and a period from 2025-04-01. */
const byDefault = (s: Sale) => s.year === 2026 && s.date >= "2025-04-01";

/** The text of the KPI cards and of the insight, which no filter may change. */
async function unfilteredText(page: Page): Promise<string[]> {
  const kpi = block(page, "headline");
  const notes = block(page, "notes");
  for (const value of ["$842,000", "3,480", "31.4%"]) await expect(kpi).toContainText(value);
  for (const text of [
    "Revenue grew in the second year.",
    "Online stayed ahead.",
    "Partner sales are uneven.",
  ])
    await expect(notes).toContainText(text);
  return [await kpi.innerText(), await notes.innerText()];
}

// No test here may leave a diagnostic or an error event behind, `filters_ignored` included.
test.afterEach(async ({ page }) => {
  const events = await page.evaluate(() => (window as unknown as E2eWindow).__distill.events);
  expect(events).toEqual([]);
});

test.describe("inline data: rows and chart points", () => {
  const CASES: {
    name: string;
    steps: {
      act: (page: Page, ui: Ui) => Promise<unknown>;
      count: number;
      keep: typeof byDefault;
    }[];
  }[] = [
    {
      name: "region (multi_select): one value, then either of two",
      steps: [
        {
          act: (page, ui) => tick(page, ui.region, ["North"]),
          count: 6,
          keep: (s) => s.region === "North",
        },
        {
          act: (page, ui) => tick(page, ui.region, ["South"]),
          count: 12,
          keep: (s) => s.region === "North" || s.region === "South",
        },
      ],
    },
    {
      name: "channel (select on a string column)",
      steps: [
        {
          act: (_, ui) => ui.channel.selectOption("Retail"),
          count: 8,
          keep: (s) => s.channel === "Retail",
        },
      ],
    },
    {
      name: "year (select on a number column)",
      steps: [
        { act: (_, ui) => ui.year.selectOption("2025"), count: 12, keep: (s) => s.year === 2025 },
      ],
    },
    {
      name: "period (date_range): an open end, then both ends included",
      steps: [
        {
          act: (_, ui) => ui.from.fill("2025-04-15"),
          count: 21,
          keep: (s) => s.date >= "2025-04-15",
        },
        {
          act: (_, ui) => ui.to.fill("2025-06-15"),
          count: 3,
          keep: (s) => s.date >= "2025-04-15" && s.date <= "2025-06-15",
        },
      ],
    },
    {
      name: "q (search): part of the text, in any case",
      steps: [
        {
          act: (_, ui) => ui.search.fill("pREM"),
          count: 12,
          keep: (s) => s.product === "Premium plan",
        },
      ],
    },
    {
      name: "two filters together: both must match, either value within one",
      steps: [
        {
          act: (page, ui) => tick(page, ui.region, ["North", "South"]),
          count: 12,
          keep: (s) => ["North", "South"].includes(s.region),
        },
        {
          act: (_, ui) => ui.channel.selectOption("Retail"),
          count: 4,
          keep: (s) => ["North", "South"].includes(s.region) && s.channel === "Retail",
        },
      ],
    },
  ];

  for (const { name, steps } of CASES) {
    test(`${name}; KPI and insight stay the same`, async ({ page }) => {
      const ui = await open(page);
      await expectSales(page, 12, byDefault);
      // The insight keeps its highlights and concerns collapsed until asked.
      await block(page, "notes").getByRole("button", { name: "Show details" }).click();
      const fixed = await unfilteredText(page);
      // Without the defaults, so that each case sees the effect of its own filter only.
      await parentSets(page, {});
      await expectSales(page, 24, () => true);
      for (const { act, count, keep } of steps) {
        await act(page, ui);
        await expectSales(page, count, keep);
        expect(await unfilteredText(page)).toEqual(fixed);
      }
    });
  }
});

test.describe("ref data: what the orders resolver is asked", () => {
  const orders = (page: Page): Promise<ResolverCall[]> =>
    page.evaluate(() => {
      const { resolverCalls, resolverQueries } = (window as unknown as E2eWindow).__distill;
      return resolverCalls
        .map((call, i) => ({ ...call, ...resolverQueries[i]! }))
        .filter((call) => call.sourceKey === "orders");
    });
  const latestFilters = async (page: Page) => (await orders(page)).at(-1)?.filters;

  // `meta.timezone` is Asia/Tokyo: the day bounds of the datetime column `orderedAt` are at +09:00.
  const period = (value: { gte?: string; lt?: string }) => ({
    id: "period",
    type: "date_range",
    conditions: [{ field: "orderedAt", op: "range", value }],
  });
  const defaultPeriod = period({ gte: "2025-04-01T00:00:00+09:00" });
  const search = (value: string) => ({
    id: "q",
    type: "search",
    conditions: [{ field: "customer", op: "contains", value }],
  });

  test("grouped filters for its own bindings only, and a new request for a new value", async ({
    page,
  }) => {
    const ui = await open(page);
    await expect.poll(() => latestFilters(page)).toEqual([defaultPeriod]);
    await expect(page.locator(READY)).toBeVisible();
    const beforeSalesOnly = (await orders(page)).length;

    // `channel` and `year` are bound to `sales` only: they ask `orders` for nothing.
    await ui.channel.selectOption("Retail");
    await ui.year.selectOption("2025");
    await expectSales(
      page,
      3,
      (s) => s.channel === "Retail" && s.year === 2025 && s.date >= "2025-04-01",
    );
    await expect(page.locator(READY)).toBeVisible();
    expect(await orders(page)).toHaveLength(beforeSalesOnly);
    for (const call of await orders(page)) expect(call.filters).toEqual([defaultPeriod]);

    await tick(page, ui.region, ["North", "South"]);
    await tick(page, ui.status, ["open", "paid"]);
    await ui.to.fill("2025-12-31");
    await ui.search.fill("Customer 1");
    const others = [
      {
        id: "region",
        type: "multi_select",
        conditions: [{ field: "region", op: "in", value: ["North", "South"] }],
      },
      {
        id: "status",
        type: "multi_select",
        conditions: [{ field: "status", op: "in", value: ["open", "paid"] }],
      },
      // Both ends included: `lt` is the start of the day after the end.
      period({ gte: "2025-04-01T00:00:00+09:00", lt: "2026-01-01T00:00:00+09:00" }),
    ];
    await expect.poll(() => latestFilters(page)).toEqual([...others, search("Customer 1")]);
    await expect(page.locator(READY)).toBeVisible();

    const before = (await orders(page)).length;
    await ui.search.fill("Customer 2");
    await expect.poll(() => latestFilters(page)).toEqual([...others, search("Customer 2")]);
    // Ready again, so a second request for the same value would have been recorded too.
    await expect(page.locator(READY)).toBeVisible();
    const added = (await orders(page)).slice(before);
    expect(added.map((c) => [c.page, c.purpose, c.aborted])).toEqual([[0, "screen", false]]);
  });

  test("a request in flight is aborted when a filter changes", async ({ page }) => {
    // Long enough that the first request cannot be answered before the filter changes.
    const ui = await open(page, { delay: "20000" });
    await expect.poll(() => latestFilters(page)).toEqual([defaultPeriod]);
    const before = await orders(page);
    const inFlight = before.length - 1;
    expect(before[inFlight]?.aborted).toBe(false);

    await ui.search.fill("Customer 1");
    await expect.poll(() => latestFilters(page)).toEqual([defaultPeriod, search("Customer 1")]);
    await expect.poll(async () => (await orders(page))[inFlight]?.aborted).toBe(true);
    expect((await orders(page)).at(-1)?.aborted).toBe(false);
    // Still waiting for the new request, so nothing was answered in between.
    await expect(page.locator(READY)).toHaveCount(0);
  });
});

test.describe("controlled state.filters", () => {
  test("a change in the bar is reported and applied; the parent's values decide bar and rows", async ({
    page,
  }) => {
    // The parent starts without `state.filters`: the renderer manages them, from each defaultValue.
    const ui = await open(page);
    await expectSales(page, 12, byDefault);

    await ui.channel.selectOption("Retail");
    await expect
      .poll(() => reported(page))
      .toEqual({ channel: "Retail", year: "2026", period: { from: "2025-04-01" } });
    await expectSales(page, 4, (s) => byDefault(s) && s.channel === "Retail");

    // `state.filters` is authoritative: what it does not list has no value, defaults included.
    await parentSets(page, { year: "2025", region: ["East"] });
    await expect(ui.year).toHaveValue("2025");
    await expect(ui.region).toContainText("1 selected");
    await expect(ui.channel).toHaveValue("");
    await expect(ui.from).toHaveValue("");
    await expectSales(page, 3, (s) => s.year === 2025 && s.region === "East");

    // The next change in the bar builds on the parent's values.
    await ui.search.fill("basic");
    await expect
      .poll(() => reported(page))
      .toMatchObject({ year: "2025", region: ["East"], q: "basic" });
    await expectSales(
      page,
      3,
      (s) => s.year === 2025 && s.region === "East" && s.product === "Basic plan",
    );

    await parentSets(page, {});
    await expect(ui.year).toHaveValue("");
    await expect(ui.from).toHaveValue("");
    await expect(ui.search).toHaveValue("");
    await expectSales(page, 24, () => true);
  });

  test("a parent that ignores onStateChange keeps its rows", async ({ page }) => {
    const ui = await open(page, { lock: "1" });
    await parentSets(page, { channel: "Partner" });
    await expectSales(page, 8, (s) => s.channel === "Partner");

    await ui.channel.selectOption("Retail");
    await expect.poll(() => reported(page)).toMatchObject({ channel: "Retail" });
    await expect(ui.channel).toHaveValue("Partner");
    await expectSales(page, 8, (s) => s.channel === "Partner");
  });
});

test("report mode PDF: the condition summary comes before the content, and there is no bar", async ({
  page,
}) => {
  await open(page, { mode: "report" });
  await parentSets(page, { region: ["North", "South"], channel: "Retail", year: "2026" });
  await expect(block(page, "sales-table").locator("tbody tr td:first-child")).toHaveText([
    "Feb 15, 2026",
    "May 15, 2026",
  ]);
  await expect(page.locator(READY)).toBeVisible();

  const squash = (s: string) => s.replace(/\s+/g, "");
  const pdf = await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true });
  const text = squash(
    parsePdf(pdf)
      .map((p) => p.text)
      .join(""),
  );
  const content = text.indexOf(squash("Use the filters to narrow"));
  expect(content, "the first block is not in the PDF").toBeGreaterThan(-1);
  const head = text.slice(0, content);
  // Part by part: how the entries are joined is not this test's concern.
  for (const part of ["Filters applied", "Region: North", "South", "Channel: Retail", "Year: 2026"])
    expect(head).toContain(squash(part));
  // A control of the filter bar.
  expect(text).not.toContain(squash("Clear all"));
});
