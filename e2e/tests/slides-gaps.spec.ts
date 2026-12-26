// mode="slides" with filters, `when` and the slots (fixture: apps/playground/src/e2e/slides-gaps.tsx):
// a filter change does not take away an unsaved draft (and typing in search or date moves no focus),
// the plan counts the height of a `blockHeader` slot and follows a change of the slots, the live region
// does not keep a section a filter hid nor repeat the slide the reader is on, and the focus stays in the
// deck when new table rows re-plan it.
import { expect, test, type Page } from "@playwright/test";

const DOC_PATH = "/e2e-fixtures/slides-gaps.json";
const ROOT = "[data-distill-ready]";
const DECK = "[data-distill-slides]";
const STAGE = "[data-distill-slide-box]";
const LIVE = "[data-distill-slides-live]";
const STATUS = "[data-distill-cross-filter-status]";
const CLEAR_ALL = "すべて解除";

declare global {
  interface Window {
    __gaps: {
      reported: unknown[];
      clicks: unknown[];
      setFilters(filters: Record<string, unknown>): void;
      setHeader(header: "short" | "tall"): void;
      rerender(): void;
      heal(): void;
      release(rows: number): void;
    };
  }
}

test.use({ reducedMotion: "reduce", actionTimeout: 10_000 });

const column = (key: string, type: string) => ({ key, label: key, type });
const sales = (length: number) =>
  Array.from({ length }, (_, i) => ({
    region: i % 2 === 0 ? "East" : "West",
    product: i % 3 === 0 ? "Apple" : "Pear",
    day: "2025-05-01",
    sales: i + 1,
  }));
const dataset = (rows: number) => ({
  type: "inline",
  columns: [
    column("region", "string"),
    column("product", "string"),
    column("day", "date"),
    column("sales", "number"),
  ],
  rows: sales(rows),
});

const filter = (id: string, type: string, field: string) => ({
  id,
  type,
  label: id,
  bindings: [{ dataset: "few", field }],
});

const doc = (children: object[]) => ({
  version: "1",
  meta: { title: "Slides gaps", locale: "ja" },
  datasets: { few: dataset(4), many: dataset(40) },
  filters: [
    filter("region", "multi_select", "region"),
    filter("product", "select", "product"),
    filter("q", "search", "product"),
    filter("period", "date_range", "day"),
  ],
  root: { id: "root", type: "grid", children },
});

const section = (id: string, title: string, children: object[], extra: object = {}) => ({
  id,
  type: "section",
  title,
  children,
  ...extra,
});
const markdown = (id: string, content: string, extra: object = {}) => ({
  id,
  type: "markdown",
  props: { content },
  ...extra,
});
const table = (id: string, data = "few") => ({ id, type: "table", title: id, dataset: data });
const row = (id: string, children: object[]) => ({
  id,
  type: "stack",
  props: { direction: "horizontal" },
  children,
});
const chart = (id: string) => ({
  id,
  type: "chart",
  title: id,
  dataset: "few",
  props: {
    chartType: "bar",
    x: "region",
    series: [{ field: "sales", label: "Sales" }],
    crossFilter: { filter: "region" },
  },
});

async function open(page: Page, document: object, params: Record<string, string> = {}) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: document }));
  await page.goto(`/slides-gaps.html?${new URLSearchParams({ doc: DOC_PATH, ...params })}`);
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true", {
    timeout: 30_000,
  });
}

const reported = (page: Page) => page.evaluate(() => window.__gaps.reported);
const stage = (page: Page) => page.locator(STAGE);
const control = {
  search: (page: Page) => page.getByRole("searchbox", { name: "q" }),
  select: (page: Page) => page.getByRole("combobox", { name: "product" }),
  from: (page: Page) => page.locator('input[type="date"]').first(),
  region: (page: Page) => page.getByRole("button", { name: /^region/ }),
};

// ---- a filter change and an unsaved draft ------------------------------------------------------

