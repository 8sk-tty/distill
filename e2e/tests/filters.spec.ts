// The screen filter bar (ADR 0002 D-5): bar behaviour only. Which rows a filter keeps is not asserted here.
// The sample is served with page.route and opened through `docUrl`.
// Everything runs in the `controlled` scenario: the parent feeds what onStateChange reports back as `state`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { SAMPLES_DIR } from "../fixtures/samples.ts";

const DOC_URL = "/__e2e__/filters-dashboard.json";
const ROOT = "[data-distill-root]";
const ORDER_ERROR = "The start date must not be after the end date";

// en-US fixes the digit order of the native date inputs: month, day, year.
test.use({ viewport: { width: 1280, height: 900 }, locale: "en-US" });

type Filters = Record<string, unknown>;
interface E2eWindow {
  __distill: { stateChanges: { filters?: Filters }[] };
  __distillParent: { setState(state: unknown): void };
}

async function open(page: Page, { width = 1280, lock = false } = {}) {
  const body = readFileSync(join(SAMPLES_DIR, "clean/filters-dashboard.json"), "utf8");
  await page.route(`**${DOC_URL}`, (route) =>
    route.fulfill({ contentType: "application/json", body }),
  );
  const params = new URLSearchParams({
    scenario: "controlled",
    docUrl: DOC_URL,
    width: String(width),
    ...(lock && { lock: "1" }),
  });
  await page.goto(`/e2e.html?${params}`);
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");
  const bar = page.getByRole("group", { name: "Filters", exact: true });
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
    clearAll: bar.getByRole("button", { name: "Clear all" }),
    toggle: bar.getByRole("button", { name: /(Show|Hide) filters/ }),
  };
}

/** The filters of every state the renderer has reported through onStateChange. */
const reported = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as E2eWindow).__distill.stateChanges.map((s) => s.filters ?? {}),
  );
const latest = async (page: Page) => (await reported(page)).at(-1);

const parentSets = (page: Page, filters: Filters) =>
  page.evaluate((f) => {
    (window as unknown as E2eWindow).__distillParent.setState({
      switch: {},
      sort: {},
      filters: f,
    });
  }, filters);

/** Press Tab until `target` has the focus, and require a visible focus indicator on it. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((el) => el === document.activeElement)) break;
  }
  await expect(target).toBeFocused();
  const outline = await target.evaluate((el) => {
    const style = getComputedStyle(el.closest("label:has(input[type=checkbox])") ?? el);
    const own = getComputedStyle(el);
    return [style, own].some((s) => s.outlineStyle !== "none" && s.outlineWidth !== "0px");
  });
  expect(outline, "no focus indicator").toBe(true);
}

/** Every visible control of the bar offers a target of at least 44 × 44 px. */
async function expectTouchTargets(bar: Locator): Promise<void> {
  const targets = bar.locator(
    "button:visible, select:visible, input:not([type=checkbox]):visible, label:has(input[type=checkbox]):visible",
  );
  const sizes = await targets.evaluateAll((elements) =>
    elements.map((el) => {
      const box = el.getBoundingClientRect();
      return {
        control: el.getAttribute("aria-label") ?? el.textContent ?? el.tagName,
        width: Math.round(box.width),
        height: Math.round(box.height),
      };
    }),
  );
  expect(sizes.length).toBeGreaterThan(0);
  expect(sizes.filter((s) => s.width < 44 || s.height < 44)).toEqual([]);
}

async function expectNoSeriousViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).include(ROOT).analyze();
  const serious = results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({ rule: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) }));
  expect(serious).toEqual([]);
}

test("the bar shows every filter with its default", async ({ page }) => {
  const ui = await open(page);
  await expect(ui.bar).toBeVisible();
  await expect(ui.channel).toHaveValue("");
  await expect(ui.year).toHaveValue("2026");
  await expect(ui.from).toHaveValue("2025-04-01");
  await expect(ui.to).toHaveValue("");
  await expect(ui.search).toHaveValue("");
  await expect(ui.region).toHaveAttribute("aria-expanded", "false");
  await expect(ui.toggle).toHaveCount(0);
  // Showing the document changes nothing, so nothing is reported.
  expect(await reported(page)).toEqual([]);
});

