// Group subtotals of a table shown as cards (m3.md decision 27): each group heading shows them, and keeps one
// height, so that the virtual list places the cards under it. The document is served through `docUrl` and
// `page.route`.
import { expect, type Locator, type Page, test } from "@playwright/test";

const DOC_PATH = "/__e2e__/card-subtotals.json";
const BLOCK = '[data-distill-block="orders"]';
const GROUPS = 20;
const PER_GROUP = 11;

const names = Array.from({ length: GROUPS }, (_, g) => `Region ${String(g + 1).padStart(2, "0")}`);
const document_ = {
  version: "1",
  meta: { title: "card subtotals" },
  datasets: {
    orders: {
      type: "inline",
      columns: [
        { key: "order", label: "Order", type: "string" },
        { key: "region", label: "Region", type: "string" },
        { key: "sales", label: "Sales", type: "number" },
      ],
      rows: names.flatMap((region) =>
        Array.from({ length: PER_GROUP }, (_, i) => ({
          order: `${region} / ${i + 1}`,
          region,
          sales: 100 + i,
        })),
      ),
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "orders",
        type: "table",
        dataset: "orders",
        props: {
          mobile: "cards",
          groupBy: {
            field: "region",
            subtotals: names.map((group) => ({ group, values: { sales: 1045 } })),
          },
        },
      },
    ],
  },
};

test.use({ viewport: { width: 390, height: 800 } });

async function open(page: Page): Promise<Locator> {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: document_ }));
  await page.goto(`/e2e.html?${new URLSearchParams({ docUrl: DOC_PATH })}`);
  const block = page.locator(BLOCK);
  await expect(block.locator("[data-distill-card]").first()).toBeVisible();
  return block;
}

/** The gaps between each list item drawn and the next, in pixels. */
const gaps = (block: Locator) =>
  block.locator("ul > li").evaluateAll((items) => {
    const boxes = items.map((item) => item.getBoundingClientRect());
    return boxes.slice(1).map((box, i) => Math.round(box.top - (boxes[i] as DOMRect).bottom));
  });

test("each group heading shows its subtotals, above the first card of the group", async ({
  page,
}) => {
  const block = await open(page);
  const heading = block.locator("[data-distill-group-heading]").first();
  await expect(heading).toContainText("Region 01");
  await expect(heading.locator("dt")).toHaveText(["Sales"]);
  await expect(heading.locator("dd")).toHaveText(["1,045"]);
  expect(new Set(await gaps(block))).toEqual(new Set([8]));
  await block.screenshot({ path: "../.devflow/evidence/card-subtotals.png" });
});

test("the virtual list keeps the headings and cards in place after a long scroll", async ({
  page,
}) => {
  const block = await open(page);
  // the list is virtual: only some of the cards are in the page
  expect(await block.locator("[data-distill-card]").count()).toBeLessThan(GROUPS * PER_GROUP);
  const scroller = block.locator(".ds\\:overflow-y-auto");
  await scroller.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(block.getByText("Region 20 / 11")).toBeVisible();
  await expect(block.locator("[data-distill-group-heading]").last()).toContainText("Region 20");
  expect(new Set(await gaps(block))).toEqual(new Set([8]));
});
