// mode="slides" on screen: keys, swipe, presenting, overview, speaker notes, editing and the
// accessibility of all of them (m4.md 3.5).
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";
import { e2eUrl } from "../fixtures/samples.ts";

const DOC_PATH = "/e2e-fixtures/slides-present.json";
const ROOT = "[data-distill-ready]";
const STAGE = "[data-distill-slide-box]";

const markdown = (id: string, content: string) => ({ id, type: "markdown", props: { content } });

const section = (id: string, title: string, children: object[], props?: object) => ({
  id,
  type: "section",
  title,
  ...(props ? { props } : {}),
  children,
});

const DOC = {
  version: "1",
  meta: { title: "Slides present", locale: "ja" },
  datasets: {},
  root: {
    id: "root",
    type: "grid",
    children: [
      section("s1", "概要", [markdown("m1", "一枚目")], {
        notes: "一行目のノート\n二行目のノート",
      }),
      section(
        "s2",
        "考察",
        [
          {
            id: "i1",
            type: "insight",
            props: {
              summary: "要約の文章",
              highlights: [{ text: "良い点の文章" }],
              concerns: [{ text: "懸念の文章" }],
            },
          },
        ],
        { notes: "<b>タグは文字のまま</b>" },
      ),
      section("s3", "注意", [{ id: "c1", type: "callout", props: { body: "コールアウト本文" } }]),
      section("s4", "四枚目", [markdown("m4", "四")]),
      section("s5", "五枚目", [markdown("m5", "五")]),
    ],
  },
};
const COUNT = DOC.root.children.length;

interface Parent {
  startPresenting(): Promise<void>;
  stopPresenting(): void;
  goToSlide(index: number): void;
}
type Win = {
  __distillParent: Parent;
  __distill: { presentingChanges: boolean[] };
};

const changes = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__distill.presentingChanges);

/** No Fullscreen API at all, so presenting is the fixed overlay and Esc is an ordinary key. */
const stubFullscreen = (page: Page) =>
  page.addInitScript(() => {
    for (const name of ["requestFullscreen", "webkitRequestFullscreen"]) {
      Object.defineProperty(Element.prototype, name, { configurable: true, value: undefined });
    }
  });

async function open(
  page: Page,
  options: Record<string, string | number> = {},
  extra = "",
  doc: object = DOC,
) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: doc }));
  await page.goto(
    e2eUrl("clean/pie-chart", { mode: "slides", rows: 30, ...options }) +
      `&scenario=controlled&docUrl=${encodeURIComponent(DOC_PATH)}${extra}`,
  );
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
}

const slideIs = (page: Page, index: number) =>
  expect(page.locator(`${STAGE} [data-distill-slide="${index}"]`)).toBeAttached();

const stage = (page: Page) => page.locator(STAGE);
const button = (page: Page, name: string) =>
  page.locator("[data-distill-slides]").getByRole("button", { name, exact: true });
const presenting = (page: Page) => page.locator("[data-distill-presenting]");

test("keys move between slides while focus is inside the renderer", async ({ page }) => {
  await open(page);
  // Focus outside: nothing happens.
  await page.keyboard.press("ArrowRight");
  await slideIs(page, 0);
  await stage(page).focus();
  for (const [key, index] of [
    ["ArrowRight", 1],
    ["PageDown", 2],
    ["Space", 3],
    ["ArrowLeft", 2],
    ["PageUp", 1],
    ["Shift+Space", 0],
    ["End", COUNT - 1],
    ["ArrowRight", COUNT - 1],
    ["Home", 0],
    ["ArrowLeft", 0],
  ] as const) {
    await page.keyboard.press(key);
    await slideIs(page, index);
  }
});

test("keys are ignored in inputs, contenteditable and with modifiers", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const root = document.querySelector("[data-distill-slides]")!;
    const input = document.createElement("input");
    input.id = "probe-input";
    const editable = document.createElement("div");
    editable.id = "probe-editable";
    editable.contentEditable = "true";
    editable.textContent = "text";
    root.append(input, editable);
  });
  for (const selector of ["#probe-input", "#probe-editable"]) {
    await page.locator(selector).focus();
    for (const key of ["ArrowRight", "End", "Space", "f", "g", "n"]) {
      await page.keyboard.press(key);
    }
    await slideIs(page, 0);
    await expect(presenting(page)).toHaveCount(0);
  }
  await stage(page).focus();
  await page.keyboard.press("Control+ArrowRight");
  await page.keyboard.press("Alt+ArrowRight");
  await slideIs(page, 0);
});

// Between two other slides, so that an arrow taken as a slide key would leave this one.
const SWITCHED = {
  ...DOC,
  root: {
    ...DOC.root,
    children: [
      section("s1", "前", [markdown("m1", "前の本文")]),
      section("s2", "切り替え", [
        {
          id: "sw",
          type: "switch",
          title: "表示",
          children: [
            { ...markdown("a", "甲の本文"), title: "甲" },
            { ...markdown("b", "乙の本文"), title: "乙" },
          ],
        },
      ]),
      section("s3", "後", [markdown("m3", "後の本文")]),
    ],
  },
};

test("on a switch's tabs the arrows pick a tab, not a slide, and Esc stops presenting", async ({
  page,
}) => {
  await stubFullscreen(page);
  await open(page, {}, "", SWITCHED);
  await goTo(page, 1);
  await present(page);
  const first = stage(page).getByRole("tab", { name: "甲" });
  const second = stage(page).getByRole("tab", { name: "乙" });
  await first.focus();
  for (const [key, tab] of [
    ["ArrowRight", second],
    ["ArrowLeft", first],
  ] as const) {
    await page.keyboard.press(key);
    await expect(tab).toBeFocused();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await slideIs(page, 1);
  }
  // A key the tabs do not use still moves the deck.
  await page.keyboard.press("PageDown");
  await slideIs(page, 2);
  await page.keyboard.press("Escape");
  await expect(presenting(page)).toHaveCount(0);
});

