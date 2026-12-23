// `when` on the page (m5.md 3.2): changing only a filter adds and removes blocks, section numbers, TOC
// entries, page breaks, slides and resolver queries, and the three print paths follow the same state.
//  - The document is the filters sample with its own blocks, served with page.route.
//  - `target="print"`, Ctrl+P, report, preview and slides run on e2e.html; button print on e2e-print.html,
//    whose built-in document is swapped at the network level.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";
import { SAMPLES_DIR } from "../fixtures/samples.ts";

const DOC_URL = "/__e2e__/when.json";
const ROOT = "[data-distill-root]";
const READY = `${ROOT}[data-distill-ready="true"]`;
const COPY = "[data-distill-print-copy]";
const PDF_OPTIONS = { format: "A4", preferCSSPageSize: true, printBackground: true } as const;

test.use({ viewport: { width: 1280, height: 900 }, locale: "en-US" });

interface E2eWindow {
  __distill: { resolverQueries: unknown[] };
  __distillParent: { setState(state: unknown): void };
  __printCalls: number;
}

const WHEN = [{ filter: "q", op: "set" }];
const md = (id: string, content: string, extra: object = {}) => ({
  id,
  type: "markdown",
  props: { content },
  ...extra,
});
const section = (id: string, title: string, children: object[], extra: object = {}) => ({
  id,
  type: "section",
  title,
  children,
  ...extra,
});

function document() {
  const sample = JSON.parse(
    readFileSync(join(SAMPLES_DIR, "clean/filters-dashboard.json"), "utf8"),
  );
  const orders = sample.root.children.find((b: { id: string }) => b.id === "orders-table");
  return {
    ...sample,
    report: { toc: true },
    root: {
      id: "root",
      type: "grid",
      children: [
        section("gated", "Gated", [md("alpha", "Alphatext"), orders], { when: WHEN }),
        section("kept", "Kept", [
          md("bravo", "Bravotext"),
          { id: "br", type: "page_break", when: WHEN },
          { id: "charlie", type: "insight", props: { summary: "Charlietext" } },
        ]),
        section("emptied", "Emptied", [
          { id: "g", type: "grid", children: [md("delta", "Deltatext", { when: WHEN })] },
        ]),
      ],
    },
  };
}

