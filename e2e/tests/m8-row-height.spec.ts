// M8 3.7 (docs/design/v1/m8.md): the CSS variable `--distill-row-height` sets the height of the rows of a
// screen table.
//   - every kind of row, the scroll region and the loading skeleton take the value; rows never wrap
//   - a change while scrolled keeps the first visible row, the focus, the loaded range and the open detail
//   - the header row, cards, print and slides do not change
// The documents are built here and served to the playground's e2e pages (`docUrl`).
import { expect, type Page, test } from "@playwright/test";

const ROOT = "[data-distill-root]";
const READY = `${ROOT}[data-distill-ready="true"]`;
const DOC_PATH = "/e2e-fixtures/m8-row-height.json";
const VARIABLE = "--distill-row-height";
const SCROLLER = "[data-distill-table-scroller]";
const DATA_ROWS = "tbody tr[aria-rowindex]:not([data-distill-spacer])";
// A table that is not virtualized gives its rows no `aria-rowindex`.
const PLAIN_ROWS = '[data-distill-block="plain"] tbody tr:not([data-distill-total-row])';

const columns = [
  { key: "name", label: "Name", type: "string" },
  { key: "team", label: "Team", type: "string" },
  { key: "sales", label: "Sales", type: "number" },
];
const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    name: `row-${String(i).padStart(5, "0")} with a name that is far too long to fit in its column`,
    team: i % 2 === 0 ? "east" : "west",
    sales: i,
  }));

const inline = (count: number) => ({ type: "inline", columns, rows: rows(count) });
const ref = (sourceKey: string) => ({ type: "ref", sourceKey, columns });
const table = (id: string, dataset: string, props: object = {}) => ({
  id,
  type: "table",
  title: id,
  dataset,
  props,
});
const detail = { rowDetail: { columns: ["name"] } };
const total = { totalRow: { label: "Total", values: { sales: 1 } } };

function documentOf(datasets: Record<string, object>, children: object[]) {
  return {
    version: "1",
    minRenderer: "0.7.0",
    meta: { title: "Row height", locale: "en-US" },
    datasets,
    root: { id: "root", type: "grid", children },
  };
}

const kindsDoc = documentOf({ sales: inline(1000), few: inline(5) }, [
  table("grouped", "sales", { groupBy: { field: "team" }, ...detail, ...total }),
  table("plain", "few", total),
]);
const bigDoc = documentOf({ sales: inline(10_000) }, [
  table("big", "sales", { ...detail, ...total }),
]);
const refDoc = documentOf({ sales: ref("sales") }, [table("orders", "sales", detail)]);
const twoRefDoc = documentOf({ a: ref("a"), b: ref("b") }, [
  table("first", "a", detail),
  table("second", "b", detail),
]);

/** What the two e2e pages put on `window`, reduced to what this spec reads. */
interface ProbeWindow {
  __distill: { resolverCalls: { page: number }[] };
  __resolved?: number;
  __attachScroll: () => void;
}

interface Options {
  height?: string;
  query?: string;
  path?: string;
}

/** Opens `doc` on an e2e page; `height` is the value of the variable from the start. */
async function open(
  page: Page,
  doc: object,
  { height, query = "", path = "/e2e.html" }: Options = {},
) {
  // By path: a glob would also match the page, whose query ends with the path.
  await page.route(
    (url) => url.pathname === DOC_PATH,
    (route) => route.fulfill({ json: doc }),
  );
  // The script runs before the parser makes <html>, so set the variable when the element appears.
  if (height)
    await page.addInitScript(
      ([name, value]) => {
        new MutationObserver((_, observer) => {
          if (!document.documentElement) return;
          document.documentElement.style.setProperty(name!, value!);
          observer.disconnect();
        }).observe(document, { childList: true });
      },
      [VARIABLE, height],
    );
  await page.goto(`${path}?docUrl=${DOC_PATH}${query}`);
}

const setHeight = (page: Page, value: string) =>
  page.evaluate(
    ([name, v]) => document.documentElement.style.setProperty(name!, v!),
    [VARIABLE, value],
  );

async function heightsOf(page: Page, selector: string): Promise<number[]> {
  return page
    .locator(selector)
    .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
}

/** Every element `selector` matches is `height` tall (and there is at least one). */
async function expectHeights(page: Page, selector: string, height: number) {
  await expect
    .poll(async () => [...new Set(await heightsOf(page, selector))], { message: selector })
    .toEqual([height]);
}