test("the buttons under the slide move and show the position", async ({ page }) => {
  await open(page);
  const position = page.locator("[data-distill-slide-position]");
  await expect(position).toHaveText(`1 / ${COUNT}`);
  await button(page, "次へ").click();
  await slideIs(page, 1);
  await expect(position).toHaveText(`2 / ${COUNT}`);
  await button(page, "前へ").click();
  await slideIs(page, 0);
  // At the ends the button stays focusable and does nothing.
  await button(page, "前へ").click({ force: true });
  await slideIs(page, 0);
});

test("the button and F present and stop, and each change is reported once", async ({ page }) => {
  await open(page);
  await button(page, "発表").click();
  await expect(presenting(page)).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
  await button(page, "発表を終了").click();
  await expect(presenting(page)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await expect(button(page, "発表")).toBeFocused();

  await stage(page).focus();
  await page.keyboard.press("f");
  await expect(presenting(page)).toHaveCount(1);
  await page.keyboard.press("f");
  await expect(presenting(page)).toHaveCount(0);
  await expect(stage(page)).toBeFocused();
  expect(await changes(page)).toEqual([true, false, true, false]);
});

// The browser sends `fullscreenchange` later than it leaves fullscreen.
test("presenting again before the last fullscreenchange came in goes on", async ({ page }) => {
  await page.addInitScript(() => {
    let element: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", { get: () => element });
    const enter = (root: Element) => {
      element = root;
    };
    // Only the first request gets fullscreen; the test sends the events.
    Element.prototype.requestFullscreen = async function () {
      enter(this);
      Element.prototype.requestFullscreen = () => new Promise<void>(() => {});
    };
    document.exitFullscreen = async () => {
      element = null;
    };
  });
  await open(page);
  const changed = () =>
    page.evaluate(() => void document.dispatchEvent(new Event("fullscreenchange")));
  await stage(page).focus();
  await page.keyboard.press("f");
  await expect(presenting(page)).toHaveCount(1);
  await changed();
  await page.keyboard.press("f");
  await expect(presenting(page)).toHaveCount(0);
  await page.keyboard.press("f");
  await expect(presenting(page)).toHaveCount(1);
  await changed();
  await expect.poll(() => changes(page)).toEqual([true, false, true]);
  await expect(presenting(page)).toHaveCount(1);
});

test("without fullscreen the handle presents as a fixed overlay and Esc stops", async ({
  page,
}) => {
  await stubFullscreen(page);
  await open(page);
  await page.evaluate(() => (window as unknown as Win).__distillParent.startPresenting());
  await expect(presenting(page)).toHaveCSS("position", "fixed");
  const box = (await presenting(page).boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box).toEqual({ x: 0, y: 0, width: viewport.width, height: viewport.height });
  await expect(stage(page)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await slideIs(page, 1);
  await page.keyboard.press("Escape");
  await expect(presenting(page)).toHaveCount(0);

  await page.evaluate(() => (window as unknown as Win).__distillParent.startPresenting());
  await page.evaluate(() => (window as unknown as Win).__distillParent.stopPresenting());
  await expect(presenting(page)).toHaveCount(0);
  expect(await changes(page)).toEqual([true, false, true, false]);
});

test("leaving native fullscreen stops presenting", async ({ page }) => {
  await open(page);
  await button(page, "発表").click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
  await page.evaluate(() => document.exitFullscreen());
  await expect(presenting(page)).toHaveCount(0);
  expect(await changes(page)).toEqual([true, false]);
});

test("print renders none of the screen UI", async ({ page }) => {
  await open(page, { target: "print" });
  await expect(page.locator("[data-distill-slides-ui]")).toHaveCount(0);
});

test("the browser print shows none of the screen UI", async ({ page }) => {
  await open(page);
  await button(page, "ノート").click();
  await button(page, "一覧").click();
  await page.emulateMedia({ media: "print" });
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.locator("[data-distill-slides-ui]:visible")).toHaveCount(0);
});

const controls = (page: Page) => page.locator("[data-distill-slides-toolbar]");
const present = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__distillParent.startPresenting());

test("while presenting the controls hide after 3 s and come back with the pointer", async ({
  page,
}) => {
  await stubFullscreen(page);
  await open(page);
  await present(page);
  await expect(controls(page)).toHaveCSS("opacity", "1");
  await expect(controls(page)).toHaveCSS("opacity", "0", { timeout: 6000 });
  // Hidden controls take no clicks: a tap at their place only shows them.
  await expect(controls(page)).toHaveCSS("pointer-events", "none");
  await page.mouse.move(100, 100);
  await expect(controls(page)).toHaveCSS("opacity", "1");
  await button(page, "次へ").click();
  await slideIs(page, 1);
  // Focus inside the controls keeps them.
  await button(page, "次へ").focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(button(page, "次へ")).toBeFocused();
  await page.waitForTimeout(3500);
  await expect(controls(page)).toHaveCSS("opacity", "1");
  await button(page, "発表を終了").click();
  await expect(presenting(page)).toHaveCount(0);
  await expect(controls(page)).toHaveCSS("opacity", "1");
});