const serve = (page: Page) =>
  page.route(`**${DOC_URL}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(document()) }),
  );

async function open(page: Page, params: Record<string, string> = {}): Promise<void> {
  await serve(page);
  const search = new URLSearchParams({
    scenario: "controlled",
    docUrl: DOC_URL,
    width: "1280",
    ...params,
  });
  await page.goto(`/e2e.html?${search}`);
  await expect(page.locator(READY)).toBeVisible();
}

const search = (page: Page, q: string) =>
  page.evaluate((text) => {
    (window as unknown as E2eWindow).__distillParent.setState({
      switch: {},
      sort: {},
      filters: text ? { q: text } : {},
    });
  }, q);

const headings = (page: Page, scope = ROOT) =>
  page
    .locator(`${scope} h2`)
    .allTextContents()
    .then((all) => all.map((text) => text.replace(/\s+/g, "")));
const tocEntries = (page: Page) =>
  page
    .locator("[data-distill-toc] li")
    .allTextContents()
    .then((all) => all.map((text) => text.replace(/\s+/g, "")));
const queries = (page: Page) =>
  page.evaluate(() => (window as unknown as E2eWindow).__distill.resolverQueries.length);
const pdfPages = async (page: Page) =>
  parsePdf(await page.pdf(PDF_OPTIONS)).map((p) => p.text.replace(/\s+/g, ""));

const HIDDEN = ["Gated", "Alphatext", "Emptied", "Deltatext"];
/** Unset: one page without the hidden blocks. Set: the page break is back and so is everything else. */
function expectUnsetPdf(pages: string[]): void {
  const all = pages.join("");
  expect(all).toContain("Bravotext");
  expect(all).toContain("Charlietext");
  for (const text of HIDDEN) expect(all).not.toContain(text);
  expect(pages.find((p) => p.includes("Bravotext"))).toContain("Charlietext");
}
function expectSetPdf(pages: string[]): void {
  const all = pages.join("");
  for (const text of HIDDEN) expect(all).toContain(text);
  expect(pages.find((p) => p.includes("Bravotext"))).not.toContain("Charlietext");
}

test("report: a filter change alone updates blocks, numbers, TOC and requests", async ({
  page,
}) => {
  await open(page, { mode: "report" });
  await expect.poll(() => headings(page)).toEqual(["1Kept"]);
  await expect.poll(() => tocEntries(page)).toEqual(["1Kept"]);
  await expect(page.locator(ROOT)).not.toContainText("Alphatext", { timeout: 60_000 });
  expect(await queries(page)).toBe(0);

  await search(page, "a");
  await expect.poll(() => headings(page)).toEqual(["1Gated", "2Kept", "3Emptied"]);
  await expect.poll(() => tocEntries(page)).toEqual(["1Gated", "2Kept", "3Emptied"]);
  await expect(page.locator(ROOT)).toContainText("Deltatext");
  await expect.poll(() => queries(page)).toBeGreaterThan(0);

  await search(page, "");
  await expect.poll(() => headings(page)).toEqual(["1Kept"]);
  await expect(page.locator(ROOT)).not.toContainText("Alphatext", { timeout: 60_000 });
  await expect(page.locator(READY)).toBeVisible();
});

test("dashboard, uncontrolled: the search box shows and hides the blocks", async ({ page }) => {
  await serve(page);
  await page.goto(`/e2e.html?${new URLSearchParams({ docUrl: DOC_URL, width: "1280" })}`);
  await expect(page.locator(READY)).toBeVisible();
  await expect(page.locator(ROOT)).toContainText("Bravotext");
  await expect(page.locator(ROOT)).not.toContainText("Alphatext", { timeout: 60_000 });

  const box = page.getByRole("searchbox", { name: "Search" });
  await box.fill("a");
  await expect(page.locator(ROOT)).toContainText("Alphatext", { timeout: 60_000 });
  await box.fill("");
  await expect(page.locator(ROOT)).not.toContainText("Alphatext", { timeout: 60_000 });
});

test("slides: hidden blocks have no slide and are not fetched", async ({ page }) => {
  await open(page, { mode: "slides" });
  const deck = page.locator("[data-distill-slides]");
  const count = async () => Number(await deck.getAttribute("data-distill-slides"));
  await expect.poll(count).toBeGreaterThan(0);
  const unset = await count();
  expect(await queries(page)).toBe(0);

  await search(page, "a");
  await expect.poll(count).toBeGreaterThan(unset);
  await expect.poll(() => queries(page)).toBeGreaterThan(0);

  await search(page, "");
  await expect.poll(count).toBe(unset);
});

test("page preview: hidden blocks and breaks take no sheet", async ({ page }) => {
  await open(page, { mode: "report", pagePreview: "1" });
  const sheets = page.locator("[data-distill-preview-paper]");
  // The TOC has its own sheet, the body the other
  await expect(sheets).toHaveCount(2);
  await expect(page.locator(ROOT)).not.toContainText("Alphatext", { timeout: 60_000 });

  await search(page, "a");
  await expect.poll(() => sheets.count()).toBeGreaterThan(2);

  await search(page, "");
  await expect(sheets).toHaveCount(2);
});

for (const [name, q, check] of [
  ["unset", "", expectUnsetPdf],
  ["set", "a", expectSetPdf],
] as const) {
  test(`target="print", filter ${name}`, async ({ page }) => {
    await open(page, { target: "print" });
    await search(page, q);
    await expect.poll(() => headings(page)).toContain(q ? "1Gated" : "1Kept");
    await expect(page.locator(READY)).toBeVisible();
    check(await pdfPages(page));
  });

  test(`Ctrl+P, filter ${name}`, async ({ page }) => {
    await open(page);
    await search(page, q);
    await expect.poll(() => headings(page)).toContain(q ? "1Gated" : "1Kept");
    await expect(page.locator(READY)).toBeVisible();
    check(await pdfPages(page));
  });

  test(`print button, filter ${name}`, async ({ page }) => {
    const doc = document();
    // The fixture page has one resolver, named "remote".
    doc.datasets.orders.sourceKey = "remote";
    await page.route(/\/e2e-print\/button-print\.json/, (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: `export default ${JSON.stringify(doc)};`,
      }),
    );
    await page.addInitScript(() => {
      const w = window as unknown as E2eWindow;
      w.__printCalls = 0;
      window.print = () => {
        w.__printCalls++;
      };
    });
    await page.goto("/e2e-print.html?fixture=button-print");
    await expect(page.locator(READY)).toBeVisible();
    if (q) await page.getByRole("searchbox", { name: "Search" }).fill(q);
    await expect.poll(() => headings(page)).toContain(q ? "1Gated" : "1Kept");

    await page.locator("#print-button").click();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as E2eWindow).__printCalls))
      .toBe(1);
    const copy = page.locator(COPY);
    await expect(copy).toContainText("Bravotext");
    if (q) await expect(copy).toContainText("Alphatext", { timeout: 60_000 });
    else await expect(copy).not.toContainText("Alphatext", { timeout: 60_000 });
    check(await pdfPages(page));
  });
}

for (const mode of ["dashboard", "report"]) {
  test(`${mode}: a ref to a hidden block is plain text until the filter shows it`, async ({
    page,
  }) => {
    const insight = {
      id: "note",
      type: "insight",
      props: { summary: "Summary", refs: [{ blockId: "target", label: "the-target" }] },
    };
    const children = [md("target", "Targettext", { when: WHEN }), insight];
    const body = JSON.stringify({ ...document(), root: { id: "root", type: "grid", children } });
    await page.route(`**${DOC_URL}`, (route) =>
      route.fulfill({ contentType: "application/json", body }),
    );
    const params = new URLSearchParams({ scenario: "controlled", docUrl: DOC_URL, mode });
    await page.goto(`/e2e.html?${params}`);
    await expect(page.locator(READY)).toBeVisible();
    // A dashboard insight shows its refs only when expanded
    if (mode === "dashboard") await page.getByRole("button", { name: /Summary/ }).click();

    const refs = page.locator("[data-distill-insight-refs]");
    const button = refs.getByRole("button", { name: "the-target" });
    await expect(refs).toContainText("the-target");
    await expect(button).toHaveCount(0);
    await search(page, "x");
    await expect(button).toBeVisible();
    await search(page, "");
    await expect(button).toHaveCount(0);
    await expect(refs).toContainText("the-target");
  });
}

const DECK = "[data-distill-slides]";

/** Opens `doc` in slides mode. */
async function openDoc(page: Page, doc: object, params: Record<string, string> = {}) {
  await page.route(`**${DOC_URL}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(doc) }),
  );
  const query = new URLSearchParams({
    scenario: "controlled",
    docUrl: DOC_URL,
    width: "1280",
    mode: "slides",
    ...params,
  });
  await page.goto(`/e2e.html?${query}`);
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true", {
    timeout: 90_000,
  });
}