/** Its only editable block is hidden by any filter. */
const DRAFT_DOC = doc([
  section("s1", "下書き", [
    // above the callout: its open edit form grows downwards, over what follows
    chart("by-region"),
    {
      id: "note",
      type: "callout",
      props: { body: "元の本文" },
      when: ["region", "product", "q", "period"].map((id) => ({ filter: id, op: "unset" })),
    },
  ]),
]);

async function writeDraft(page: Page) {
  await stage(page).locator("[data-distill-edit-button]").click();
  const field = stage(page).locator("form textarea");
  await field.fill("書きかけ");
  return field;
}

/** The draft is where it was, has the focus, and no change went out. */
async function held(page: Page) {
  const field = stage(page).locator("form textarea");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("書きかけ");
  expect(await reported(page)).toEqual([]);
}

for (const state of ["own", "held"]) {
  const params = { editable: "1", ...(state === "held" ? { state } : {}) };

  test(`a select picked with a draft open is not applied (${state} state)`, async ({ page }) => {
    await open(page, DRAFT_DOC, params);
    await writeDraft(page);
    await control.select(page).selectOption("Apple");
    await held(page);
    await expect(control.select(page)).toHaveValue("");
  });

  test(`a box checked with a draft open is not applied (${state} state)`, async ({ page }) => {
    await open(page, DRAFT_DOC, params);
    await writeDraft(page);
    await control.region(page).click();
    await page.getByRole("checkbox", { name: "East" }).click();
    await held(page);
    await control.region(page).click();
    await expect(page.getByRole("checkbox", { name: "East" })).not.toBeChecked();
  });
}

// Typing in a search or date control with a draft open: nothing is applied and the focus stays put.
/** Longer than the search debounce. */
const pause = (page: Page) => page.waitForTimeout(500);

async function untouched(page: Page) {
  await expect(stage(page).locator("form textarea")).toHaveValue("書きかけ");
  expect(await reported(page)).toEqual([]);
}

const TYPED = [
  {
    what: "search",
    input: (page: Page) => control.search(page),
    type: (page: Page) => control.search(page).pressSequentially("App", { delay: 20 }),
    typed: "App",
  },
  {
    what: "date",
    input: (page: Page) => control.from(page),
    type: (page: Page) => control.from(page).fill("2025-01-01"),
    typed: "2025-01-01",
  },
];

for (const { what, input, type, typed } of TYPED) {
  for (const state of ["own", "held"]) {
    test(`typing a ${what} with a draft open moves no focus, and leaving puts it back (${state} state)`, async ({
      page,
    }) => {
      await open(page, DRAFT_DOC, { editable: "1", ...(state === "held" ? { state } : {}) });
      await writeDraft(page);
      await type(page);
      await pause(page);
      await expect(input(page)).toBeFocused();
      await expect(input(page)).toHaveValue(typed);
      await untouched(page);
      await control.select(page).focus();
      await expect(input(page)).toHaveValue("");
      await expect(control.select(page)).toBeFocused();
      await untouched(page);
    });
  }

  for (const when of ["at once", "after a pause"]) {
    test(`Enter on a typed ${what} ${when} gives the draft the focus and leaves its text`, async ({
      page,
    }) => {
      await open(page, DRAFT_DOC, { editable: "1" });
      await writeDraft(page);
      await type(page);
      if (when === "after a pause") await pause(page);
      await page.keyboard.press("Enter");
      await expect(stage(page).locator("form textarea")).toBeFocused();
      await expect(input(page)).toHaveValue("");
      await pause(page);
      await untouched(page);
    });
  }
}