test("the overlay keeps Tab inside and focus stays in place on moves", async ({ page }) => {
  await stubFullscreen(page);
  await open(page);
  await present(page);
  const inside = () =>
    page.evaluate(() => document.activeElement?.closest("[data-distill-slides]") != null);
  for (const key of ["Tab", "Shift+Tab"]) {
    for (let i = 0; i < 9; i++) {
      await page.keyboard.press(key);
      expect(await inside()).toBe(true);
    }
  }
  await button(page, "次へ").focus();
  await page.keyboard.press("Enter");
  await slideIs(page, 1);
  await expect(button(page, "次へ")).toBeFocused();
  // Focus on something of the slide that leaves with it goes to the stage, so keys go on working.
  await page.evaluate(() => {
    const own = document.createElement("button");
    own.id = "probe-in-slide";
    document.querySelector("[data-distill-slide]")!.append(own);
    own.focus();
  });
  await page.keyboard.press("ArrowRight");
  await slideIs(page, 2);
  await expect(stage(page)).toBeFocused();
});

test("the slide is labelled and a move is announced, not the first view", async ({ page }) => {
  await open(page);
  await expect(stage(page)).toHaveAttribute("role", "group");
  await expect(stage(page)).toHaveAttribute("aria-roledescription", "スライド");
  await expect(stage(page)).toHaveAttribute("aria-label", `スライド 1 / ${COUNT}: 1 概要`);
  const live = page.locator("[data-distill-slides-live]");
  await expect(live).toHaveAttribute("aria-live", "polite");
  await expect(live).toHaveText("");
  await button(page, "次へ").click();
  await expect(live).toHaveText(`スライド 2 / ${COUNT}: 2 考察`);
});

test("every control is at least 44 by 44", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await open(page);
  for (const control of await controls(page).getByRole("button").all()) {
    const box = (await control.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  }
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  async function drag(page: Page, dx: number, dy: number) {
    const box = (await stage(page).boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, points: { x: number; y: number }[]) =>
      cdp.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: points });
    await touch("touchStart", [{ x, y }]);
    for (let step = 1; step <= 4; step++) {
      await touch("touchMove", [{ x: x + (dx * step) / 4, y: y + (dy * step) / 4 }]);
    }
    await touch("touchEnd", []);
    await cdp.detach();
  }

  test("a horizontal swipe moves; a short or vertical one does not", async ({ page }) => {
    await open(page);
    const slide = (await stage(page).boundingBox())!;
    expect(slide.width).toBeLessThanOrEqual(375);
    await drag(page, -120, 10);
    await slideIs(page, 1);
    await drag(page, -30, 0);
    await drag(page, -60, 90);
    await page.waitForTimeout(200);
    await slideIs(page, 1);
    await drag(page, 120, -10);
    await slideIs(page, 0);
  });

  test("an unsaved draft holds a swipe", async ({ page }) => {
    await open(page, {}, "&editable=1");
    // In the notes: a drag that starts inside a form is ignored whatever the draft.
    const field = await draftInNotes(page);
    await stage(page).scrollIntoViewIfNeeded();
    await drag(page, -120, 10);
    await heldAt(page, field, "ノートの下書き", 1);
  });

  test("a swipe also moves while presenting", async ({ page }) => {
    await stubFullscreen(page);
    await open(page);
    await present(page);
    await expect(stage(page)).toHaveCSS("touch-action", "pan-y pinch-zoom");
    await drag(page, -120, 10);
    await slideIs(page, 1);
  });

  test("the tap that brings hidden controls back presses none of them", async ({ page }) => {
    await stubFullscreen(page);
    await open(page);
    await present(page);
    const next = (await button(page, "次へ").boundingBox())!;
    const tap = () => page.touchscreen.tap(next.x + next.width / 2, next.y + next.height / 2);
    await expect(controls(page)).toHaveCSS("opacity", "0", { timeout: 6000 });
    await tap();
    await expect(controls(page)).toHaveCSS("opacity", "1");
    await page.waitForTimeout(200);
    await slideIs(page, 0);
    await tap();
    await slideIs(page, 1);
    await page.waitForTimeout(200);
    await slideIs(page, 1);
  });

  test("the panels of a presentation stay clear of the wrapped controls", async ({ page }) => {
    await stubFullscreen(page);
    await open(page);
    await present(page);
    for (const [name, panel] of [
      ["ノート", notesPanel(page)],
      ["一覧", overview(page)],
    ] as const) {
      await button(page, name).click();
      const bar = (await controls(page).boundingBox())!;
      const box = (await panel.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
      await button(page, name).click();
    }
  });

  test("presenting in landscape shows one slide as large as the screen allows", async ({
    page,
  }) => {
    await stubFullscreen(page);
    await page.setViewportSize({ width: 667, height: 375 });
    await open(page);
    await present(page);
    const slide = (await stage(page).locator("[data-distill-slide]").boundingBox())!;
    expect(Math.abs(slide.height - 375)).toBeLessThanOrEqual(1);
    expect(Math.abs(slide.x + slide.width / 2 - 333.5)).toBeLessThanOrEqual(1);
    await expect(page.locator(`${STAGE} [data-distill-slide]`)).toHaveCount(1);
  });
});

const notesPanel = (page: Page) => page.locator("[data-distill-slide-notes]");
const stopHandle = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__distillParent.stopPresenting());
const goTo = async (page: Page, index: number) => {
  await page.evaluate((at) => (window as unknown as Win).__distillParent.goToSlide(at), index);
  await slideIs(page, index);
};

test("the notes panel shows the section notes as plain text, then the insight lists", async ({
  page,
}) => {
  await open(page);
  await expect(notesPanel(page)).toHaveCount(0);
  await button(page, "ノート").click();
  await expect(notesPanel(page).locator("p")).toHaveText(["一行目のノート", "二行目のノート"]);
  await goTo(page, 1);
  await expect(notesPanel(page).locator("p").first()).toHaveText("<b>タグは文字のまま</b>");
  await expect(notesPanel(page).locator("b")).toHaveCount(0);
  await expect(notesPanel(page).locator("[data-distill-insight-list] li")).toContainText([
    "良い点の文章",
    "懸念の文章",
  ]);
  await expect(stage(page)).not.toContainText("良い点の文章");
});