const setState = (page: Page, filters: Record<string, string>, slide = 0) =>
  page.evaluate(
    ([f, n]) => {
      (window as unknown as E2eWindow).__distillParent.setState({
        switch: {},
        sort: {},
        filters: f,
        slide: n,
      });
    },
    [filters, slide] as const,
  );

/** The orders table of the sample. */
const ordersTable = () =>
  JSON.parse(
    readFileSync(join(SAMPLES_DIR, "clean/filters-dashboard.json"), "utf8"),
  ).root.children.find((b: { id: string }) => b.id === "orders-table") as object;

for (const target of ["screen", "print"]) {
  test(`slides, target=${target}: a hidden root draws and requests nothing`, async ({ page }) => {
    const root = {
      id: "root",
      type: "grid",
      when: WHEN,
      children: [md("alpha", "Alphatext"), ordersTable()],
    };
    await openDoc(page, { ...document(), root }, { target });
    await expect(page.locator(DECK)).toHaveAttribute("data-distill-slides", "0");
    await expect(page.locator(DECK)).not.toHaveAttribute("aria-busy", "true");
    await expect(page.locator(ROOT)).not.toContainText("Alphatext", { timeout: 60_000 });
    expect(await queries(page)).toBe(0);
    expect((await pdfPages(page)).join("")).not.toContain("Alphatext");
  });
}

test("slides: the edit preview names a hidden ref target by its title", async ({ page }) => {
  const insight = {
    id: "note",
    type: "insight",
    props: { summary: "Summary", refs: [{ blockId: "hidden-target" }] },
  };
  const target = md("hidden-target", "Targettext", { title: "Targettitle", when: WHEN });
  const root = { id: "root", type: "grid", children: [target, insight] };
  await openDoc(page, { ...document(), root }, { editable: "1" });
  // Neither the slide nor the notes draw refs; the preview of the edit form does.
  await page.locator(`${DECK} [data-distill-edit-button]`).click();
  const refs = page.locator("[data-distill-insight-refs]").first();
  await expect(refs).toContainText("Targettitle");
  for (const line of await page.locator("[data-distill-insight-refs]").all())
    await expect(line).not.toContainText("hidden-target");
});