// Safari confirms a conversion after `compositionend`: `isComposing` is false, `keyCode` is 229.
for (const [how, init] of [
  ["isComposing", { isComposing: true }],
  ["keyCode 229", { keyCode: 229 }],
] as const)
  test(`Enter that ends an IME composition (${how}) refuses nothing`, async ({ page }) => {
    await open(page, DRAFT_DOC, { editable: "1" });
    await writeDraft(page);
    await control.search(page).fill("App");
    await control.search(page).dispatchEvent("keydown", { key: "Enter", ...init });
    await expect(control.search(page)).toBeFocused();
    await expect(control.search(page)).toHaveValue("App");
    await untouched(page);
  });

test("Enter with keyCode 229 and no draft applies the search at once", async ({ page }) => {
  await open(page, DRAFT_DOC, { editable: "1" });
  await control.search(page).fill("App");
  await control.search(page).dispatchEvent("keydown", { key: "Enter", keyCode: 229 });
  expect(await reported(page)).toEqual([{ q: "App" }]);
});

test("Enter in the search box without a draft applies it at once", async ({ page }) => {
  await open(page, DRAFT_DOC, { editable: "1" });
  await control.search(page).fill("App");
  await control.search(page).press("Enter");
  expect(await reported(page)).toEqual([{ q: "App" }]);
  await expect(control.search(page)).toBeFocused();
});

test("a chart click with a draft open filters nothing and is never announced", async ({ page }) => {
  await open(page, DRAFT_DOC, { editable: "1" });
  await writeDraft(page);
  await stage(page).locator('[data-distill-mark][data-row="0"]').click();
  await held(page);
  await expect(page.locator(STATUS)).toHaveText("");
  // the host still hears the click
  expect(await page.evaluate(() => window.__gaps.clicks.length)).toBe(1);
  // the same value, chosen from the bar once the draft is gone, is not the click's doing
  await stage(page).locator("form textarea").fill("元の本文");
  await control.region(page).click();
  await page.getByRole("checkbox", { name: "East" }).check();
  await expect.poll(() => reported(page)).toEqual([{ region: ["East"] }]);
  await expect(page.locator(STATUS)).toHaveText("");
});

/** "Clear all" with a draft: the block stays whatever the filters say. */
test("clearing all filters with a draft open keeps the draft and its focus", async ({ page }) => {
  const kept = doc([
    section("s1", "下書き", [{ id: "note", type: "callout", props: { body: "元の本文" } }]),
  ]);
  await open(page, kept, { editable: "1" });
  await control.select(page).selectOption("Apple");
  await writeDraft(page);
  await page.getByRole("button", { name: CLEAR_ALL }).click();
  const field = stage(page).locator("form textarea");
  await expect(field).toBeFocused();
  await expect(control.select(page)).toHaveValue("Apple");
  expect(await reported(page)).toEqual([{ product: "Apple" }]);
});

test("a change the host makes through `state` is not stopped by a draft", async ({ page }) => {
  await open(page, DRAFT_DOC, { editable: "1", state: "held" });
  await writeDraft(page);
  await page.evaluate(() => window.__gaps.setFilters({ q: "Apple" }));
  await expect(stage(page).locator("form textarea")).toHaveCount(0);
  await expect(control.search(page)).toHaveValue("Apple");
});

// The key press that hands the focus to the draft is still down: its repeats do not type there.
const HELD_KEYS: { what: string; key: string; ready: (page: Page) => Promise<void> }[] = [
  {
    what: "Enter on a typed search",
    key: "Enter",
    ready: (page) => control.search(page).fill("App"),
  },
  {
    what: "Enter on a typed date",
    key: "Enter",
    ready: (page) => control.from(page).fill("2025-01-01"),
  },
  ...["Enter", " "].map((key) => ({
    what: `${key === " " ? "Space" : key} on a chart mark`,
    key,
    ready: (page: Page) => stage(page).locator('[data-distill-mark][data-row="0"]').focus(),
  })),
  {
    what: "Enter on the present button",
    key: "Enter",
    ready: (page) => page.getByRole("button", { name: "発表", exact: true }).focus(),
  },
];