/** Text of the first body row visible below the line `inset` px under the top of `container`. */
const topRow = (page: Page, container: string, inset: number) =>
  page.evaluate(
    ([selector, px, dataRows]) => {
      const box = document.querySelector(selector as string)!;
      const line = box.getBoundingClientRect().top + (px as number);
      const row = [...box.querySelectorAll(dataRows as string)].find(
        (tr) => tr.getBoundingClientRect().bottom > line + 1,
      );
      return row?.textContent;
    },
    [container, inset, DATA_ROWS] as const,
  );

const focusedRow = (page: Page) =>
  page.evaluate(() => document.activeElement?.closest("tr")?.textContent ?? null);

/** Scrolls `selector` and waits for the rows drawn for that position. */
async function scrollTo(page: Page, selector: string, top: number) {
  await page
    .locator(selector)
    .first()
    .evaluate((el, y) => (el.scrollTop = y), top);
  await page.waitForTimeout(300);
}

test.describe("the value of the variable", () => {
  test("sets the height of data, group, total and detail-button rows and of the scroll region", async ({
    page,
  }) => {
    await open(page, kindsDoc, { height: "52px" });
    await expect(page.locator(READY)).toBeVisible();
    const grouped = '[data-distill-block="grouped"]';
    await expectHeights(page, `${grouped} ${DATA_ROWS}`, 52);
    await expectHeights(page, `${grouped} [data-distill-group-heading]`, 52);
    await expectHeights(page, `${grouped} [data-distill-total-row]`, 52);
    await expectHeights(page, `${grouped} tbody button[aria-expanded]`, 52);
    await expectHeights(page, `${grouped} ${SCROLLER}`, 44 + 10 * 52);
    // The header row keeps 44px (plus its border line).
    await expectHeights(page, `${grouped} thead tr`, 45);
    // A table that is not virtualized.
    await expectHeights(page, PLAIN_ROWS, 52);
  });

  test("is rounded, kept between 28 and 80, and ignored when it cannot be read", async ({
    page,
  }) => {
    await open(page, kindsDoc);
    await expect(page.locator(READY)).toBeVisible();
    const data = PLAIN_ROWS;
    await expectHeights(page, data, 36);
    for (const [value, height] of [
      ["2.5rem", 40],
      ["calc(1rem + 20.6px)", 37],
      ["200px", 80],
      ["50%", 36],
      ["20px", 28],
      ["abc", 36],
      ["44px", 44],
      ["0", 36],
      ["calc(50% + 20px)", 28],
      ["-10px", 36],
    ] as const) {
      await setHeight(page, value);
      await expectHeights(page, data, height);
    }
  });

  test("wins over the compact density", async ({ page }) => {
    await open(page, kindsDoc, { height: "48px", query: "&density=compact" });
    await expectHeights(page, PLAIN_ROWS, 48);
  });

  test("is set on loading and failed rows and on the retry button's row", async ({ page }) => {
    await open(page, refDoc, { height: "60px", query: "&failPage=1&delay=300&rows=1000" });
    await expect(page.locator(READY)).toBeVisible();
    await scrollTo(page, SCROLLER, 44 + 150 * 60);
    await expectHeights(page, 'tr[data-distill-row-state="failed"]', 60);
    await scrollTo(page, SCROLLER, 44 + 700 * 60);
    await expectHeights(page, DATA_ROWS, 60);
  });

  for (const [name, height, query, expected] of [
    ["unset", undefined, "", 36],
    ["the compact density", undefined, "&density=compact", 29],
    ["28px", "28px", "", 28],
    ["36px", "36px", "", 36],
    ["44px", "44px", "", 44],
    ["60px", "60px", "", 60],
  ] as const) {
    test(`a failed row is as tall as a data row (${name})`, async ({ page }) => {
      await open(page, refDoc, {
        ...(height ? { height } : {}),
        query: `&failPage=1&rows=1000${query}`,
      });
      await expect(page.locator(READY)).toBeVisible();
      await expectHeights(page, DATA_ROWS, expected);
      await scrollTo(page, SCROLLER, 44 + 150 * expected);
      const failed = page.locator('tr[data-distill-row-state="failed"]').first();
      await expect(failed).toBeVisible();
      const row = (await failed.boundingBox())!.height;
      const button = (await failed.locator("button[data-distill-retry]").boundingBox())!;
      console.log(`failed row (${name}): row ${row}, data ${expected}, button ${button.height}`);
      expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(44);
      expect(row).toBe(expected);
    });
  }

  test("sets the height of the skeleton of a card table that still waits for its scroll element", async ({
    page,
  }) => {
    const doc = documentOf({ sales: ref("sales") }, [table("cards", "sales", { mobile: "cards" })]);
    await page.setViewportSize({ width: 390, height: 800 });
    await open(page, doc, { path: "/e2e-scroll.html", query: "&rows=150", height: "60px" });
    await page.waitForFunction(() => ((window as unknown as ProbeWindow).__resolved ?? 0) >= 1);
    await expectHeights(page, `[data-distill-block="cards"] [aria-busy="true"]`, 44 + 5 * 60);
  });

  test("sets the height of the loading skeleton: the header and 5 rows", async ({ page }) => {
    await open(page, refDoc, { height: "60px", query: "&delay=3000" });
    await expectHeights(page, `[data-distill-block="orders"] [aria-busy="true"]`, 44 + 5 * 60);
  });

  test("drops the height kept for a later load when it was drawn at another row height", async ({
    page,
  }) => {
    await open(page, refDoc, { query: "&delay=1500&rows=20" });
    await expect(page.locator(READY)).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: "Sales" }).click();
    const loading = `[data-distill-block="orders"] [aria-busy="true"]`;
    await expect(page.locator(loading)).toBeVisible();
    await setHeight(page, "60px");
    // Not the height of the 36px rows: that of the first load, at the new row height.
    await expectHeights(page, loading, 44 + 5 * 60);
  });

  test("shows the parts of a 28px row whole", async ({ page }) => {
    await open(page, kindsDoc, { height: "28px" });
    await expect(page.locator(READY)).toBeVisible();
    const clipped = await page
      .locator('[data-distill-block="grouped"] tbody tr[aria-rowindex] :is(button, a)')
      .evaluateAll(
        (els) =>
          els.filter((el) => {
            const part = el.getBoundingClientRect();
            const row = el.closest("tr")!.getBoundingClientRect();
            return part.top < row.top - 1 || part.bottom > row.bottom + 1;
          }).length,
      );
    expect(clipped).toBe(0);
  });
});