const GATE = [{ filter: "gate", op: "set" }];
/** `gate` hides blocks and binds nothing; `q` makes the orders table fetch again. */
function gated() {
  const doc = document();
  return {
    ...doc,
    filters: [...doc.filters, { id: "gate", type: "search", label: "Gate", bindings: [] }],
    root: {
      id: "root",
      type: "grid",
      children: [
        section("gated", "Gated", [md("alpha", "Alphatext")], { when: GATE }),
        section("kept", "Kept", [
          { id: "g", type: "grid", when: GATE, children: [md("bravo", "Bravotext")] },
          { id: "charlie", type: "insight", props: { summary: "Charlietext" } },
          ordersTable(),
        ]),
      ],
    },
  };
}

test.describe("slides, while the next plan waits for its rows", () => {
  // Every resolver call takes the delay
  test.describe.configure({ timeout: 180_000 });

  /** Opens with the gate set, so that the plan on screen holds the gated blocks. */
  async function openGated(page: Page, params: Record<string, string> = {}) {
    await openDoc(page, gated(), { delay: "20000", readyTimeout: "120000", ...params });
    await setState(page, { gate: "x" });
    // On screen the reader stays on "Kept" as "Gated" appears in front of it: go to the latter.
    if (params["target"] !== "print") {
      await expect(page.locator(`${DECK} [data-distill-slide-box]`)).toContainText("Bravotext", {
        timeout: 60_000,
      });
      await setState(page, { gate: "x" }, 0);
    }
    await expect(page.locator(ROOT)).toContainText("Alphatext", { timeout: 60_000 });
    await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true", {
      timeout: 90_000,
    });
  }
  const stillWaiting = async (page: Page) =>
    expect(await page.locator(ROOT).getAttribute("data-distill-ready")).not.toBe("true");

  test("a section hidden on screen leaves at once, title included", async ({ page }) => {
    await openGated(page);
    await setState(page, { q: "a" });
    await expect(page.locator(ROOT)).not.toContainText("Alphatext", { timeout: 8000 });
    const box = page.locator(`${DECK} [data-distill-slide-box]`);
    await expect(box).not.toContainText("Gated", { timeout: 1000 });
    await stillWaiting(page);
  });

  test("a hidden grid leaves; the rest of the slide and its open form stay", async ({ page }) => {
    await openGated(page, { editable: "1" });
    await setState(page, { gate: "x" }, 1);
    const slide = page.locator(`${DECK} [data-distill-slide="1"]`);
    await expect(slide).toContainText("Bravotext");
    await slide.locator("[data-distill-edit-button]").click();
    const field = slide.locator("[data-distill-edit-form] textarea").first();
    await field.fill("Draft text");

    await setState(page, { q: "a" }, 1);
    await expect(slide).not.toContainText("Bravotext", { timeout: 8000 });
    await expect(slide).toContainText("Kept");
    await expect(field).toHaveValue("Draft text");
    await stillWaiting(page);
  });

  test("print never shows the hidden content", async ({ page }) => {
    await openGated(page, { target: "print" });
    await setState(page, { q: "a" });
    for (const text of ["Gated", "Alphatext", "Bravotext"])
      await expect(page.locator(ROOT)).not.toContainText(text, { timeout: 8000 });
    await stillWaiting(page);
    const printed = (await pdfPages(page)).join("");
    for (const text of ["Gated", "Alphatext", "Bravotext"]) expect(printed).not.toContain(text);
  });
});

/** One titled slide per name; those in `gatedNames` show only while the gate is set. */
function titled(names: string[], gatedNames: string[]) {
  return {
    ...gated(),
    root: {
      id: "root",
      type: "grid",
      children: names.map((name) =>
        section(
          name.toLowerCase(),
          name,
          [md(`${name.toLowerCase()}-text`, `${name}text`)],
          gatedNames.includes(name) ? { when: GATE } : {},
        ),
      ),
    },
  };
}
const slideBox = (page: Page) => page.locator(`${DECK} [data-distill-slide-box]`);
const expectSlide = (page: Page, title: string) =>
  expect(slideBox(page).locator("[data-distill-slide]")).toHaveAttribute(
    "data-distill-slide-title",
    new RegExp(`${title}$`),
  );
const planned = (page: Page, count: number) =>
  expect(page.locator(DECK)).toHaveAttribute("data-distill-slides", String(count));