test("multi_select works from the keyboard, with choices taken from the data", async ({ page }) => {
  const ui = await open(page);
  await tabTo(page, ui.region);
  await page.keyboard.press("Enter");
  await expect(ui.region).toHaveAttribute("aria-expanded", "true");
  const choices = ui.bar.getByRole("group", { name: "Region" });
  await expect(choices.getByRole("checkbox")).toHaveCount(4);
  const north = choices.getByRole("checkbox", { name: "North" });
  await tabTo(page, north);
  await page.keyboard.press("Space");
  await expect(north).toBeChecked();
  await expect.poll(() => latest(page)).toMatchObject({ region: ["North"] });
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await expect.poll(() => latest(page)).toMatchObject({ region: ["North", "South"] });
  await expect(ui.region).toContainText("2 selected");
  await page.keyboard.press("Escape");
  await expect(ui.region).toHaveAttribute("aria-expanded", "false");
  await expect(ui.region).toBeFocused();
});

test("select works from the keyboard", async ({ page }) => {
  const ui = await open(page);
  await tabTo(page, ui.channel);
  await page.keyboard.press("r");
  await expect(ui.channel).toHaveValue("Retail");
  await expect.poll(() => latest(page)).toMatchObject({ channel: "Retail", year: "2026" });
  await tabTo(page, ui.year);
  await page.keyboard.press("a");
  await expect(ui.year).toHaveValue("");
  // `year` has a default, so "All" is reported as an empty value, not left out.
  await expect.poll(() => latest(page)).toMatchObject({ channel: "Retail", year: "" });
});

test("date_range works from the keyboard", async ({ page }) => {
  const ui = await open(page);
  await tabTo(page, ui.from);
  await page.keyboard.press("ArrowUp"); // the month
  await expect(ui.from).toHaveValue("2025-05-01");
  await expect.poll(() => latest(page)).toMatchObject({ period: { from: "2025-05-01" } });
  await tabTo(page, ui.to);
  await page.keyboard.type("12312025");
  await expect(ui.to).toHaveValue("2025-12-31");
  await expect
    .poll(() => latest(page))
    .toMatchObject({ period: { from: "2025-05-01", to: "2025-12-31" } });
  // The years typed on the way (0002, 0020, 0202) were never reported.
  expect(JSON.stringify(await reported(page))).not.toContain('"0');
});

test("date_range does not send a start after the end", async ({ page }) => {
  const ui = await open(page);
  await expect(ui.bar.getByText(ORDER_ERROR)).toHaveCount(0);
  await tabTo(page, ui.to);
  await page.keyboard.type("01012024");
  await expect(ui.bar.getByText(ORDER_ERROR)).toBeVisible();
  await expect(ui.to).toHaveAttribute("aria-invalid", "true");
  expect(await reported(page)).toEqual([]);
  await expectNoSeriousViolations(page);
});

test("date_range drops a half-typed year when the focus leaves", async ({ page }) => {
  const ui = await open(page);
  await tabTo(page, ui.to);
  await page.keyboard.type("0501202");
  await expect(ui.to).toHaveValue("0202-05-01");
  await tabTo(page, ui.search);
  await expect(ui.to).toHaveValue("");
  await expect(ui.from).toHaveValue("2025-04-01");
  expect(await reported(page)).toEqual([]);
  // The other end can be changed again.
  await ui.from.focus();
  await page.keyboard.press("ArrowUp"); // the month
  await expect.poll(() => latest(page)).toMatchObject({ period: { from: "2025-05-01" } });
});