test.describe("a change while scrolled, inside the block", () => {
  const big = `[data-distill-block="big"] ${SCROLLER}`;

  async function scrolledHalfWay(page: Page) {
    await open(page, bigDoc);
    await expect(page.locator(READY)).toBeVisible();
    // Row 5000, 10px of it above the header's edge.
    await scrollTo(page, big, 5000 * 36 + 10);
  }

  for (const height of ["60px", "28px"]) {
    test(`keeps the row under the sticky header (${height})`, async ({ page }) => {
      await scrolledHalfWay(page);
      const before = await topRow(page, big, 44);
      expect(before).toContain("row-05000");
      await setHeight(page, height);
      await expectHeights(page, `${big} ${DATA_ROWS}`, Number.parseInt(height, 10));
      await page.waitForTimeout(300);
      expect(await topRow(page, big, 44)).toBe(before);
    });

    test(`keeps the focus on the same row's button (${height})`, async ({ page }) => {
      await scrolledHalfWay(page);
      const button = page
        .locator(`${big} tr`, { hasText: "row-05004" })
        .locator("button[aria-expanded]");
      await button.focus();
      const before = await focusedRow(page);
      expect(before).toContain("row-05004");
      await setHeight(page, height);
      await expectHeights(page, `${big} ${DATA_ROWS}`, Number.parseInt(height, 10));
      await page.waitForTimeout(300);
      expect(await focusedRow(page)).toBe(before);
    });
  }

  test("keeps an open detail open", async ({ page }) => {
    await scrolledHalfWay(page);
    const button = page
      .locator(`${big} tr`, { hasText: "row-05001" })
      .locator("button[aria-expanded]");
    await button.click();
    await expect(page.locator(`${big} [data-distill-row-detail]`)).toBeVisible();
    const before = await topRow(page, big, 44);
    await setHeight(page, "60px");
    await expectHeights(
      page,
      `${big} ${DATA_ROWS}:not([data-distill-row-detail]):not(:has([data-distill-row-detail]))`,
      60,
    );
    await expect(page.locator(`${big} [data-distill-row-detail]`)).toBeVisible();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    expect(await topRow(page, big, 44)).toBe(before);
  });

  test("asks for no other range of a ref dataset", async ({ page }) => {
    await open(page, refDoc, { query: "&rows=10000" });
    await expect(page.locator(READY)).toBeVisible();
    const scroller = `[data-distill-block="orders"] ${SCROLLER}`;
    await scrollTo(page, scroller, 5030 * 36);
    await expect(page.locator(`${scroller} ${DATA_ROWS}`).first()).toContainText("Name ");
    await page.waitForTimeout(500);
    const calls = () =>
      page.evaluate(() =>
        (window as unknown as ProbeWindow).__distill.resolverCalls.map((c) => c.page),
      );
    const before = await calls();
    for (const height of ["60px", "28px", "80px", ""]) {
      await setHeight(page, height);
      await page.waitForTimeout(400);
    }
    expect(await calls()).toEqual(before);
  });

  test(
    "keeps the position of a table that changes while it is hidden",
    { tag: "@cross-browser" },
    async ({ page }) => {
      await scrolledHalfWay(page);
      const before = await topRow(page, big, 44);
      const root = page.locator(ROOT);
      await root.evaluate((el) => (el.parentElement!.style.display = "none"));
      await setHeight(page, "60px");
      await page.waitForTimeout(200);
      await root.evaluate((el) => (el.parentElement!.style.display = ""));
      await expectHeights(page, `${big} ${DATA_ROWS}`, 60);
      await page.waitForTimeout(300);
      expect(await topRow(page, big, 44)).toBe(before);
    },
  );
});