/** Holds `key` down over two repeats, then presses it anew. */
async function holdKey(page: Page, key: string) {
  const field = stage(page).locator("form textarea");
  await page.keyboard.down(key);
  await expect(field).toBeFocused();
  await page.keyboard.down(key);
  await page.keyboard.down(key);
  await page.keyboard.up(key);
  await expect(field).toHaveValue("書きかけ");
  await page.keyboard.press(key);
  await expect(field).toHaveValue(`書きかけ${key === "Enter" ? "\n" : key}`);
}

for (const { what, key, ready } of HELD_KEYS)
  test(`${what}, held: the repeats do not type into the draft`, async ({ page }) => {
    await open(page, DRAFT_DOC, { editable: "1" });
    await writeDraft(page);
    await ready(page);
    await holdKey(page, key);
  });

test("Enter on clear all, held: the repeats do not type into the draft", async ({ page }) => {
  const kept = doc([
    section("s1", "下書き", [{ id: "note", type: "callout", props: { body: "元の本文" } }]),
  ]);
  await open(page, kept, { editable: "1" });
  await control.select(page).selectOption("Apple");
  await writeDraft(page);
  await page.getByRole("button", { name: CLEAR_ALL }).focus();
  await holdKey(page, "Enter");
});

// Where typing on a closed select changes it at once (Chrome on Windows and Linux), the refusal must
// not take the rest of the typing into the draft. The events are dispatched: macOS does not fire them.
const SWITCH_DOC = doc([
  section("s1", "切替", [
    {
      id: "sw",
      type: "switch",
      title: "候補",
      props: { control: "select" },
      children: [markdown("a", "甲", { title: "a" }), markdown("b", "乙", { title: "b" })],
    },
    { id: "note", type: "callout", props: { body: "元の本文" } },
  ]),
]);

const SELECTS = [
  {
    what: "filter select",
    document: DRAFT_DOC,
    select: (page: Page) => control.select(page),
    pick: "Apple",
    applied: "",
  },
  {
    what: "switch select",
    document: SWITCH_DOC,
    select: (page: Page) => page.getByRole("combobox", { name: "候補" }),
    pick: "b",
    applied: "a",
  },
];

for (const { what, document: body, select, pick, applied } of SELECTS) {
  for (const key of ["b", "ArrowDown"])
    test(`a ${what} changed by ${key} with a draft open is refused and keeps the focus`, async ({
      page,
    }) => {
      await open(page, body, { editable: "1" });
      await writeDraft(page);
      await select(page).focus();
      await select(page).dispatchEvent("keydown", { key });
      await select(page).selectOption(pick);
      await expect(select(page)).toHaveValue(applied);
      await expect(select(page)).toBeFocused();
      await untouched(page);
    });

  test(`a ${what} changed with the pointer after a key still gives the draft the focus`, async ({
    page,
  }) => {
    await open(page, body, { editable: "1" });
    await writeDraft(page);
    await select(page).focus();
    await select(page).dispatchEvent("keydown", { key: "Escape" });
    await select(page).dispatchEvent("pointerdown");
    await select(page).selectOption(pick);
    await held(page);
    await expect(select(page)).toHaveValue(applied);
  });
}

// ---- the height of a `blockHeader` slot ---------------------------------------------------------

const count = async (page: Page) =>
  Number(await page.locator(DECK).getAttribute("data-distill-slides"));