test.describe("the multi_select list", () => {
  async function openList(page: Page) {
    const ui = await open(page);
    await ui.region.click();
    await expect(ui.region).toHaveAttribute("aria-expanded", "true");
    return { ...ui, choices: ui.bar.getByRole("group", { name: "Region" }) };
  }

  test("closes when the focus tabs away", async ({ page }) => {
    const ui = await openList(page);
    await tabTo(page, ui.choices.getByRole("checkbox", { name: "West" }));
    await expect(ui.region).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Tab");
    await expect(ui.channel).toBeFocused();
    await expect(ui.region).toHaveAttribute("aria-expanded", "false");
  });

  test("closes on a click outside, without taking the focus", async ({ page }) => {
    const ui = await openList(page);
    // Plain text: no focus moves to another control, so only the press can close the list.
    await ui.bar.getByText("Period", { exact: true }).click();
    await expect(ui.region).toHaveAttribute("aria-expanded", "false");
    await expect(ui.region).not.toBeFocused();
    await ui.region.click();
    await ui.search.click();
    await expect(ui.region).toHaveAttribute("aria-expanded", "false");
    await expect(ui.search).toBeFocused();
  });

  test("stays open while choices are clicked, and Escape still closes it", async ({ page }) => {
    const ui = await openList(page);
    // The label text takes no focus itself: the press moves it to the bar around the control.
    await ui.choices.getByText("North").click();
    await expect(ui.choices.getByRole("checkbox", { name: "North" })).toBeChecked();
    await expect(ui.region).toHaveAttribute("aria-expanded", "true");
    // Safari focuses nothing on a click, so the button can lose the focus to no element.
    await ui.region.focus();
    await ui.region.evaluate((el: HTMLElement) => el.blur());
    await expect(ui.region).toHaveAttribute("aria-expanded", "true");
    await ui.choices.getByRole("checkbox", { name: "South" }).click();
    await expect.poll(() => latest(page)).toMatchObject({ region: ["North", "South"] });
    await expect(ui.region).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(ui.region).toHaveAttribute("aria-expanded", "false");
    await expect(ui.region).toBeFocused();
  });

  const lands = "a click on a button below the open list still lands";
  test(lands, { tag: "@cross-browser" }, async ({ page }) => {
    // Narrow enough that "Clear all" wraps to a row below the list: how wide the date inputs are, and so
    // what fits on the first row, differs between browsers.
    const ui = await open(page, { width: 1000 });
    const before = await ui.clearAll.boundingBox();
    await ui.region.click();
    // The list is in the page flow, so closing it moves the button.
    await expect
      .poll(async () => (await ui.clearAll.boundingBox())?.y)
      .toBeGreaterThan(before?.y ?? Number.POSITIVE_INFINITY);
    await ui.clearAll.click();
    await expect.poll(() => latest(page)).toEqual({ year: "", period: {} });
    await expect(ui.region).toHaveAttribute("aria-expanded", "false");
  });

  for (const where of ["the bar", "nothing"] as const) {
    test(`Escape closes it while the focus is on ${where}`, async ({ page }) => {
      const ui = await openList(page);
      if (where === "the bar") {
        await ui.bar.focus();
        await expect(ui.bar).toBeFocused();
      } else {
        await ui.region.evaluate((el: HTMLElement) => el.blur());
        expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
      }
      await expect(ui.region).toHaveAttribute("aria-expanded", "true");
      // What the host sees of the key: `window` hears it first on the way down, last on the way up.
      await page.evaluate(() => {
        const seen: { event?: Event; bubbled: boolean } = { bubbled: false };
        Object.assign(window, { __escape: seen });
        window.addEventListener("keydown", (e) => (seen.event = e), { capture: true, once: true });
        window.addEventListener("keydown", () => (seen.bubbled = true), { once: true });
      });
      await page.keyboard.press("Escape");
      await expect(ui.region).toHaveAttribute("aria-expanded", "false");
      await expect(ui.region).toBeFocused();
      expect(
        await page.evaluate(() => {
          const { event, bubbled } = (
            window as unknown as { __escape: { event?: Event; bubbled: boolean } }
          ).__escape;
          return { prevented: event?.defaultPrevented, bubbled };
        }),
      ).toEqual({ prevented: true, bubbled: false });
    });
  }

  test("Escape on another control is left to that control", async ({ page }) => {
    const ui = await openList(page);
    // Sent straight to the control: moving the focus there would close the list by itself.
    const leftAlone = await ui.search.evaluate((el) =>
      el.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      ),
    );
    expect(leftAlone).toBe(true);
    await expect(ui.region).toHaveAttribute("aria-expanded", "true");
    await expect(ui.region).toBeFocused();
  });

  test("an Escape the host has already handled is left alone", async ({ page }) => {
    const ui = await openList(page);
    await ui.bar.focus();
    await expect(ui.bar).toBeFocused();
    // A host layer above the bar: `window` hears the key first on the way down.
    await page.evaluate(() => {
      window.addEventListener(
        "keydown",
        (e) => {
          if (e.key === "Escape") e.preventDefault();
        },
        { capture: true },
      );
    });
    await page.keyboard.press("Escape");
    // The focus first: it would move at once, the list only closes with the next render.
    await expect(ui.bar).toBeFocused();
    await expect(ui.region).toHaveAttribute("aria-expanded", "true");
  });

  /** The list, open, with the timers of the page stopped: only `page.clock.runFor` moves them. */
  async function openListWithStoppedClock(page: Page) {
    // Installed before the page loads, and left running until the page is ready.
    await page.clock.install();
    const ui = await openList(page);
    // Far enough ahead that a slow machine cannot have passed it already.
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
    const outside = ui.bar.getByText("Period", { exact: true });
    const send = (type: string, pointerType: string) =>
      outside.dispatchEvent(type, { pointerType });
    return { ...ui, send };
  }

  test("a touch press outside closes it at its click, 400 ms later", async ({ page }) => {
    const ui = await openListWithStoppedClock(page);
    await ui.send("pointerdown", "touch");
    await ui.send("pointerup", "touch");
    await page.clock.runFor(400);
    await expect(ui.region).toHaveAttribute("aria-expanded", "true");
    await ui.send("click", "touch");
    await expect(ui.region).toHaveAttribute("aria-expanded", "false");
  });

  test("a touch press outside without a click closes it after 1 s", async ({ page }) => {
    const ui = await openListWithStoppedClock(page);
    await ui.send("pointerdown", "touch");
    await ui.send("pointerup", "touch");
    await page.clock.runFor(900);
    await expect(ui.region).toHaveAttribute("aria-expanded", "true");
    await page.clock.runFor(100);
    await expect(ui.region).toHaveAttribute("aria-expanded", "false");
  });

  for (const pointerType of ["mouse", "pen"]) {
    test(`a ${pointerType} press outside waits 350 ms for its click`, async ({ page }) => {
      const ui = await openListWithStoppedClock(page);
      await ui.send("pointerdown", pointerType);
      await ui.send("pointerup", pointerType);
      await page.clock.runFor(300);
      await expect(ui.region).toHaveAttribute("aria-expanded", "true");
      await page.clock.runFor(50);
      await expect(ui.region).toHaveAttribute("aria-expanded", "false");
    });
  }

  test("a cancelled touch press outside closes it at once", async ({ page }) => {
    const ui = await openListWithStoppedClock(page);
    await ui.send("pointerdown", "touch");
    await ui.send("pointercancel", "touch");
    await expect(ui.region).toHaveAttribute("aria-expanded", "false");
  });

  test("the next press cancels a pending close", async ({ page }) => {
    const ui = await openListWithStoppedClock(page);
    await ui.send("pointerdown", "touch");
    await ui.send("pointerup", "touch");
    await page.clock.runFor(500);
    await ui.send("pointerdown", "touch");
    await page.clock.runFor(2000);
    await expect(ui.region).toHaveAttribute("aria-expanded", "true");
  });

  test("the next press cancels a pending close after two fingers", async ({ page }) => {
    const ui = await openListWithStoppedClock(page);
    await ui.send("pointerdown", "touch");
    await ui.send("pointerdown", "touch");
    await ui.send("pointerup", "touch");
    await ui.send("pointerup", "touch");
    await page.clock.runFor(500);
    await ui.send("pointerdown", "touch");
    await page.clock.runFor(2000);
    await expect(ui.region).toHaveAttribute("aria-expanded", "true");
  });

  test.describe("with two pointers down", () => {
    /** As above, with a sender that says which pointer it is and where it presses. */
    async function openForTwoPointers(page: Page) {
      const ui = await openListWithStoppedClock(page);
      const targets = {
        inside: ui.choices.getByText("West", { exact: true }),
        outside: ui.bar.getByText("Period", { exact: true }),
      };
      // By default a finger; the first one down (pointer 1) is the primary one.
      const send = (
        type: string,
        where: keyof typeof targets,
        pointerId: number,
        { pointerType = "touch", isPrimary = pointerId === 1 } = {},
      ) => targets[where].dispatchEvent(type, { pointerType, pointerId, isPrimary });
      return { ...ui, send };
    }

    test("lifting the outside finger leaves it open while the other holds a choice", async ({
      page,
    }) => {
      const ui = await openForTwoPointers(page);
      await ui.send("pointerdown", "inside", 1);
      await ui.send("pointerdown", "outside", 2);
      await ui.send("pointerup", "outside", 2);
      await page.clock.runFor(2000);
      await expect(ui.region).toHaveAttribute("aria-expanded", "true");
    });

    test("a cancelled inside finger does not close it", async ({ page }) => {
      const ui = await openForTwoPointers(page);
      await ui.send("pointerdown", "inside", 1);
      await ui.send("pointerdown", "outside", 2);
      await ui.send("pointercancel", "inside", 1);
      await expect(ui.region).toHaveAttribute("aria-expanded", "true");
    });

    test("a cancelled outside finger does not close it under another finger", async ({ page }) => {
      const ui = await openForTwoPointers(page);
      await ui.send("pointerdown", "inside", 1);
      await ui.send("pointerdown", "outside", 2);
      await ui.send("pointercancel", "outside", 2);
      await expect(ui.region).toHaveAttribute("aria-expanded", "true");
    });

    test("the outside finger still closes it when it lifts after the inside one", async ({
      page,
    }) => {
      const ui = await openForTwoPointers(page);
      await ui.send("pointerdown", "outside", 1);
      await ui.send("pointerdown", "inside", 2);
      await ui.send("pointerup", "inside", 2);
      await ui.send("pointerup", "outside", 1);
      await page.clock.runFor(2000);
      await expect(ui.region).toHaveAttribute("aria-expanded", "false");
    });

    test("a mouse click outside leaves it open while a finger holds a choice", async ({ page }) => {
      const ui = await openForTwoPointers(page);
      // A mouse is the primary pointer of its own type, even with a finger already down.
      const mouse = { pointerType: "mouse", isPrimary: true };
      await ui.send("pointerdown", "inside", 1);
      await ui.send("pointerdown", "outside", 2, mouse);
      await ui.send("pointerup", "outside", 2, mouse);
      await ui.send("click", "outside", 2, mouse);
      await page.clock.runFor(2000);
      await expect(ui.region).toHaveAttribute("aria-expanded", "true");
    });
  });

  for (const pointerType of ["mouse", "pen"]) {
    test(`a ${pointerType} press outside closes it even without a click`, async ({ page }) => {
      const ui = await openList(page);
      const outside = ui.bar.getByText("Period", { exact: true });
      await outside.dispatchEvent("pointerdown", { pointerType });
      await outside.dispatchEvent("pointerup", { pointerType });
      await expect(ui.region).toHaveAttribute("aria-expanded", "false");
    });
  }

  test("the bar may take the focus, a wrapper above it closes the list", async ({ page }) => {
    const ui = await openList(page);
    await ui.bar.focus();
    await expect(ui.bar).toBeFocused();
    await expect(ui.region).toHaveAttribute("aria-expanded", "true");
    const wrapperFocused = await ui.bar.evaluate((el) => {
      const wrapper = el.parentElement as HTMLElement;
      wrapper.tabIndex = -1;
      wrapper.focus();
      return document.activeElement === wrapper;
    });
    expect(wrapperFocused).toBe(true);
    await expect(ui.region).toHaveAttribute("aria-expanded", "false");
  });

  test.describe("by touch", () => {
    test.use({ hasTouch: true });

    // A tap gets its `click` after `pointerup`, in a later step than a mouse click does.
    test("a tap on a button below the open list still lands", async ({ page }) => {
      const ui = await open(page);
      await ui.region.tap();
      await expect(ui.region).toHaveAttribute("aria-expanded", "true");
      await ui.clearAll.tap();
      await expect.poll(() => latest(page)).toEqual({ year: "", period: {} });
      await expect(ui.region).toHaveAttribute("aria-expanded", "false");
    });
  });
});