test.describe("a change while scrolled, with a host scroll element", () => {
  const HOST = '[data-testid="host-scroller"]';
  const second = '[data-distill-block="second"]';

  async function scrolledInTheSecondTable(page: Page) {
    await page.setViewportSize({ width: 390, height: 800 });
    await open(page, twoRefDoc, { path: "/e2e-scroll.html", query: "&rows=2000" });
    await page.waitForFunction(() => ((window as unknown as ProbeWindow).__resolved ?? 0) >= 2);
    await page.evaluate(() => (window as unknown as ProbeWindow).__attachScroll());
    await expect(page.locator(READY)).toBeVisible();
    // Into the second table: the first one is passed whole.
    const offset = await page.locator(`${second} tbody`).evaluate((body) => {
      const host = body.closest('[data-testid="host-scroller"]')!;
      return body.getBoundingClientRect().top - host.getBoundingClientRect().top + host.scrollTop;
    });
    await scrollTo(page, HOST, offset + 1000 * 36 + 10);
    await page.waitForTimeout(500);
  }

  const top = (page: Page) =>
    page.evaluate(
      ([host, table, dataRows]) => {
        const line = document.querySelector(host!)!.getBoundingClientRect().top;
        return [...document.querySelectorAll(`${table} ${dataRows}`)].find(
          (tr) => tr.getBoundingClientRect().bottom > line + 1,
        )?.textContent;
      },
      [HOST, second, DATA_ROWS],
    );

  for (const height of ["60px", "29px"]) {
    test(`keeps the first visible row of two tables in one scroll (${height})`, async ({
      page,
    }) => {
      await scrolledInTheSecondTable(page);
      const before = await top(page);
      const name = /Name \d+/.exec(before ?? "")?.[0];
      expect(name).toBeDefined();
      const button = page
        .locator(`${second} tr`, { hasText: new RegExp(`${name}(?!\\d)`) })
        .locator("button[aria-expanded]");
      await button.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
      const focused = await focusedRow(page);
      await setHeight(page, height);
      await expectHeights(page, `${second} ${DATA_ROWS}`, Number.parseInt(height, 10));
      await page.waitForTimeout(500);
      expect(await top(page)).toBe(before);
      expect(await focusedRow(page)).toBe(focused);
    });
  }

  test("moves the focus to the table when its row is no longer drawn", async ({ page }) => {
    await scrolledInTheSecondTable(page);
    const lower = page.locator(`${second} ${DATA_ROWS}`).filter({ visible: true });
    const index = await lower.evaluateAll((trs) => {
      const host = document.querySelector('[data-testid="host-scroller"]')!.getBoundingClientRect();
      return trs.filter((tr) => tr.getBoundingClientRect().top < host.bottom - 40).length - 1;
    });
    await lower
      .nth(index)
      .locator("button[aria-expanded]")
      .evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
    await setHeight(page, "80px");
    await expectHeights(page, `${second} ${DATA_ROWS}`, 80);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const active = document.activeElement;
          return active === document.body ? "body" : (active?.tagName ?? "none");
        }),
      )
      .not.toBe("body");
  });
});