/** Where each item of each slide is drawn, in slide pixels, read by walking through the deck. */
async function layout(page: Page) {
  const slides: { top: number; bottom: number; left: number; right: number }[][] = [];
  const total = await count(page);
  await stage(page).focus();
  await page.keyboard.press("Home");
  for (let index = 0; index < total; index++) {
    await expect(stage(page).locator(`[data-distill-slide="${index}"]`)).toBeAttached();
    slides.push(
      await stage(page)
        .locator(`[data-distill-slide="${index}"]`)
        .evaluate((slide) => {
          const box = slide.getBoundingClientRect();
          const scale = box.width / 1280;
          return [...slide.querySelectorAll("[data-distill-slide-item]")].map((item) => {
            const r = item.getBoundingClientRect();
            return {
              top: Math.round((r.top - box.top) / scale),
              bottom: Math.round((r.bottom - box.top) / scale),
              left: Math.round((r.left - box.left) / scale),
              right: Math.round((r.right - box.left) / scale),
            };
          });
        }),
    );
    await page.keyboard.press("ArrowRight");
  }
  return slides;
}

/** Items that run into each other or into the band under the content area (720 - 40). */
function collisions(slides: Awaited<ReturnType<typeof layout>>) {
  return slides.flatMap((items, slide) =>
    items.flatMap((a, i) => [
      ...(a.bottom > 680 ? [{ slide, item: i, bottom: a.bottom }] : []),
      ...items
        .slice(i + 1)
        .filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
        .map(() => ({ slide, item: i, overlaps: true })),
    ]),
  );
}

const TABLES = doc([section("s1", "表", [table("t1"), table("t2"), table("long", "many")])]);

test("a tall blockHeader slot does not make tables run over", async ({ page }) => {
  await open(page, TABLES, { header: "tall" });
  expect(collisions(await layout(page))).toEqual([]);
});

test("a blockHeader slot that draws the default header changes no plan", async ({ page }) => {
  const mixed = doc([
    section("s1", "表とグラフ", [table("t1"), chart("c1"), table("long", "many")]),
  ]);
  await open(page, mixed);
  const without = await layout(page);
  await open(page, mixed, { header: "short" });
  expect(await layout(page)).toEqual(without);
});

// A chart alone on its slide is stretched to the bottom: there the header takes from the plot by design.
const CHART_CASES = [
  [
    "a chart in a column",
    doc([
      section("s1", "グラフ", [chart("c1"), markdown("m", "本文")], {
        layout: { slides: { template: "two-column" } },
      }),
    ]),
  ],
  [
    "a chart beside a text in a stack",
    doc([section("s1", "グラフ", [row("g", [chart("c1"), markdown("m", "本文")])])]),
  ],
] as const;

for (const [what, charts] of CHART_CASES)
  test(`a tall blockHeader slot does not squeeze the plot of ${what}`, async ({ page }) => {
    const plot = () =>
      stage(page)
        .locator("[data-distill-chart-plot]")
        .evaluate((el) => (el as HTMLElement).offsetHeight);
    await open(page, charts, { header: "short" });
    const before = await plot();
    await open(page, charts, { header: "tall" });
    await expect.poll(plot).toBe(before);
    expect(collisions(await layout(page))).toEqual([]);
  });

// A block that shows a fallback draws no header, so the slot takes no room on its slide.
// (A chart takes no `ref` dataset, and a data error makes the block invalid before it is planned.)
const columns = dataset(0).columns;
const remote = { type: "url", url: "https://data.example.test/x.json", columns };
const BARE_CASES = [
  ["a table with no resolver", table, { type: "ref", sourceKey: "nobody", columns }],
  ["a table with no urlHandler", table, remote],
  ["a chart with no urlHandler", chart, remote],
] as const;

for (const [what, block, entry] of BARE_CASES)
  test(`a blockHeader slot adds nothing to ${what}`, async ({ page }) => {
    const body = doc([
      section("s1", "代替表示", [{ ...block("b"), dataset: "bare" }, markdown("m", "本文")]),
    ]);
    Object.assign(body.datasets, { bare: entry });
    await open(page, body);
    const without = await layout(page);
    await open(page, body, { header: "tall" });
    expect(await layout(page)).toEqual(without);
  });