test("Esc closes the notes panel before it stops presenting", async ({ page }) => {
  await stubFullscreen(page);
  await open(page);
  await present(page);
  await page.keyboard.press("n");
  await expect(notesPanel(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(notesPanel(page)).toHaveCount(0);
  await expect(presenting(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(presenting(page)).toHaveCount(0);
});

test("leaving native fullscreen with notes open closes them and goes on presenting", async ({
  page,
}) => {
  await open(page);
  await button(page, "発表").click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
  await page.keyboard.press("n");
  await expect(notesPanel(page)).toBeVisible();
  await page.evaluate(() => document.exitFullscreen());
  await expect(notesPanel(page)).toHaveCount(0);
  await expect(presenting(page)).toHaveCount(1);
  await stopHandle(page);
});

const editButton = "[data-distill-edit-button]";
const form = "[data-distill-edit-form]";

test("the insight summary and a callout are edited on the slide, the lists in the notes", async ({
  page,
}) => {
  await open(page, {}, "&editable=1");
  await goTo(page, 1);
  await stage(page).locator(editButton).click();
  const save = stage(page).locator("[data-distill-edit-save]");
  await stage(page).locator(`${form} textarea`).first().fill("直した要約");
  // The form is taller than its place on the slide: nothing of it may be clipped away.
  await save.scrollIntoViewIfNeeded();
  const hit = await save.evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  });
  expect(hit).toBe(true);
  await save.click();
  await expect(stage(page)).toContainText("直した要約");
  await expect(stage(page).locator(form)).toHaveCount(0);
  // The slide is where it was: the heading did not scroll out of the clipped stage.
  const top = (await stage(page).boundingBox())!.y;
  expect((await stage(page).locator("h2").boundingBox())!.y).toBeGreaterThan(top);

  await button(page, "ノート").click();
  await notesPanel(page).locator(editButton).click();
  await notesPanel(page).locator(`${form} textarea`).nth(1).fill("直した良い点");
  await notesPanel(page).locator("[data-distill-edit-save]").click();
  await expect(notesPanel(page)).toContainText("直した良い点");
  await expect(notesPanel(page).locator(form)).toHaveCount(0);

  await goTo(page, 2);
  await stage(page).locator(editButton).click();
  await stage(page).locator(`${form} textarea`).fill("直したコールアウト");
  await stage(page).locator("[data-distill-edit-save]").click();
  await expect(stage(page)).toContainText("直したコールアウト");
});

test("a confirmed edit plans the deck again", async ({ page }) => {
  await open(page, {}, "&editable=1");
  await goTo(page, 2);
  const deck = page.locator("[data-distill-slides]");
  await expect(deck).toHaveAttribute("data-distill-slides", String(COUNT));
  await stage(page).locator(editButton).click();
  const long = Array.from({ length: 60 }, (_, i) => `長い本文の ${i + 1} 行目`).join("\n\n");
  await stage(page).locator(`${form} textarea`).fill(long);
  await stage(page).locator("[data-distill-edit-save]").click();
  await expect(stage(page).locator(form)).toHaveCount(0);
  await expect(stage(page).locator("[data-distill-slide-overflow]")).toBeVisible();
});

test("there is no edit UI while presenting", async ({ page }) => {
  await stubFullscreen(page);
  await open(page, {}, "&editable=1");
  await goTo(page, 1);
  await button(page, "ノート").click();
  await expect(page.locator(editButton)).toHaveCount(2);
  await present(page);
  await expect(page.locator(editButton)).toHaveCount(0);
  await expect(notesPanel(page)).toContainText("良い点の文章");
  await goTo(page, 2);
  await expect(page.locator(editButton)).toHaveCount(0);
});

test("an unsaved draft holds the toolbar's moves and the closing of the notes", async ({
  page,
}) => {
  await stubFullscreen(page);
  await open(page, {}, "&editable=1");
  await goTo(page, 2);
  await button(page, "ノート").click();

  // A form with nothing changed holds nothing.
  await stage(page).locator(editButton).click();
  await button(page, "次へ").click();
  await slideIs(page, 3);

  const blocked = async (field: Locator, text: string, index: number) => {
    for (const act of [
      () => button(page, "次へ").click(),
      () => button(page, "前へ").click(),
      () => button(page, "発表").click(),
      () => button(page, "ノート").click(),
      // N from a control outside the form.
      () => button(page, "一覧").press("n"),
    ]) {
      await act();
      await expect(field).toBeFocused();
      await expect(field).toHaveValue(text);
      await slideIs(page, index);
      await expect(notesPanel(page)).toHaveCount(1);
      await expect(presenting(page)).toHaveCount(0);
    }
  };

  // On the slide: the callout, whose form leaves the toolbar free.
  await goTo(page, 2);
  await stage(page).locator(editButton).click();
  const onSlide = stage(page).locator(`${form} textarea`);
  await onSlide.fill("スライドの下書き");
  await blocked(onSlide, "スライドの下書き", 2);
  await stage(page).locator("[data-distill-edit-cancel]").click();
  await stage(page).getByRole("button", { name: "破棄する" }).click();

  // In the notes, and not the field the form opened on.
  await goTo(page, 1);
  await notesPanel(page).locator(editButton).click();
  const inNotes = notesPanel(page).locator(`${form} textarea`).nth(1);
  await inNotes.fill("ノートの下書き");
  await blocked(inNotes, "ノートの下書き", 1);
});

/** Types into the form of the callout, the third slide, and leaves it unconfirmed. */
async function draftOnSlide(page: Page) {
  await stubFullscreen(page);
  await open(page, {}, "&editable=1");
  await goTo(page, 2);
  await stage(page).locator(editButton).click();
  const field = stage(page).locator(`${form} textarea`);
  await field.fill("下書き");
  return field;
}

/** Types into the notes form of the second slide, and leaves it unconfirmed. */
async function draftInNotes(page: Page) {
  await goTo(page, 1);
  await button(page, "ノート").click();
  await notesPanel(page).locator(editButton).click();
  const field = notesPanel(page).locator(`${form} textarea`).nth(1);
  await field.fill("ノートの下書き");
  return field;
}

async function heldAt(page: Page, field: Locator, text: string, index: number) {
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(text);
  await slideIs(page, index);
}

test("an unsaved draft holds the slide keys", async ({ page }) => {
  const field = await draftOnSlide(page);
  const keys = [
    "ArrowRight",
    "ArrowLeft",
    "PageDown",
    "PageUp",
    "Home",
    "End",
    "Space",
    "Shift+Space",
  ];
  for (const key of keys) {
    // From the slide itself, outside the form.
    await stage(page).press(key);
    await heldAt(page, field, "下書き", 2);
  }
});

test("an unsaved draft holds F", async ({ page }) => {
  const field = await draftOnSlide(page);
  await stage(page).press("f");
  await heldAt(page, field, "下書き", 2);
  await expect(presenting(page)).toHaveCount(0);
});

/** Holds `key` down past the press that the draft takes: the repeats, then the release. */
async function holdKey(page: Page, key: string, repeats = 2) {
  await page.evaluate(() => {
    const seen: boolean[] = [];
    Object.assign(window, { __repeats: seen });
    window.addEventListener("keydown", (event) => seen.push(event.repeat), true);
  });
  for (let press = 0; press <= repeats; press++) await page.keyboard.down(key);
  expect(
    await page.evaluate(() => (window as unknown as { __repeats: boolean[] }).__repeats),
  ).toEqual([false, ...Array<boolean>(repeats).fill(true)]);
  await page.keyboard.up(key);
}

for (const { key, typed } of [
  { key: "f", typed: "f" },
  { key: "Space", typed: " " },
]) {
  test(`a held ${key} types nothing into the draft it was stopped by`, async ({ page }) => {
    const field = await draftOnSlide(page);
    await stage(page).focus();
    await holdKey(page, key);
    await heldAt(page, field, "下書き", 2);
    // Released: the key types again.
    await page.keyboard.press(key);
    await expect.poll(() => field.inputValue()).toContain(typed);
    expect(await field.inputValue()).toHaveLength(4);
  });
}

test("a held key stays stopped while another key is pressed", async ({ page }) => {
  const field = await draftOnSlide(page);
  await stage(page).focus();
  await page.keyboard.down("f");
  await page.keyboard.down("Shift");
  await page.keyboard.down("f");
  await page.keyboard.up("Shift");
  await page.keyboard.down("f");
  await page.keyboard.up("f");
  await heldAt(page, field, "下書き", 2);
  // Released: the key types again.
  await page.keyboard.press("f");
  await expect(field).toHaveValue(/f/);
});

test("a held Esc goes no further than the draft it was stopped by", async ({ page }) => {
  await open(page, {}, "&editable=1");
  const field = await draftInNotes(page);
  await field.evaluate((element) => {
    Object.assign(window, { __reached: 0 });
    element.addEventListener(
      "keydown",
      () => (window as unknown as { __reached: number }).__reached++,
    );
  });
  await button(page, "一覧").focus();
  await holdKey(page, "Escape");
  await expect(notesPanel(page)).toHaveCount(1);
  await heldAt(page, field, "ノートの下書き", 1);
  const reached = () => page.evaluate(() => (window as unknown as { __reached: number }).__reached);
  expect(await reached()).toBe(0);
  // Released: the field hears the key again.
  await page.keyboard.press("Escape");
  expect(await reached()).toBe(1);
});

test("Esc leaves the notes open while they hold an unsaved draft", async ({ page }) => {
  await open(page, {}, "&editable=1");
  const field = await draftInNotes(page);
  await button(page, "一覧").press("Escape");
  await expect(notesPanel(page)).toHaveCount(1);
  await heldAt(page, field, "ノートの下書き", 1);
});

test("an unsaved draft holds the host's own moves and start", async ({ page }) => {
  const field = await draftOnSlide(page);
  const host = (act: "start" | number) =>
    page.evaluate((what) => {
      const parent = (window as unknown as Win).__distillParent;
      return what === "start" ? parent.startPresenting() : parent.goToSlide(what);
    }, act);
  for (const act of [4, 0, "start"] as const) {
    await stage(page).focus();
    await host(act);
    await heldAt(page, field, "下書き", 2);
    await expect(presenting(page)).toHaveCount(0);
  }
  // The slide already shown takes nothing away, so the focus is left alone.
  await stage(page).focus();
  await host(2);
  await expect(stage(page)).toBeFocused();

  await stage(page).locator("[data-distill-edit-cancel]").click();
  await stage(page).getByRole("button", { name: "破棄する" }).click();
  await host(4);
  await slideIs(page, 4);
});

test("an unsaved draft holds the choice of another slide in the overview", async ({ page }) => {
  const field = await draftOnSlide(page);
  // The slide already shown takes nothing away: the overview just closes.
  await button(page, "一覧").click();
  await choices(page).nth(2).click();
  await expect(overview(page)).toHaveCount(0);
  await expect(field).toHaveValue("下書き");

  await button(page, "一覧").click();
  await choices(page).nth(4).click();
  await expect(overview(page)).toHaveCount(0);
  await heldAt(page, field, "下書き", 2);
});

const overview = (page: Page) => page.locator("[data-distill-slide-overview]");
const choices = (page: Page) => overview(page).getByRole("button");
const thumbnails = (page: Page) => overview(page).locator("[data-distill-slide]");

// Enough slides that the list scrolls; a chart with rows from the host on the third.
const MANY = {
  ...DOC,
  datasets: {
    monthly: {
      type: "ref",
      sourceKey: "monthly",
      columns: [
        { key: "name", label: "Name", type: "string" },
        { key: "amount", label: "Amount", type: "number" },
      ],
    },
  },
  root: {
    ...DOC.root,
    children: Array.from({ length: 40 }, (_, i) =>
      section(`p${i}`, `ページ ${i + 1}`, [
        i === 2
          ? {
              id: "chart",
              type: "chart",
              title: "chart",
              dataset: "monthly",
              props: { chartType: "bar", x: "name", series: [{ field: "amount" }] },
            }
          : markdown(`t${i}`, `本文 ${i + 1}`),
      ]),
    ),
  },
};

async function openMany(page: Page) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: MANY }));
  await page.goto(
    e2eUrl("clean/pie-chart", { mode: "slides", rows: 5 }) +
      `&scenario=controlled&docUrl=${encodeURIComponent(DOC_PATH)}`,
  );
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");
}