test.describe("the reading position in a host scroll element", () => {
  const HOST = '[data-testid="host-scroller"]';
  const block = (id: string) => `[data-distill-block="${id}"]`;
  const note = { id: "note", type: "markdown", props: { content: "Read this line." } };

  /** A table per region (inline) or per value of `values` (ref, each loading its own rows). */
  const repeatOf = (dataset: string, values?: string[]) => ({
    id: "each",
    type: "repeat",
    dataset,
    props: {
      by: values ? "team" : "region",
      ...(values ? { values } : {}),
      template: { id: "cell", type: "table", props: {} },
    },
  });

  interface Update {
    document?: object;
    density?: "comfortable" | "compact";
  }
  const update = (page: Page, next: Update) =>
    page.evaluate(
      (value) => (window as unknown as { __update(next: unknown): void }).__update(value),
      next,
    );

  async function openHost(
    page: Page,
    doc: object,
    { height, query = "", attach = true }: Options & { attach?: boolean } = {},
  ) {
    await page.setViewportSize({ width: 390, height: 800 });
    await open(page, doc, {
      path: "/e2e-scroll.html",
      query: `&rows=2000${query}`,
      ...(height ? { height } : {}),
    });
    await expect(page.locator(HOST)).toBeVisible();
    if (attach) {
      await page.evaluate(() => (window as unknown as ProbeWindow).__attachScroll());
      await expect(page.locator(HOST).locator("tbody tr").first()).toBeVisible();
    }
    await page.waitForTimeout(500);
  }

  /** Where `selector` starts, from the top of the host's scroll element. */
  const offsetOf = (page: Page, selector: string) =>
    page.locator(selector).evaluate((el) => {
      const host = el.closest('[data-testid="host-scroller"]')!;
      return el.getBoundingClientRect().top - host.getBoundingClientRect().top;
    });

  /** Scrolls so that the top of `selector` is `past` px above the top of the scroll element. */
  async function scrollPast(page: Page, selector: string, past: number) {
    const offset = await offsetOf(page, selector);
    await page.locator(HOST).evaluate((el, y) => (el.scrollTop += y), offset + past);
    await page.waitForTimeout(500);
  }

  const firstRow = async (page: Page, table: string) =>
    /(row-|Name )\d+/.exec(
      (await page.evaluate(
        ([host, selector, dataRows]) => {
          const line = document.querySelector(host!)!.getBoundingClientRect().top;
          return [...document.querySelectorAll(`${selector} ${dataRows}`)].find(
            (tr) => tr.getBoundingClientRect().bottom > line + 1,
          )?.textContent;
        },
        [HOST, table, DATA_ROWS],
      )) ?? "",
    )?.[0];

  async function change(page: Page, height: string, table: string) {
    await setHeight(page, height);
    await expectHeights(page, `${table} ${DATA_ROWS}`, Number.parseInt(height, 10));
    await page.waitForTimeout(500);
  }

  test("keeps the row when the rows shrink far down a table", async ({ page }) => {
    await openHost(page, refDoc, { height: "60px" });
    await scrollPast(page, `${block("orders")} tbody`, 1500 * 60 + 10);
    const before = await firstRow(page, block("orders"));
    expect(before).toBeDefined();
    await change(page, "28px", block("orders"));
    expect(await firstRow(page, block("orders"))).toBe(before);
  });

  test("keeps the row when two tables shrink near the end of the page", async ({ page }) => {
    await openHost(page, twoRefDoc, { height: "60px" });
    await scrollPast(page, `${block("second")} tbody`, 1970 * 60 + 10);
    const before = await firstRow(page, block("second"));
    expect(before).toBeDefined();
    await change(page, "28px", block("second"));
    expect(await firstRow(page, block("second"))).toBe(before);
  });

  /** The note stays where it is while the rows of `table` grow and shrink again. */
  async function expectNoteStill(page: Page, table: string) {
    await scrollPast(page, block("note"), -40);
    const before = await offsetOf(page, block("note"));
    expect(Math.abs(before - 40)).toBeLessThanOrEqual(1);
    for (const height of ["60px", "36px"]) {
      await setHeight(page, height);
      await expectHeights(page, `${table} tbody tr`, Number.parseInt(height, 10));
      await page.waitForTimeout(500);
      expect(Math.abs((await offsetOf(page, block("note"))) - before)).toBeLessThanOrEqual(1);
    }
  }

  test("keeps the text in place below a plain table, above a virtual one", async ({ page }) => {
    const doc = documentOf({ few: inline(50), many: inline(1000) }, [
      table("small", "few"),
      note,
      table("large", "many"),
    ]);
    await openHost(page, doc);
    await expectNoteStill(page, block("small"));
  });

  test("keeps the text in place on a page of plain tables", async ({ page }) => {
    const doc = documentOf({ few: inline(50) }, [
      table("small", "few"),
      note,
      table("after", "few"),
    ]);
    await openHost(page, doc);
    await expectNoteStill(page, block("small"));
  });

  test("keeps the text in place below a loading view", async ({ page }) => {
    const doc = documentOf({ slow: ref("slow"), few: inline(50), many: inline(1000) }, [
      table("waiting", "slow"),
      note,
      table("large", "many"),
      table("small", "few"),
    ]);
    await openHost(page, doc, { query: "&pending=slow" });
    await expect(page.locator(`${block("waiting")} [aria-busy="true"]`)).toBeVisible();
    await expectNoteStill(page, block("small"));
  });

  test("keeps the text in place below repeat placeholders", async ({ page }) => {
    const regions = {
      type: "inline",
      columns: [{ key: "region", label: "Region", type: "string" }, ...columns],
      rows: rows(120).map((row, i) => ({ ...row, region: `region-${String(i % 60)}` })),
    };
    const doc = documentOf({ regions, few: inline(50) }, [
      repeatOf("regions"),
      note,
      table("small", "few"),
    ]);
    await openHost(page, doc);
    await expectNoteStill(page, block("small"));
    // The jump past them mounted only the replicas near the edge: the others are still placeholders.
    expect(await page.locator(`${block("each")} table`).count()).toBeLessThan(60);
  });

  // Chromium only, a Safari known limit: a new table renders at the density's row height and again at the
  // variable's before paint, and WebKit then drops its scroll anchoring correction, so the text jumps.
  test("keeps the text in place while tables mount above it with the variable set", async ({
    page,
  }) => {
    const regions = {
      type: "inline",
      columns: [{ key: "region", label: "Region", type: "string" }, ...columns],
      rows: rows(1600).map((row, i) => ({ ...row, region: `region-${String(i % 8)}` })),
    };
    const doc = documentOf({ regions, few: inline(50) }, [
      repeatOf("regions"),
      note,
      table("small", "few"),
    ]);
    await openHost(page, doc, { height: "60px" });
    // What `KeepReading` does is visible on the scroll element: it switches anchoring off.
    await page.locator(HOST).evaluate((el) => {
      const seen: string[] = [];
      (window as unknown as { __anchoring: string[] }).__anchoring = seen;
      new MutationObserver(() => seen.push(el.style.overflowAnchor)).observe(el, {
        attributeFilter: ["style"],
      });
    });
    const switchedOff = () =>
      page.evaluate(() =>
        (window as unknown as { __anchoring: string[] }).__anchoring.includes("none"),
      );
    const mounted = () => page.locator(`${block("each")} table`).count();
    // Past the repeat at once, and upwards from there: replicas mount above what is being read.
    await scrollPast(page, block("note"), -40);
    const first = await mounted();
    // Upwards from there, further replicas mount above the one being read.
    for (let step = 0; step < 6; step++) {
      const before = await page.locator(HOST).evaluate((el) => {
        el.scrollTop -= 400;
        const line = el.getBoundingClientRect().top;
        const read = [...el.querySelectorAll("tbody tr[aria-rowindex], h3, h4")].find(
          (item) => item.getBoundingClientRect().top > line,
        )!;
        (window as unknown as { __read: Element }).__read = read;
        return read.getBoundingClientRect().top - line;
      });
      await page.waitForTimeout(500);
      const after = await page.locator(HOST).evaluate((el) => {
        const { __read } = window as unknown as { __read: Element };
        return __read.getBoundingClientRect().top - el.getBoundingClientRect().top;
      });
      expect(Math.abs(after - before), `step ${String(step)}`).toBeLessThanOrEqual(1);
    }
    expect(await mounted()).toBeGreaterThan(first);
    // Mounting is left to the browser's anchoring; a later change of the variable is not.
    expect(await switchedOff()).toBe(false);
    await setHeight(page, "28px");
    await expect.poll(switchedOff).toBe(true);
  });

  test("keeps the row inside a `display: contents` wrapper", async ({ page }) => {
    await openHost(page, refDoc, { height: "60px", query: "&wrapper=contents" });
    await scrollPast(page, `${block("orders")} tbody`, 1500 * 60 + 10);
    const before = await firstRow(page, block("orders"));
    expect(before).toBeDefined();
    await change(page, "28px", block("orders"));
    expect(await firstRow(page, block("orders"))).toBe(before);
  });

  test("keeps the text in place below replica placeholders without anchoring", async ({ page }) => {
    const values = Array.from({ length: 20 }, (_, i) => `p${String(i)}`);
    const filler = (id: string) => ({
      id,
      type: "markdown",
      props: { content: "Filler.\n\n".repeat(100) },
    });
    // No table is ever mounted here: one that is would put the place back for the placeholders too.
    const doc = documentOf({ orders: ref("orders") }, [
      filler("before"),
      repeatOf("orders", values),
      filler("between"),
      note,
      filler("after"),
    ]);
    await openHost(page, doc, { attach: false });
    await page.evaluate(() => (window as unknown as ProbeWindow).__attachScroll());
    await scrollPast(page, block("note"), -40);
    expect(Math.abs((await offsetOf(page, block("note"))) - 40)).toBeLessThanOrEqual(1);
    // As in a browser that does not anchor the scroll position.
    await page.locator(HOST).evaluate((el) => (el.style.overflowAnchor = "none"));
    expect(await page.locator(`${block("each")} table`).count()).toBe(0);
    const scrollHeight = () => page.locator(HOST).evaluate((el) => el.scrollHeight);
    for (const height of ["60px", "36px"]) {
      const was = await scrollHeight();
      await setHeight(page, height);
      await expect.poll(scrollHeight).not.toBe(was);
      await page.waitForTimeout(500);
      expect(Math.abs((await offsetOf(page, block("note"))) - 40)).toBeLessThanOrEqual(1);
    }
  });

  // Chromium only, a Safari known limit: WebKit itself returns the scroll element to the top when it is
  // hidden and shown and its content has a `container-type` element.
  for (const by of ["the variable", "the density"] as const) {
    test(`keeps the row when ${by} changes while the scroll element is hidden`, async ({
      page,
    }) => {
      await openHost(page, refDoc);
      await scrollPast(page, `${block("orders")} tbody`, 1000 * 36 + 10);
      const before = await firstRow(page, block("orders"));
      expect(before).toBeDefined();
      const host = page.locator(HOST);
      const hideAndShow = async (change?: () => Promise<unknown>) => {
        await host.evaluate((el) => (el.style.display = "none"));
        await page.waitForTimeout(200);
        await change?.();
        await page.waitForTimeout(200);
        await host.evaluate((el) => (el.style.display = ""));
        await page.waitForTimeout(500);
      };
      // Control: hiding alone keeps the place in this browser.
      await hideAndShow();
      expect(await firstRow(page, block("orders"))).toBe(before);
      await hideAndShow(() =>
        by === "the variable" ? setHeight(page, "60px") : update(page, { density: "compact" }),
      );
      await expectHeights(page, `${block("orders")} ${DATA_ROWS}`, by === "the variable" ? 60 : 29);
      expect(await firstRow(page, block("orders"))).toBe(before);
    });
  }

  // The place cannot be written while the scroller is hidden, and its drawn size may be the assumed one
  // already, so that no render follows when it is shown.
  for (const [name, densities] of [
    ["stays while hidden", []],
    ["changes while hidden", ["compact"]],
    ["changes and changes back while hidden", ["compact", "comfortable"]],
  ] as const) {
    test(
      `keeps the row of the block's own scroller when the density ${name}`,
      { tag: "@cross-browser" },
      async ({ page }) => {
        await openHost(page, documentOf({ sales: inline(2000) }, [table("t", "sales")]), {
          attach: false,
        });
        const scroller = `${block("t")} ${SCROLLER}`;
        await expect(page.locator(scroller)).toBeVisible();
        await scrollTo(page, scroller, 1000 * 36 + 10);
        const before = await topRow(page, scroller, 46);
        expect(before).toContain("row-01000");
        const host = page.locator(HOST);
        await host.evaluate((el) => (el.style.display = "none"));
        await page.waitForTimeout(200);
        for (const density of densities) {
          await update(page, { density });
          await page.waitForTimeout(200);
        }
        await host.evaluate((el) => (el.style.display = ""));
        await page.waitForTimeout(500);
        expect(await topRow(page, scroller, 46)).toBe(before);
      },
    );
  }

  test(
    "shows the cards of the block's own scroller again after the density changed while hidden",
    { tag: "@cross-browser" },
    async ({ page }) => {
      const doc = documentOf({ sales: inline(2000) }, [table("t", "sales", { mobile: "cards" })]);
      await openHost(page, doc, { attach: false });
      const cards = `${block("t")} [data-distill-card]`;
      await expect(page.locator(cards).first()).toBeVisible();
      /** Cards inside the part of their scroller that is on screen. */
      const inView = () =>
        page.locator(cards).evaluateAll((els) => {
          let box = els[0]!.parentElement!;
          while (box.scrollHeight <= box.clientHeight) box = box.parentElement!;
          const { top, bottom } = box.getBoundingClientRect();
          return els.filter((el) => {
            const rect = el.getBoundingClientRect();
            return rect.bottom > top && rect.top < bottom;
          }).length;
        });
      await page
        .locator(cards)
        .first()
        .evaluate((el) => {
          let box = el.parentElement!;
          while (box.scrollHeight <= box.clientHeight) box = box.parentElement!;
          box.scrollTop = 20_000;
        });
      await page.waitForTimeout(500);
      const host = page.locator(HOST);
      await host.evaluate((el) => (el.style.display = "none"));
      await page.waitForTimeout(200);
      await update(page, { density: "compact" });
      await page.waitForTimeout(200);
      await host.evaluate((el) => (el.style.display = ""));
      await page.waitForTimeout(500);
      expect(await inView()).toBeGreaterThan(0);
    },
  );

  for (const path of ["host scroll element", "block's own scroller"] as const) {
    test(`ends where the list ends when it gets shorter with the new height (${path})`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const hosted = path === "host scroll element";
      const listOf = (count: number) => documentOf({ sales: inline(count) }, [table("t", "sales")]);
      const scroller = hosted ? HOST : `${block("t")} ${SCROLLER}`;
      const result = async (density?: "compact") => {
        await openHost(page, listOf(2000), { attach: hosted });
        await expect(page.locator(scroller)).toBeVisible();
        await scrollTo(page, scroller, 1500 * 36 + 10);
        await update(page, { document: listOf(300), ...(density ? { density } : {}) });
        await page.waitForTimeout(800);
        return page.locator(scroller).evaluate((el) => ({
          fromEnd: Math.round(el.scrollHeight - el.clientHeight - el.scrollTop),
          drawn: [...el.querySelectorAll("tbody tr")].some((tr) =>
            tr.textContent?.includes("row-00299"),
          ),
        }));
      };
      const control = await result();
      expect(control).toEqual({ fromEnd: 0, drawn: true });
      expect(await result("compact")).toEqual(control);
      await update(page, { document: listOf(0), density: "comfortable" });
      await page.waitForTimeout(300);
      expect(errors).toEqual([]);
    });
  }
});