test.describe("slides, the reader's place when `when` moves the slides", () => {
  const doc = titled(["Xray", "Yankee", "Bravo", "Charlie"], ["Xray", "Yankee"]);
  async function openAt(page: Page, gate: string, slide: number) {
    await openDoc(page, doc);
    await setState(page, { gate });
    await planned(page, gate ? 4 : 2);
    await setState(page, { gate }, slide);
  }

  test("stays on its content when blocks before it are hidden", async ({ page }) => {
    await openAt(page, "x", 2);
    await expectSlide(page, "Bravo");
    await setState(page, {}, 2);
    await planned(page, 2);
    await expectSlide(page, "Bravo");
  });

  test("stays on its content when blocks before it are shown", async ({ page }) => {
    await openAt(page, "", 1);
    await expectSlide(page, "Charlie");
    await setState(page, { gate: "x" }, 1);
    await planned(page, 4);
    await expectSlide(page, "Charlie");
  });

  test("goes to the next block when its own is hidden", async ({ page }) => {
    await openAt(page, "x", 1);
    await expectSlide(page, "Yankee");
    await setState(page, {}, 1);
    await planned(page, 2);
    await expectSlide(page, "Bravo");
  });

  test("takes the slide the host set in the same update", async ({ page }) => {
    await openAt(page, "x", 3);
    await expectSlide(page, "Charlie");
    await setState(page, {}, 0);
    await planned(page, 2);
    await expectSlide(page, "Bravo");
  });
});

/** Rows that take long to fetch, so that a re-plan waits. */
const SLOW = { delay: "20000", readyTimeout: "120000" };
const notReady = async (page: Page) =>
  expect(await page.locator(ROOT).getAttribute("data-distill-ready")).not.toBe("true");

/**
 * A switch candidate (placed as one item) that gains `Delta` when the gate is set, beside an insight.
 * Outside any section, where the notes are looked up from the root.
 */
function revealing() {
  return {
    ...gated(),
    root: {
      id: "root",
      type: "grid",
      children: [
        {
          id: "choice",
          type: "switch",
          props: {},
          children: [
            {
              id: "box",
              type: "stack",
              children: [
                {
                  id: "charlie",
                  type: "insight",
                  props: { summary: "S", highlights: [{ text: "Highlight" }], reviewStatus: "ai" },
                },
                md("delta", "Deltatext", { when: GATE }),
              ],
            },
            md("other", "Othertext"),
          ],
        },
        ordersTable(),
      ],
    },
  };
}

test.describe("slides, a reveal while the next plan waits for its rows", () => {
  test.describe.configure({ timeout: 180_000 });

  test("keeps the insight in the notes", async ({ page }) => {
    await openDoc(page, revealing(), SLOW);
    await page.getByRole("button", { name: "Notes" }).click();
    const note = page.locator('[data-distill-notes-block="charlie"]');
    await expect(note).toContainText("Highlight");
    await setState(page, { gate: "x", q: "a" });
    // The reveal has rendered, and the plan that holds it has not.
    await expect(page.locator(ROOT)).not.toHaveAttribute("data-distill-ready", "true");
    await expect(note).toContainText("Highlight", { timeout: 1000 });
    await notReady(page);
  });

  test("print does not show the old plan", async ({ page }) => {
    await openDoc(page, revealing(), { ...SLOW, target: "print" });
    await expect(page.locator(DECK)).not.toHaveAttribute("data-distill-slides", "0");
    await setState(page, { gate: "x", q: "a" });
    await expect(page.locator(DECK)).toHaveAttribute("data-distill-slides", "0", { timeout: 8000 });
    await notReady(page);
  });
});

test.describe("slides, the focus on a block a filter hides", () => {
  test.describe.configure({ timeout: 180_000 });
  /** A link that the filter hides, and a table that makes the next plan fetch its rows. */
  const linked = () => ({
    ...gated(),
    root: {
      id: "root",
      type: "grid",
      children: [
        section("bravo", "Bravo", [
          md("keep", "Keptext"),
          md("link", "[Golink](https://example.com)", { when: GATE }),
        ]),
        section("charlie", "Charlie", [md("c", "Charlietext")]),
        section("orders", "Orders", [ordersTable()]),
      ],
    },
  });
  for (const [name, params] of [
    ["at once", {}],
    ["while the next plan waits", SLOW],
  ] as const) {
    test(`goes to the slide, and the keys keep working: ${name}`, async ({ page }) => {
      await openDoc(page, linked(), params);
      await setState(page, { gate: "x" });
      const link = page.getByRole("link", { name: "Golink" });
      await expect(link).toBeVisible({ timeout: 60_000 });
      await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true", {
        timeout: 90_000,
      });
      await link.focus();
      await setState(page, { q: "a" });
      await expect(link).toHaveCount(0);
      await expect(slideBox(page)).toBeFocused({ timeout: 8000 });
      await page.keyboard.press("ArrowRight");
      await expectSlide(page, "Charlie");
    });
  }
});