test("search is sent once the typing pauses", async ({ page }) => {
  const ui = await open(page);
  await tabTo(page, ui.search);
  await page.keyboard.type("widget");
  await expect.poll(() => latest(page)).toMatchObject({ q: "widget" });
  expect((await reported(page)).map((f) => f.q)).toEqual(["widget"]);
});

test("'Clear all' empties every filter and keeps the focus in the bar", async ({ page }) => {
  const ui = await open(page);
  await ui.channel.selectOption("Online");
  await ui.search.fill("abc");
  await expect.poll(() => latest(page)).toMatchObject({ q: "abc" });
  await tabTo(page, ui.clearAll);
  await page.keyboard.press("Enter");
  await expect.poll(() => latest(page)).toEqual({ year: "", period: {} });
  await expect(ui.channel).toHaveValue("");
  await expect(ui.year).toHaveValue("");
  await expect(ui.from).toHaveValue("");
  await expect(ui.search).toHaveValue("");
  await expect(ui.clearAll).toHaveCount(0);
  expect(await ui.bar.evaluate((el) => el.contains(document.activeElement))).toBe(true);
});

test("a controlled parent decides what the bar shows", async ({ page }) => {
  const ui = await open(page, { lock: true });
  await parentSets(page, { channel: "Partner", region: ["East"], q: "abc" });
  await expect(ui.channel).toHaveValue("Partner");
  await expect(ui.region).toContainText("1 selected");
  await expect(ui.search).toHaveValue("abc");
  await expect(ui.year).toHaveValue("");
  await expect(ui.from).toHaveValue("");
  // The parent ignores onStateChange: the change is reported and the bar stays as it was.
  await ui.channel.selectOption("Retail");
  await expect.poll(() => latest(page)).toMatchObject({ channel: "Retail" });
  await expect(ui.channel).toHaveValue("Partner");
  await parentSets(page, { period: { from: "2026-01-01", to: "2026-01-31" } });
  await expect(ui.search).toHaveValue("");
  await expect(ui.from).toHaveValue("2026-01-01");
  await expect(ui.to).toHaveValue("2026-01-31");
});