test.describe("what does not change", () => {
  test("the cards of a narrow table", async ({ page }) => {
    const cardsDoc = documentOf({ few: inline(5) }, [table("cards", "few", { mobile: "cards" })]);
    await page.setViewportSize({ width: 390, height: 800 });
    await open(page, cardsDoc);
    await expect(page.locator(READY)).toBeVisible();
    const before = await page.locator('[data-distill-block="cards"]').boundingBox();
    await setHeight(page, "80px");
    await page.waitForTimeout(300);
    expect(await page.locator('[data-distill-block="cards"]').boundingBox()).toEqual(before);
  });

  for (const [name, query, media] of [
    ["the print target", "&target=print", "screen"],
    ["the printed report", "&mode=report&target=print", "print"],
    ["the browser's print of the screen page", "", "print"],
    ["slides", "&mode=slides", "screen"],
  ] as const) {
    test(`the rows of ${name}`, async ({ page }) => {
      await page.emulateMedia({ media });
      const measure = async (height?: string) => {
        await open(page, kindsDoc, { query, ...(height ? { height } : {}) });
        await expect(page.locator(READY)).toBeVisible();
        if (query === "" && media === "print")
          await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
        await page.waitForTimeout(500);
        return page
          .locator("tbody tr")
          .evaluateAll((els) =>
            els
              .filter((el) => el.getClientRects().length > 0)
              .map((el) => Math.round(el.getBoundingClientRect().height)),
          );
      };
      const unset = await measure();
      expect(unset.length).toBeGreaterThan(0);
      expect(await measure("80px")).toEqual(unset);
    });
  }
});
