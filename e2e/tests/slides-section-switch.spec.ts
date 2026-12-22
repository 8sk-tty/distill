// A-9: a switch whose candidates are whole sections has its control above the section heading on the
// candidate's first slide, and choosing another candidate replans the deck under it.
import { expect, test, type Page } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const DOC_PATH = "/e2e-fixtures/slides-section-switch.json";
const SLIDE = "[data-distill-slide]";
const DECK = "[data-distill-slides]";

const markdown = (id: string, content: string, extra: object = {}) => ({
  id,
  type: "markdown",
  props: { content },
  ...extra,
});
const section = (id: string, title: string, children: object[]) => ({
  id,
  type: "section",
  title,
  children,
});
const doc = (...children: object[]) => ({
  version: "1",
  meta: { title: "Section switch", locale: "ja" },
  datasets: {},
  root: { id: "root", type: "grid", children },
});

// Full-width characters are 16px: fourteen such paragraphs need a second slide.
const LONG = Array.from({ length: 14 }, (_, i) => markdown(`p${i}`, "あ".repeat(72)));
const SECTIONS = doc({
  id: "sw",
  type: "switch",
  title: "期間",
  children: [
    section("long", "長い候補", LONG),
    section("short", "短い候補", [markdown("m", "短い本文")]),
  ],
});

async function open(page: Page, body: object) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: body }));
  await page.goto(
    e2eUrl("clean/pie-chart", { mode: "slides" }) +
      `&scenario=controlled&docUrl=${encodeURIComponent(DOC_PATH)}`,
  );
  await expect(page.locator("[data-distill-ready]").first()).toHaveAttribute(
    "data-distill-ready",
    "true",
  );
  await expect(page.locator(SLIDE).first()).toBeVisible();
}

test("the control is above the section heading", async ({ page }) => {
  await open(page, SECTIONS);
  const list = (await page.locator(`${SLIDE} [role=tablist]`).boundingBox())!;
  const heading = (await page.locator(`${SLIDE} h2`).boundingBox())!;
  expect(list.y + list.height).toBeLessThanOrEqual(heading.y);
});

test("choosing another candidate changes the slides and keeps focus on the tab", async ({
  page,
}) => {
  await open(page, SECTIONS);
  await expect(page.locator(DECK)).not.toHaveAttribute("data-distill-slides", "1");
  const tab = page.locator(SLIDE).getByRole("tab", { name: "短い候補" });
  await tab.focus();
  await tab.press("Enter");
  await expect(page.locator(DECK)).toHaveAttribute("data-distill-slides", "1");
  await expect(tab).toBeFocused();
  await expect(page.locator("[data-distill-slide-overflow]")).toHaveCount(0);
});

test("a switch of a section and a block keeps focus when its control moves", async ({ page }) => {
  await open(
    page,
    doc({
      id: "sw",
      type: "switch",
      title: "表示",
      children: [
        section("s", "章の候補", [markdown("a", "章の本文")]),
        markdown("b", "ブロックの本文", { title: "ブロックの候補" }),
      ],
    }),
  );
  const slide = page.locator(SLIDE);
  const tab = slide.getByRole("tab", { name: "ブロックの候補" });
  await tab.focus();
  await tab.press("Enter");
  await expect(slide).toContainText("ブロックの本文");
  await expect(tab).toBeFocused();
});