test("wide: no serious axe violations and 44px targets, also with the choices open", async ({
  page,
}) => {
  const ui = await open(page);
  await expectTouchTargets(ui.bar);
  await expectNoSeriousViolations(page);
  await ui.status.click();
  await expect(ui.bar.getByRole("checkbox", { name: "refunded" })).toBeVisible();
  await expectTouchTargets(ui.bar);
  await expectNoSeriousViolations(page);
});

test.describe("narrow", () => {
  test.use({ viewport: { width: 390, height: 800 } });

  test("the filters are collapsed behind a button", async ({ page }) => {
    const ui = await open(page, { width: 390 });
    await expect(ui.toggle).toHaveAttribute("aria-expanded", "false");
    await expect(ui.toggle).toContainText("2 active");
    await expect(ui.channel).toBeHidden();
    await expect(ui.search).toBeHidden();
    await expectTouchTargets(ui.bar);
    await expectNoSeriousViolations(page);

    await tabTo(page, ui.toggle);
    await page.keyboard.press("Enter");
    await expect(ui.toggle).toHaveAttribute("aria-expanded", "true");
    await expect(ui.toggle).toContainText("Hide filters");
    await expect(ui.channel).toBeVisible();
    await ui.region.click();
    await expectTouchTargets(ui.bar);
    await expectNoSeriousViolations(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );

    await tabTo(page, ui.channel);
    await page.keyboard.press("o");
    await expect.poll(() => latest(page)).toMatchObject({ channel: "Online" });
    await expect(ui.toggle).toContainText("3 active");
    await ui.toggle.click();
    await expect(ui.channel).toBeHidden();
  });
});
