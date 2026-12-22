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

async function open(page: Page, body: object, options: Record<string, string> = {}) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: body }));
  await page.goto(
    e2eUrl("clean/pie-chart", { mode: "slides", ...options }) +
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
  const back = slide.getByRole("tab", { name: "章の候補" });
  await back.focus();
  await back.press("Enter");
  await expect(slide).toContainText("章の本文");
  await expect(back).toBeFocused();
});

const setState = (page: Page, state: { switch: Record<string, string>; slide?: number }) =>
  page.evaluate((next) => {
    (
      window as unknown as { __distillParent: { setState(s: object): void } }
    ).__distillParent.setState({ sort: {}, ...next });
  }, state);

test("the host's state chooses the candidate", async ({ page }) => {
  await open(page, SECTIONS);
  await setState(page, { switch: { sw: "short" } });
  await expect(page.locator(DECK)).toHaveAttribute("data-distill-slides", "1");
  await expect(page.locator(SLIDE).getByRole("tab", { name: "短い候補" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("a continuation has no control, and print plans what the screen does", async ({ page }) => {
  await open(page, SECTIONS);
  const total = Number(await page.locator(DECK).getAttribute("data-distill-slides"));
  const read = () =>
    page
      .locator(SLIDE)
      .evaluateAll((slides) =>
        slides.map((slide) =>
          [...slide.querySelectorAll<HTMLElement>("[data-distill-slide-item]")].map(
            (item) => `${item.style.left} ${item.style.top} ${item.style.width}`,
          ),
        ),
      );
  const screen: string[][] = [];
  for (let i = 0; i < total; i++) {
    await setState(page, { switch: {}, slide: i });
    await expect(page.locator(`[data-distill-slide="${i}"]`)).toBeVisible();
    if (i > 0) await expect(page.locator(SLIDE).getByRole("tab")).toHaveCount(0);
    screen.push(...(await read()));
  }
  await open(page, SECTIONS, { target: "print" });
  expect(await read()).toEqual(screen);
  await expect(page.locator(SLIDE).first()).toContainText("表示中：長い候補");
  await expect(page.locator(SLIDE).getByRole("tab")).toHaveCount(0);
});

test("nested switches draw the outer control on top", async ({ page }) => {
  await open(
    page,
    doc({
      id: "outer",
      type: "switch",
      title: "外側",
      children: [
        {
          id: "inner",
          type: "switch",
          title: "内側",
          children: [
            section("a", "A", [markdown("x", "x")]),
            section("b", "B", [markdown("y", "y")]),
          ],
        },
        section("c", "C", [markdown("z", "z")]),
      ],
    }),
  );
  const lists = page.locator(`${SLIDE} [role=tablist]`);
  await expect(lists).toHaveCount(2);
  await expect(lists.nth(0)).toHaveAttribute("aria-label", "外側");
  const outer = (await lists.nth(0).boundingBox())!;
  const inner = (await lists.nth(1).boundingBox())!;
  const heading = (await page.locator(`${SLIDE} h2`).boundingBox())!;
  expect(outer.y + outer.height).toBeLessThanOrEqual(inner.y);
  expect(inner.y + inner.height).toBeLessThanOrEqual(heading.y);
});

test("coming back to the slide later does not take the focus", async ({ page }) => {
  await open(page, SECTIONS);
  await setState(page, { switch: { sw: "short" } });
  await expect(page.locator(DECK)).toHaveAttribute("data-distill-slides", "1");
  const tab = page.locator(SLIDE).getByRole("tab", { name: "長い候補" });
  await tab.focus();
  await tab.press("Enter");
  await expect(page.locator(DECK)).not.toHaveAttribute("data-distill-slides", "1");
  await setState(page, { switch: { sw: "long" }, slide: 1 });
  await expect(page.locator('[data-distill-slide="1"]')).toBeVisible();
  await setState(page, { switch: { sw: "long" }, slide: 0 });
  await expect(tab).toBeVisible();
  await expect(tab).not.toBeFocused();
});

// A switch of a section and a block moves its control to another slide, in either direction: the
// section starts a slide of its own, the block joins the loose blocks before it.
const MIXED = [
  markdown("before", "前の本文"),
  {
    id: "sw",
    type: "switch",
    title: "表示",
    children: [
      section("s", "章の候補", [markdown("a", "章の本文")]),
      markdown("b", "ブロックの本文", { title: "ブロックの候補" }),
    ],
  },
];
const AFTER = section("after", "後の章", [markdown("c", "後の本文")]);

const changes = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __distill: { stateChanges: { slide?: number }[] } }).__distill
        .stateChanges,
  );

const settled = (page: Page) =>
  expect(page.locator("[data-distill-ready]").first()).toHaveAttribute(
    "data-distill-ready",
    "true",
  );

/** Picks the tab, checks what is shown, and returns the `slide` of each state reported since. */
async function pick(page: Page, name: string, text: string, slide: number) {
  const tab = page.locator(SLIDE).getByRole("tab", { name });
  await tab.focus();
  const before = (await changes(page)).length;
  await tab.press("Enter");
  await expect(page.locator(`[data-distill-slide="${slide}"]`)).toContainText(text);
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect(tab).toBeFocused();
  await settled(page);
  return (await changes(page)).slice(before).map((s) => s.slide ?? 0);
}

test("the control keeps the focus while the overview shows a copy of it", async ({ page }) => {
  // High enough for the slide and the list under it: a thumbnail is drawn only while it is in view.
  await page.setViewportSize({ width: 1280, height: 2000 });
  await open(page, doc(...MIXED, AFTER));
  await page.getByRole("button", { name: "一覧" }).click();
  const copies = page.locator(`[data-distill-slide-overview] ${SLIDE}`);
  await expect(copies).toHaveCount(3);
  const stage = page.locator("[data-distill-slide-box]");
  const pickOnStage = async (name: string, slide: number) => {
    const tab = stage.getByRole("tab", { name });
    await tab.focus();
    await tab.press("Enter");
    await expect(stage.locator(`[data-distill-slide="${slide}"]`)).toBeVisible();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await expect(tab).toBeFocused();
    await expect(copies.nth(slide).getByRole("tab", { includeHidden: true })).toHaveCount(2);
  };
  await setState(page, { switch: { sw: "s" }, slide: 1 });
  await pickOnStage("ブロックの候補", 0);
  await pickOnStage("章の候補", 1);
});

for (const [name, children] of [
  ["a section after it", [...MIXED, AFTER]],
  ["nothing after it", MIXED],
] as const) {
  test(`section to block shows the control's slide, with ${name}`, async ({ page }) => {
    await open(page, doc(...children));
    await setState(page, { switch: {}, slide: 1 });
    await expect(page.locator(SLIDE)).toContainText("章の本文");
    expect(await pick(page, "ブロックの候補", "ブロックの本文", 0)).toEqual([1, 0]);
  });
}

test("block to section shows the control's slide", async ({ page }) => {
  await open(page, doc(...MIXED, AFTER));
  await setState(page, { switch: { sw: "b" }, slide: 0 });
  await expect(page.locator(SLIDE)).toContainText("ブロックの本文");
  expect(await pick(page, "章の候補", "章の本文", 1)).toEqual([0, 1]);
});

test("a candidate chosen by the host keeps the slide number", async ({ page }) => {
  await open(page, doc(...MIXED, AFTER));
  await setState(page, { switch: {}, slide: 1 });
  await expect(page.locator(SLIDE)).toContainText("章の本文");
  const before = (await changes(page)).length;
  await setState(page, { switch: { sw: "b" }, slide: 1 });
  await expect(page.locator('[data-distill-slide="1"]')).toContainText("後の本文");
  await settled(page);
  expect((await changes(page)).length).toBe(before);
});

// R3: a host that sets its own slide when it takes a pick wins. A deck of charts plans again with
// nothing to measure; one of texts measures first.
const chartBlock = (id: string) => ({
  id,
  type: "chart",
  title: id,
  dataset: "d",
  props: { chartType: "bar", x: "k", series: [{ field: "v", label: "v" }] },
});
const DATA = {
  d: {
    type: "inline",
    columns: [
      { key: "k", type: "string" },
      { key: "v", type: "number" },
    ],
    rows: [{ k: "a", v: 1 }],
  },
};
for (const [name, block] of [
  ["charts", chartBlock],
  ["texts", (id: string) => markdown(id, `${id} の本文`, { title: id })],
] as const) {
  test(`a host's own slide wins over following the control (${name})`, async ({ page }) => {
    const body = doc(section("intro", "はじめ", [block("i")]), {
      id: "sw",
      type: "switch",
      title: "表示",
      children: [section("s", "章の候補", [block("a")]), { ...block("b"), title: "B" }],
    });
    await open(page, { ...body, datasets: DATA }, { resetSlide: "1" });
    await setState(page, { switch: { sw: "b" }, slide: 1 });
    await expect(page.locator('[data-distill-slide="1"]')).toBeVisible();
    await settled(page);
    await page.locator(SLIDE).getByRole("tab", { name: "章の候補" }).click();
    await expect(page.locator('[data-distill-slide="0"]')).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(page.locator('[data-distill-slide="0"]')).toBeVisible();
    // Only the pick: the deck asks for no other slide after it.
    expect(await changes(page)).toHaveLength(1);
  });
}