test("a blockHeader slot counts for a table whose load failed", async ({ page }) => {
  const body = doc([
    section("s1", "失敗", [{ ...table("t"), dataset: "bare" }, markdown("m", "本文")]),
  ]);
  Object.assign(body.datasets, { bare: { type: "ref", sourceKey: "late", columns } });
  await open(page, body, { resolver: "late" });
  const without = await layout(page);
  await open(page, body, { resolver: "late", header: "tall" });
  expect(await layout(page)).not.toEqual(without);
});

// ---- a change of the slots ----------------------------------------------------------------------

/** Measured blocks, whose titles go through the slot. */
const TEXTS = doc([
  section(
    "s1",
    "文章",
    ["a", "b", "c", "d"].map((id) => markdown(id, "本文", { title: `見出し ${id}` })),
  ),
]);

test("another blockHeader component makes the plan anew", async ({ page }) => {
  await open(page, TEXTS, { header: "tall" });
  const tall = await count(page);
  await open(page, TEXTS, { header: "short" });
  expect(await count(page)).toBeLessThan(tall);
  await page.evaluate(() => window.__gaps.setHeader("tall"));
  await expect.poll(() => count(page)).toBe(tall);
  expect(collisions(await layout(page))).toEqual([]);
});

test("an inline slots object of the same components makes no new plan", async ({ page }) => {
  await open(page, TEXTS, { header: "tall" });
  await expect(page.locator("[data-distill-slide-stage]")).toHaveCount(0);
  const stages = await page.evaluate(async () => {
    let added = 0;
    const observer = new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof Element && node.querySelector("[data-distill-slide-stage]")) added++;
          else if (node instanceof Element && node.matches("[data-distill-slide-stage]")) added++;
    });
    observer.observe(document.body, { childList: true, subtree: true });
    for (let i = 0; i < 3; i++) {
      window.__gaps.rerender();
      await new Promise((done) => setTimeout(done, 200));
    }
    observer.disconnect();
    return added;
  });
  expect(stages).toBe(0);
});

// ---- the live region ----------------------------------------------------------------------------

const PAGES = doc([
  section("s1", "一", [markdown("m1", "一")]),
  section("s2", "二", [markdown("m2", "二")], { when: [{ filter: "q", op: "unset" }] }),
  section("s3", "三", [markdown("m3", "三")]),
  section("s4", "四", [markdown("m4", "四")], { when: [{ filter: "product", op: "unset" }] }),
]);

async function goTo(page: Page, index: number) {
  await stage(page).focus();
  for (let i = 0; i < index; i++) await page.keyboard.press("ArrowRight");
  await expect(stage(page).locator(`[data-distill-slide="${index}"]`)).toBeAttached();
}

/** Every text the live region gets from now on; an empty one is not an announcement. */
const listen = (page: Page) =>
  page.locator(LIVE).evaluate((region) => {
    const said: string[] = [];
    Object.assign(window, { __said: said });
    new MutationObserver(() => {
      if (region.textContent) said.push(region.textContent);
    }).observe(region, { childList: true, characterData: true, subtree: true });
  });
const said = (page: Page) =>
  page.evaluate(() => (window as unknown as { __said: string[] }).__said);

test("the live region drops a section that a filter hid", async ({ page }) => {
  await open(page, PAGES);
  await goTo(page, 1);
  await expect(page.locator(LIVE)).toContainText("二");
  await control.search(page).fill("App");
  await expect(stage(page)).not.toContainText("二");
  await expect(page.locator(LIVE)).not.toContainText("二");
});

test("a filter that leaves the current slide as it was announces nothing", async ({ page }) => {
  await open(page, PAGES);
  await goTo(page, 2);
  await expect(page.locator(LIVE)).toContainText("三");
  await listen(page);
  // a later section goes, then an earlier one: the slide on show stays
  await control.select(page).selectOption("Apple");
  await expect.poll(() => count(page)).toBe(3);
  await control.search(page).fill("App");
  await expect.poll(() => count(page)).toBe(2);
  await expect(stage(page)).toContainText("三");
  expect(await said(page)).toEqual([]);
});