const calls = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __distill: { resolverCalls: unknown[] } }).__distill.resolverCalls,
  );

test("the overview draws the thumbnails in view, and choosing one moves there", async ({
  page,
}) => {
  await openMany(page);
  await stage(page).focus();
  await page.keyboard.press("g");
  await expect(choices(page)).toHaveCount(40);
  await expect(choices(page).first()).toHaveAttribute("aria-current", "true");
  await expect(thumbnails(page).first()).toContainText("本文 1");
  const drawn = await thumbnails(page).count();
  expect(drawn).toBeLessThan(40);
  const box = (await thumbnails(page).first().boundingBox())!;
  expect(box.width).toBeCloseTo(192, 0);

  await choices(page).last().scrollIntoViewIfNeeded();
  await expect(overview(page)).toContainText("本文 40");

  await choices(page).nth(11).click();
  await slideIs(page, 11);
  await expect(overview(page)).toHaveCount(0);
  await expect(stage(page)).toBeFocused();
});

test("thumbnails are inert: no ids twice, no fetch of their own, the root stays ready", async ({
  page,
}) => {
  await openMany(page);
  const before = (await calls(page)).length;
  await button(page, "一覧").click();
  await expect(thumbnails(page).nth(2)).toContainText("chart");
  await expect(thumbnails(page).first()).toContainText("本文 1");
  await expect(overview(page).locator("[inert] [data-distill-slide]").first()).toBeAttached();
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");
  const twice = await page.evaluate(() => {
    const ids = [...document.querySelectorAll("[id]")].map((el) => el.id);
    return ids.filter((id, i) => ids.indexOf(id) !== i);
  });
  expect(twice).toEqual([]);
  expect((await calls(page)).length).toBe(before);
});

