// Tables on slides read their rows as a complete print (m4.md 3.1), but on screen they keep what a
// screen table has: the CSV export with every row (ADR 0002 D-6) and the grouping diagnostics. A
// Ctrl+P before the rows are in says they are not.
import { expect, test, type Page } from "@playwright/test";
import { download } from "../fixtures/download.ts";
import { e2eUrl } from "../fixtures/samples.ts";

const DOC_PATH = "/e2e-fixtures/slides-tables.json";

const table = (id: string, dataset: string, extra: object) => ({
  id,
  type: "table",
  title: id,
  dataset,
  print: { maxRows: 10 },
  ...extra,
});

const DOC = {
  version: "1",
  meta: { title: "tables on slides" },
  datasets: {
    d: {
      type: "inline",
      columns: [
        { key: "g", type: "string" },
        { key: "n", type: "number" },
      ],
      // "late" has rows only past the print limit
      rows: Array.from({ length: 30 }, (_, i) => ({ g: i < 25 ? "early" : "late", n: i })),
    },
    orders: {
      type: "ref",
      sourceKey: "orders",
      columns: [
        { key: "orderId", type: "string" },
        { key: "plan", type: "string" },
        { key: "amount", type: "number" },
      ],
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      table("inline", "d", {
        transform: { sort: [{ field: "n", dir: "desc" }] },
        props: {
          groupBy: {
            field: "g",
            subtotals: [
              { group: "late", values: { n: 1 } },
              { group: "none", values: { n: 2 } },
            ],
          },
        },
      }),
      table("ref", "orders", {
        props: { groupBy: { field: "plan" }, defaultSort: [{ field: "amount", dir: "desc" }] },
      }),
    ],
  },
};

async function open(page: Page, options: { target?: "screen" | "print" } = {}) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: DOC }));
  const url = e2eUrl("clean/ref-table", { mode: "slides", rows: 40, ...options });
  await page.goto(`${url}&csvExport=1&scenario=controlled&docUrl=${encodeURIComponent(DOC_PATH)}`);
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
}

/** The screen draws one slide at a time: walk on to the first one that holds the "ref" table. */
async function showRefSlide(page: Page) {
  const count = Number(
    await page.locator("[data-distill-slides]").getAttribute("data-distill-slides"),
  );
  const rows = page.locator('[data-distill-block="ref"] tbody tr');
  for (let next = 1; next < count && (await rows.count()) === 0; next++) {
    await page.evaluate(
      (slide) =>
        (
          window as never as { __distillParent: { setState(state: object): void } }
        ).__distillParent.setState({ switch: {}, sort: {}, slide }),
      next,
    );
  }
  await expect(rows.first()).toBeVisible();
}

const button = (page: Page, title: string) =>
  page.getByRole("button", { name: new RegExp(`CSV.*${title}|${title}.*CSV`) });

const lines = (bytes: Buffer) => bytes.toString("utf8").slice(1).split("\r\n").slice(0, -1);

test("the CSV button of a slide table exports every row in the order on screen", async ({
  page,
}) => {
  await open(page);
  const inline = await download(page, () => button(page, "inline").click());
  const inlineLines = lines(inline.bytes);
  expect(inlineLines).toHaveLength(31);
  // grouped by g, then the transform's sort
  expect(inlineLines.slice(1, 3)).toEqual(["early,24", "early,23"]);
  await showRefSlide(page);
  const ref = await download(page, () => button(page, "ref").click());
  const refLines = lines(ref.bytes);
  expect(refLines).toHaveLength(41);
  const shown = await page
    .locator('[data-distill-block="ref"] tbody tr')
    .first()
    .locator("td")
    .first()
    .innerText();
  expect(refLines[1]!.split(",")[0]).toBe(shown);
});

test("a slide table on screen reports its grouping problems", async ({ page }) => {
  await open(page);
  const reported = () =>
    page.evaluate(() =>
      JSON.stringify((window as never as { __distill: { events: unknown } }).__distill.events),
    );
  await expect.poll(reported).toContain("table_subtotal_unmatched");
  // a table reports when its slide is drawn
  await showRefSlide(page);
  await expect.poll(reported).toContain("table_group_ref_limited");
  // "late" is past the print limit but has rows; only "none" is unmatched
  const text = await reported();
  expect(text).toContain("none");
  expect(text).not.toContain('\\"late\\"');
});

test("a printed slide table has no button", async ({ page }) => {
  await open(page, { target: "print" });
  await expect(page.getByRole("button", { name: /CSV/ })).toHaveCount(0);
});

test("Ctrl+P before a slide table's rows arrive prints the not-loaded notice", async ({ page }) => {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: DOC }));
  const url = e2eUrl("clean/ref-table", { mode: "slides", rows: 40, delay: 60_000 });
  await page.goto(`${url}&docUrl=${encodeURIComponent(DOC_PATH)}`);
  // the deck is not planned until every table's rows are in
  await expect(page.locator('[data-distill-slides="0"]')).toBeVisible();
  const notice = page.getByText("The rows of this table were not loaded");
  await expect(notice).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(notice.first()).toBeAttached();
});