test("a filter that hides an earlier section announces nothing, and the next move is said", async ({
  page,
}) => {
  await open(page, PAGES);
  await goTo(page, 2);
  await expect(page.locator(LIVE)).toContainText("三");
  await listen(page);
  await control.search(page).fill("App");
  await expect.poll(() => count(page)).toBe(3);
  await expect(stage(page).locator('[data-distill-slide="1"]')).toContainText("三");
  await page.waitForTimeout(300);
  expect(await said(page)).toEqual([]);
  await stage(page).focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => said(page)).toEqual([expect.stringContaining("四")]);
});

// ---- the focus across a re-plan for new table rows ---------------------------------------------

/** A table whose first load fails, with a link after it on the same slide. */
const LATE = {
  ...doc([
    section("s1", "遅い表", [table("t", "late"), markdown("m", "[参考](https://example.com/)")]),
  ]),
  datasets: {
    few: dataset(4),
    late: { type: "ref", sourceKey: "late", columns: dataset(0).columns },
  },
};

for (const where of ["on the slide", "outside the deck"]) {
  test(`rows that arrive and re-plan the slide keep a focus that was ${where}`, async ({
    page,
  }) => {
    await open(page, LATE, { resolver: "late" });
    expect(await count(page)).toBe(1);
    const retry = stage(page).getByRole("button", { name: "再試行" });
    await expect(retry).toBeVisible();
    await page.evaluate(() => window.__gaps.heal());
    await retry.click();
    const focused =
      where === "on the slide"
        ? stage(page).getByRole("link", { name: "参考" })
        : control.select(page);
    await focused.focus();
    await page.evaluate(() => window.__gaps.release(100));
    await expect.poll(() => count(page)).toBeGreaterThan(1);
    await expect(stage(page).getByRole("link", { name: "参考" })).toHaveCount(0);
    // the element left with its slide: the slide box takes the focus; other focus is not taken
    await expect(where === "on the slide" ? stage(page) : control.select(page)).toBeFocused();
  });
}

// ---- content that `when` moves under another path ----------------------------------------------

const lines = (name: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${name} の ${i + 1} 行目`).join("\n\n");
/** Beside `n`, the stack `c` fits and is one block; alone on its row it is divided at the page break. */
const MOVES = {
  ...doc([]),
  root: {
    id: "root",
    type: "grid",
    children: [
      markdown("a", lines("a", 12)),
      {
        id: "c",
        type: "stack",
        props: { direction: "vertical" },
        layout: { colSpan: 6 },
        children: [
          markdown("c1", lines("c1", 5)),
          { id: "p", type: "page_break" },
          markdown("c2", lines("c2", 5)),
        ],
      },
      markdown("n", "隣", { layout: { colSpan: 6 }, when: [{ filter: "q", op: "set" }] }),
      markdown("z", lines("z", 12)),
    ],
  },
};

test("hiding and showing a neighbour keeps the reader on the same content", async ({ page }) => {
  await open(page, MOVES, { state: "held" });
  const setQ = (q: string) =>
    page.evaluate((value) => window.__gaps.setFilters(value ? { q: value } : {}), q);
  const has = (text: string) => expect(stage(page).getByText(text, { exact: true })).toBeVisible();

  await setQ("x");
  await stage(page).focus();
  await page.keyboard.press("ArrowRight");
  await has("隣");
  await has("c1 の 1 行目");

  await setQ("");
  // The old plan (c1 and c2 on one slide) stays until the new one is measured: a key pressed before that moves on it.
  await expect(stage(page).getByText("c2 の 1 行目")).toHaveCount(0);
  await has("c1 の 1 行目");
  await expect(stage(page).getByText("z の 1 行目")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await has("c2 の 1 行目");

  await setQ("x");
  await has("c2 の 1 行目");
  await has("隣");
});