test("Esc closes the overview before it stops presenting, and focus goes back", async ({
  page,
}) => {
  await stubFullscreen(page);
  await open(page);
  await present(page);
  await button(page, "一覧").click();
  await choices(page).nth(1).focus();
  await page.keyboard.press("Escape");
  await expect(overview(page)).toHaveCount(0);
  await expect(button(page, "一覧")).toBeFocused();
  await expect(presenting(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(presenting(page)).toHaveCount(0);
});

for (const presented of [false, true]) {
  test(`axe finds nothing ${presented ? "while presenting" : "on the screen"}, panels open`, async ({
    page,
  }) => {
    await stubFullscreen(page);
    await open(page, {}, "&editable=1");
    if (presented) await present(page);
    const scan = async () => (await new AxeBuilder({ page }).include(ROOT).analyze()).violations;
    expect(await scan()).toEqual([]);
    await button(page, "ノート").click();
    await expect(notesPanel(page)).toBeVisible();
    expect(await scan()).toEqual([]);
    await button(page, "一覧").click();
    await expect(thumbnails(page).first()).toBeVisible();
    expect(await scan()).toEqual([]);
  });
}

test("@cross-browser without fullscreen an iPhone presents on a fixed overlay", async ({
  page,
}) => {
  await stubFullscreen(page);
  await page.setViewportSize({ width: 375, height: 667 });
  await open(page);
  await button(page, "発表").click();
  await expect(presenting(page)).toHaveCount(1);
  expect(await page.evaluate(() => document.fullscreenElement ?? null)).toBeNull();
  const box = (await presenting(page).boundingBox())!;
  expect(box).toEqual({ x: 0, y: 0, width: 375, height: 667 });
  const slide = (await presenting(page).locator("[data-distill-slide]").boundingBox())!;
  expect(slide.width).toBeCloseTo(375, 0);
  expect(slide.y + slide.height / 2).toBeCloseTo(333.5, 0);
  await button(page, "次へ").click();
  await slideIs(page, 1);
  await button(page, "発表を終了").click();
  await expect(presenting(page)).toHaveCount(0);
});

test("the slide number can be read on the black around a presented slide", async ({ page }) => {
  await stubFullscreen(page);
  await open(page);
  await present(page);
  // It has a ground of its own, like the buttons beside it.
  const position = page.locator("[data-distill-slide-position]");
  await expect(position).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
});

const menuButton = "[data-distill-edit-menu]";
const menuList = "[data-distill-edit-menu-list]";

test("one block has one open form, on the slide or in the notes", async ({ page }) => {
  await open(page, {}, "&editable=1");
  await goTo(page, 1);
  await button(page, "ノート").click();

  await stage(page).locator(editButton).click();
  const onSlide = stage(page).locator(`${form} textarea`).first();
  await onSlide.fill("スライドの下書き");
  for (const selector of [editButton, menuButton]) {
    await notesPanel(page).locator(selector).click();
    await expect(notesPanel(page).locator(form)).toHaveCount(0);
    await expect(notesPanel(page).locator(menuList)).toHaveCount(0);
    await expect(onSlide).toBeFocused();
  }
  await stage(page).locator("[data-distill-edit-cancel]").click();
  await stage(page).getByRole("button", { name: "破棄する" }).click();

  await notesPanel(page).locator(editButton).click();
  const inNotes = notesPanel(page).locator(`${form} textarea`).nth(1);
  await inNotes.fill("ノートの下書き");
  for (const selector of [editButton, menuButton]) {
    await stage(page).locator(selector).click();
    await expect(stage(page).locator(form)).toHaveCount(0);
    await expect(stage(page).locator(menuList)).toHaveCount(0);
  }
  await expect(inNotes).toHaveValue("ノートの下書き");
});

test("an open edit form keeps the slide keys and swipes, on its buttons too", async ({ page }) => {
  await open(page, {}, "&editable=1");
  await goTo(page, 1);
  await stage(page).locator(editButton).click();
  const field = stage(page).locator(`${form} textarea`).first();
  await field.fill("書きかけ");
  await stage(page).locator("[data-distill-edit-cancel]").focus();
  for (const key of ["ArrowRight", "End", "n"]) await page.keyboard.press(key);
  await slideIs(page, 1);
  await expect(notesPanel(page)).toHaveCount(0);
  await field.evaluate((element) => {
    const at = { pointerType: "touch", isPrimary: true, pointerId: 1, bubbles: true };
    element.dispatchEvent(new PointerEvent("pointerdown", { ...at, clientX: 300, clientY: 100 }));
    element.dispatchEvent(new PointerEvent("pointerup", { ...at, clientX: 100, clientY: 100 }));
  });
  await slideIs(page, 1);
  await expect(field).toHaveValue("書きかけ");
});

test("while presenting, keys keep working after the focus falls to the body", async ({ page }) => {
  await stubFullscreen(page);
  await open(page);
  await present(page);
  await page.locator("[data-distill-slide-position]").click();
  await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await page.keyboard.press("ArrowRight");
  await slideIs(page, 1);
  await page.keyboard.press("Escape");
  await expect(presenting(page)).toHaveCount(0);
});

// The overlay is `fixed` inside a root that is a size container: it must still be placed against the
// viewport, wherever the root is on the page.
test("@cross-browser the fallback overlay covers the viewport from a scrolled page", async ({
  page,
}) => {
  await stubFullscreen(page);
  await page.setViewportSize({ width: 800, height: 600 });
  await open(page);
  await page.evaluate((selector) => {
    const root = document.querySelector(selector)!;
    for (const where of ["beforebegin", "afterend"] as const) {
      const spacer = document.createElement("div");
      spacer.style.height = "900px";
      root.insertAdjacentElement(where, spacer);
    }
    window.scrollTo(0, 700);
  }, ROOT);
  const top = await page.locator(ROOT).evaluate((element) => element.getBoundingClientRect().top);
  expect(top).not.toBe(0);
  await expect(page.locator(ROOT)).toHaveCSS("container-type", "inline-size");
  await present(page);
  await expect(presenting(page)).toHaveCount(1);
  expect(await presenting(page).boundingBox()).toEqual({ x: 0, y: 0, width: 800, height: 600 });
});

test("Ctrl+P while presenting prints the deck, and the talk goes on", async ({ page }) => {
  const pdf = async () =>
    parsePdf(await page.pdf({ preferCSSPageSize: true, printBackground: true })).map((p) =>
      p.lines.map((l) => l.text),
    );
  await stubFullscreen(page);
  await open(page);
  await goTo(page, 1);
  const before = await pdf();
  // The page of the harness itself comes first.
  expect(before).toHaveLength(COUNT + 1);
  await present(page);
  await expect(presenting(page)).toHaveCount(1);
  // Real `beforeprint` / `afterprint`.
  expect(await pdf()).toEqual(before);
  await expect(presenting(page)).toHaveCount(1);
  await slideIs(page, 1);
  expect(await changes(page)).toEqual([true]);
  await page.keyboard.press("ArrowRight");
  await slideIs(page, 2);
});

const HOURS = Array.from({ length: 120 }, (_, i) => `h${i}`);
const WIDE = {
  ...DOC,
  datasets: {
    grid: {
      type: "inline",
      columns: [
        { key: "col", label: "col", type: "string" },
        { key: "row", label: "row", type: "string" },
        { key: "v", label: "v", type: "number" },
      ],
      rows: ["a", "b"].flatMap((row) => HOURS.map((col, v) => ({ col, row, v }))),
    },
  },
  root: {
    ...DOC.root,
    children: [
      section("s1", "前", [markdown("m1", "前の本文")]),
      section("s2", "広い表", [
        {
          id: "heat",
          type: "chart",
          dataset: "grid",
          props: { chartType: "heatmap", x: "col", y: "row", series: [{ field: "v" }] },
        },
      ]),
      section("s3", "後", [markdown("m3", "後の本文")]),
    ],
  },
};

test("Left and Right scroll a focused wide heatmap, and the other keys still move the deck", async ({
  page,
}) => {
  await open(page, {}, "", WIDE);
  await goTo(page, 1);
  const scroller = stage(page).locator("[data-distill-chart-scroller]");
  await expect(scroller).toHaveAttribute("tabindex", "0");
  await scroller.focus();
  const left = () => scroller.evaluate((el) => el.scrollLeft);
  await page.keyboard.press("ArrowRight");
  // The browser scrolls with an animation, and a key pressed during it can be lost: at rest first.
  let last = 0;
  await expect
    .poll(async () => {
      const before = last;
      last = await left();
      return last > 0 && last === before;
    })
    .toBe(true);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(left).toBe(0);
  await slideIs(page, 1);
  await page.keyboard.press("End");
  await slideIs(page, 2);
});

/** SWITCHED with a callout below the switch (an open form covers what follows it), or the switch one container deeper. */
const besideSwitch = (nested: boolean) => {
  const [before, switched, after] = SWITCHED.root.children;
  const sw = (switched as unknown as { children: object[] }).children[0]!;
  const note = { id: "c1", type: "callout", props: { body: "コールアウト本文" } };
  const children = nested
    ? [{ id: "g", type: "stack", props: { direction: "horizontal" }, children: [sw] }, note]
    : [sw, note];
  return {
    ...SWITCHED,
    root: { ...SWITCHED.root, children: [before, section("s2", "切り替え", children), after] },
  };
};

for (const nested of [false, true]) {
  test(`an unsaved draft holds a switch on the slide${nested ? ", nested in a stack" : ""}`, async ({
    page,
  }) => {
    await open(page, {}, "&editable=1", besideSwitch(nested));
    await goTo(page, 1);
    await stage(page).locator('[data-distill-block="c1"]').locator(editButton).click();
    const field = stage(page).locator(`${form} textarea`);
    await field.fill("下書き");
    const first = stage(page).getByRole("tab", { name: "甲" });
    const second = stage(page).getByRole("tab", { name: "乙" });
    await second.click();
    await heldAt(page, field, "下書き", 1);
    await expect(first).toHaveAttribute("aria-selected", "true");
    await first.focus();
    await page.keyboard.press("ArrowRight");
    await heldAt(page, field, "下書き", 1);
    await expect(first).toHaveAttribute("aria-selected", "true");
    // Without the draft the same pick goes through.
    await stage(page).locator("[data-distill-edit-cancel]").click();
    await stage(page).getByRole("button", { name: "破棄する" }).click();
    await second.click();
    await expect(second).toHaveAttribute("aria-selected", "true");
    await expect(stage(page)).toContainText("乙の本文");
  });
}

test("an open edit form is no overflow", async ({ page }) => {
  await open(page, {}, "&editable=1");
  await goTo(page, 1);
  await stage(page).locator(editButton).click();
  await expect(stage(page).locator(`${form} textarea`).first()).toBeVisible();
  // As tall as an insight with long lists: taller than the slide.
  await stage(page)
    .locator(`${form} textarea`)
    .first()
    .evaluate((el) => {
      el.style.height = "900px";
    });
  await page.waitForTimeout(300);
  await expect(page.locator("[data-distill-slide-overflow]")).toHaveCount(0);
  const codes = await page.evaluate(() =>
    (
      window as unknown as { __distill: { events: { diagnostics?: { code: string }[] }[] } }
    ).__distill.events.flatMap((e) => (e.diagnostics ?? []).map((d) => d.code)),
  );
  expect(codes).not.toContain("slide_block_overflow");
});

/** Two editable blocks on the second slide. */
const TWO_NOTES = {
  ...DOC,
  root: {
    ...DOC.root,
    children: [
      section("s1", "概要", [markdown("m1", "一枚目")]),
      section("s2", "注意", [
        {
          id: "g",
          type: "grid",
          props: { columns: 12 },
          children: ["c1", "c2"].map((id) => ({
            id,
            type: "callout",
            layout: { span: 6 },
            props: { body: `${id}の本文` },
          })),
        },
      ]),
    ],
  },
};

const noteBlock = (page: Page, id: string) => stage(page).locator(`[data-distill-block="${id}"]`);

/** Edits the first note and saves it; the host answers later. */
async function saveFirstNote(page: Page) {
  await noteBlock(page, "c1").locator(editButton).click();
  const field = noteBlock(page, "c1").locator(`${form} textarea`);
  await field.fill("保存した本文");
  // By key: the open form of the note below can lie over the button.
  await field.press("Control+Enter");
}

test("a save keeps the draft of another block on the slide", async ({ page }) => {
  await open(page, {}, "&editable=1&editDelayMs=300", TWO_NOTES);
  await goTo(page, 1);
  await noteBlock(page, "c2").locator(editButton).click();
  const field = noteBlock(page, "c2").locator(`${form} textarea`);
  await field.fill("二つ目の下書き");
  const node = await field.elementHandle();
  await saveFirstNote(page);
  await expect(noteBlock(page, "c1").locator(form)).toHaveCount(0);
  await expect(noteBlock(page, "c1")).toContainText("保存した本文");
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
  await expect(field).toHaveValue("二つ目の下書き");
  expect(await node!.evaluate((el) => el.isConnected)).toBe(true);
});

test("a save redraws the slide in place: no gap, no old text, and the focus on the edit button", async ({
  page,
}) => {
  await open(page, {}, "&editable=1&editDelayMs=300", TWO_NOTES);
  await goTo(page, 1);
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __seen: string[] }).__seen = seen;
    const deck = document.querySelector("[data-distill-slides]")!;
    new MutationObserver(() => {
      const note = deck.querySelector('[data-distill-block="c1"]');
      const now = !note
        ? "gap"
        : note.querySelector("[data-distill-edit-form]")
          ? "form"
          : note.textContent!.includes("保存した本文")
            ? "new"
            : "old";
      if (seen.at(-1) !== now) seen.push(now);
    }).observe(deck, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  await saveFirstNote(page);
  await expect(noteBlock(page, "c1").locator(form)).toHaveCount(0);
  await expect(noteBlock(page, "c1")).toContainText("保存した本文");
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
  await expect(noteBlock(page, "c1").locator(editButton)).toBeFocused();
  const seen = await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
  expect(seen.slice(seen.indexOf("form"))).toEqual(["form", "new"]);
});
