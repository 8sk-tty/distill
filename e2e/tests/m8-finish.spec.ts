// M8 finish (docs/design/v1/m8.md 3.3 to 3.6): digits in columns, the keyboard, the focus ring, reduced motion and
// hit targets, measured on every clean sample. Keyboard operation of the single controls has its own specs
// (a11y, legend, collapse, table-sort, slides, edit, filters); here is what holds across all of them.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { manifest, manifestSampleUrl, type PageOptions } from "../fixtures/samples.ts";

const ROOT = "[data-distill-root]";
const SAMPLES = Object.keys(manifest.clean);

test.use({ viewport: { width: 1280, height: 900 } });

async function open(page: Page, sample: string, options: PageOptions = {}): Promise<void> {
  await page.goto(manifestSampleUrl(`clean/${sample}`, options));
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
  await page.evaluate(() => document.fonts.ready);
}

// ---------------------------------------------------------------------------------------------------------------------
// 3.5 focus ring, 3.4 Tab order
// ---------------------------------------------------------------------------------------------------------------------

/** Tabs through the page; returns what is wrong with a stop: no ring, a ring of another colour, or a jump backwards. */
async function walk(page: Page): Promise<{ stops: number; wrong: string[] }> {
  await page.evaluate(() => {
    (window as unknown as { __previous: Element | null }).__previous = null;
  });
  const wrong = new Set<string>();
  let stops = 0;
  for (; stops < 250; stops++) {
    await page.keyboard.press("Tab");
    const step = await page.evaluate(() => {
      const w = window as unknown as { __previous: Element | null; __first?: Element };
      const el = document.activeElement as HTMLElement | null;
      const root = el?.closest("[data-distill-root]");
      if (!el || !root) return { done: true as const };
      if (w.__previous && el === w.__first) return { done: true as const };
      if (!w.__previous) w.__first = el;
      const name = `${el.tagName.toLowerCase()} ${el.getAttribute("role") ?? el.getAttribute("type") ?? ""} "${(
        el.getAttribute("aria-label") ??
        el.textContent ??
        ""
      )
        .trim()
        .slice(0, 30)}"`;
      const problems: string[] = [];
      // `--ds-ring` as the browser writes a colour
      const probe = document.createElement("span");
      probe.style.color = "var(--ds-ring)";
      root.append(probe);
      const ring = getComputedStyle(probe).color;
      probe.remove();
      // the ring may be drawn around the control: the label of a checkbox, the figure behind the unseen range input
      const around = [
        el,
        el.parentElement,
        el.previousElementSibling,
        el.nextElementSibling,
      ].filter(
        (e): e is HTMLElement =>
          e instanceof Element && getComputedStyle(e).visibility === "visible",
      );
      const outlines = around.map((e) => getComputedStyle(e));
      const drawn = outlines.find((s) => s.outlineStyle === "solid" && s.outlineWidth === "2px");
      if (!drawn) {
        const s = outlines[0]!;
        problems.push(`no 2px solid ring (${s.outlineStyle} ${s.outlineWidth})`);
      } else {
        if (drawn.outlineColor !== ring) problems.push(`ring colour ${drawn.outlineColor}`);
        if (!["2px", "-2px"].includes(drawn.outlineOffset))
          problems.push(`ring offset ${drawn.outlineOffset}`);
      }
      // a header pinned above its scroller's rows is before them in the DOM too: the order needs no exception
      if (
        w.__previous?.isConnected &&
        // a date input holds several Tab stops of its own
        w.__previous !== el &&
        !(w.__previous.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
      )
        problems.push("before the previous stop in the DOM");
      w.__previous = el;
      return { done: false as const, wrong: problems.map((p) => `${name}: ${p}`) };
    });
    if (step.done) break;
    for (const line of step.wrong) wrong.add(line);
  }
  return { stops, wrong: [...wrong] };
}

for (const mode of ["dashboard", "report", "slides"] as const) {
  test(`every Tab stop of every sample shows the ring, in DOM order (${mode})`, async ({
    page,
  }) => {
    test.setTimeout(600_000);
    const wrong: string[] = [];
    let total = 0;
    for (const sample of SAMPLES) {
      await open(page, sample, { mode });
      const result = await walk(page);
      total += result.stops;
      wrong.push(...result.wrong.map((line) => `${sample} ${line}`));
    }
    expect(total).toBeGreaterThan(20);
    expect(wrong).toEqual([]);
  });
}

test("a mouse click shows no ring", async ({ page }) => {
  await open(page, "monthly-report");
  const controls = page.locator(`${ROOT} button`).filter({ visible: true });
  expect(await controls.count()).toBeGreaterThan(0);
  const control = controls.first();
  await control.click();
  await expect(control).toBeFocused();
  await expect(control).toHaveCSS("outline-style", "none");
});

// ---------------------------------------------------------------------------------------------------------------------
// 3.3 digits of one width
// ---------------------------------------------------------------------------------------------------------------------

/** Text holding a digit, in the places 3.3 names, that is not set with `tabular-nums`. */
async function proportional(page: Page): Promise<{ checked: number; wrong: string[] }> {
  return page.evaluate(() => {
    // cells, table cards, KPI items (their numbers are isolated in a bdi) and every text of a chart
    const places = [
      "tbody td",
      "tbody td *",
      "[data-distill-card] *",
      "[data-distill-total-card] *",
      "li bdi",
      "[data-distill-chart-plot] svg text",
    ].join(",");
    const numeric = /^[-+−▲▼(]?[¥$€]?\s?\d[\d,.]*\s?[%万億兆件円]*\)?$/;
    const wrong = new Set<string>();
    let checked = 0;
    for (const root of document.querySelectorAll("[data-distill-root]"))
      for (const el of root.querySelectorAll(places)) {
        const text = el.textContent?.trim() ?? "";
        const inChart = el.closest("svg") !== null;
        if (!(inChart ? /\d/.test(text) : numeric.test(text)) || el.getClientRects().length === 0)
          continue;
        checked++;
        if (!getComputedStyle(el).fontVariantNumeric.includes("tabular-nums"))
          wrong.add(
            `${el.tagName.toLowerCase()}.${el.getAttribute("class")} "${text.slice(0, 20)}"`,
          );
      }
    return { checked, wrong: [...wrong] };
  });
}

for (const [route, options] of [
  ["screen", {}],
  // table rows are cards here
  ["narrow screen", {}],
  ["print tree", { target: "print" }],
  ["browser print", {}],
] as const) {
  test(`numbers use digits of one width: ${route}`, async ({ page }) => {
    test.setTimeout(180_000);
    const wrong: string[] = [];
    let checked = 0;
    if (route === "narrow screen") await page.setViewportSize({ width: 375, height: 800 });
    for (const sample of SAMPLES) {
      await open(page, sample, options);
      if (route === "browser print") await page.emulateMedia({ media: "print" });
      const result = await proportional(page);
      checked += result.checked;
      wrong.push(...result.wrong.map((line) => `${sample} ${line}`));
    }
    expect(checked).toBeGreaterThan(50);
    expect(wrong.slice(0, 30)).toEqual([]);
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// 3.5 reduced motion
// ---------------------------------------------------------------------------------------------------------------------

test("reduced motion: nothing in any sample has a transition or an animation", async ({ page }) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const moving: string[] = [];
  for (const sample of SAMPLES) {
    await open(page, sample);
    const found = await page.evaluate(() =>
      [...document.querySelectorAll("[data-distill-root], [data-distill-root] *")]
        .flatMap((el) =>
          [null, "::before", "::after"].map((pseudo) => {
            const s = getComputedStyle(el, pseudo);
            const moves =
              s.animationName !== "none" ||
              s.transitionDuration.split(",").some((d) => Number.parseFloat(d) > 0);
            return moves ? `${el.tagName}${pseudo ?? ""} ${el.getAttribute("class")}` : "";
          }),
        )
        .filter(Boolean),
    );
    moving.push(...new Set(found.map((line) => `${sample} ${line}`)));
  }
  expect(moving).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------------
// 3.6 hit targets
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Opens the closed sections and folded insights: they hold the evidence buttons. Each toggle is clicked once
 * (sections that are an accordion close each other), from the page, so a part that lies over a toggle does not
 * stop the run (the hit test reports it).
 */
async function expandAll(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const clicked = new Set<Element>();
    for (;;) {
      const toggle = [
        ...document.querySelectorAll<HTMLElement>(
          ':is(h2, h3, h4, [data-distill-settled]) > button[aria-expanded="false"]',
        ),
      ].find((element) => !clicked.has(element) && element.checkVisibility());
      if (!toggle) return;
      clicked.add(toggle);
      toggle.click();
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
}

/** Pressable parts below 44x44 (inside a table row or card: 44 wide, the row's height), and pairs that overlap. */
async function targets(page: Page): Promise<{ checked: number; wrong: string[] }> {
  return page.evaluate(() => {
    const wrong = new Set<string>();
    const boxes: { name: string; el: Element; box: DOMRect }[] = [];
    const onScreen = (el: Element) => {
      let { left, top, right, bottom } = el.getBoundingClientRect();
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (getComputedStyle(p).overflowX === "visible") continue;
        const c = p.getBoundingClientRect();
        left = Math.max(left, c.left);
        right = Math.min(right, c.right);
        top = Math.max(top, c.top);
        bottom = Math.min(bottom, c.bottom);
      }
      return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
    };
    for (const root of document.querySelectorAll("[data-distill-root]"))
      for (const el of root.querySelectorAll<HTMLElement>(
        "button, a[href], input:not([type=range]), select, textarea, summary, [role=button], [role=tab]",
      )) {
        // a mark in a chart is as large as its value: it cannot be widened without covering the next one
        if (el.closest("svg")) continue;
        // a checkbox or radio is pressed through its label
        const pressed =
          el.matches("input[type=checkbox], input[type=radio]") && el.closest("label")
            ? el.closest("label")!
            : el;
        if (el.closest(".ds\\:sr-only") || pressed.getClientRects().length === 0) continue;
        if (getComputedStyle(pressed).visibility !== "visible") continue;
        // a link in running text is a line of the text (WCAG 2.5.8 inline exception)
        if (el.tagName === "A" && el.closest("p, li")) continue;
        const box = pressed.getBoundingClientRect();
        if (box.width < 2 || box.height < 2) continue;
        const inRow = el.closest("tbody tr, [data-distill-card]");
        const minHeight = inRow ? 28 : 44;
        const name = `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}"`;
        if (box.width < 43.5 || box.height < minHeight - 0.5)
          wrong.add(`${name}: ${box.width.toFixed(0)}x${box.height.toFixed(0)}`);
        boxes.push({ name, el: pressed, box: onScreen(pressed) });
      }
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const x = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const y = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (x <= 1 || y <= 1) continue;
        // a part scrolled under a pinned header or out of its scroller is not on screen to be pressed
        const hit = document.elementFromPoint(
          Math.max(a.box.left, b.box.left) + x / 2,
          Math.max(a.box.top, b.box.top) + y / 2,
        );
        if (hit && (a.el.contains(hit) || b.el.contains(hit)))
          wrong.add(`${a.name} overlaps ${b.name} by ${x.toFixed(0)}x${y.toFixed(0)}`);
      }
    return { checked: boxes.length, wrong: [...wrong] };
  });
}

for (const [tier, width] of [
  ["narrow", 375],
  ["medium", 800],
] as const) {
  for (const mode of ["dashboard", "report"] as const) {
    test(`hit targets are 44x44 and apart: ${tier} ${mode}`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width, height: 800 });
      const wrong: string[] = [];
      let checked = 0;
      let refs = 0;
      let entries = 0;
      for (const sample of SAMPLES) {
        await open(page, sample, { mode, editable: 1 } as PageOptions);
        await expect(page.locator(ROOT)).toHaveAttribute("data-distill-tier", tier);
        await expandAll(page);
        refs += await page.locator("[data-distill-insight-refs] button").count();
        entries += await page.locator("nav[data-distill-toc] button").count();
        const result = await targets(page);
        checked += result.checked;
        wrong.push(...result.wrong.map((line) => `${sample} ${line}`));
      }
      expect(checked).toBeGreaterThan(20);
      // the measured parts really include them
      expect(refs).toBeGreaterThan(0);
      if (mode === "report") expect(entries).toBeGreaterThan(0);
      expect(wrong).toEqual([]);
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// 3.6 the corner of an editable insight: edit buttons, fold button, claim badge
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Of the pressable parts of every insight on the claims page: those below 44x44, those another part covers at
 * their middle, and the pairs that overlap.
 */
async function corner(page: Page): Promise<{ checked: number; wrong: string[] }> {
  return page.evaluate(() => {
    const wrong: string[] = [];
    let checked = 0;
    for (const block of document.querySelectorAll("[data-distill-block]")) {
      if (!block.querySelector("[data-distill-settled]")) continue;
      const parts = [
        ...block.querySelectorAll<HTMLElement>(
          "[data-distill-edit-button], [data-distill-edit-menu], [data-distill-settled] > button[aria-expanded], [data-distill-claim-badge] button",
        ),
      ].map((el) => {
        el.scrollIntoView({ block: "center" });
        const name = `${block.getAttribute("data-distill-block")} "${el.textContent?.trim().slice(0, 12)}"`;
        const b = el.getBoundingClientRect();
        if (b.width < 43.5 || b.height < 43.5)
          wrong.push(`${name}: ${b.width.toFixed(0)}x${b.height.toFixed(0)}`);
        if (!el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)))
          wrong.push(`${name}: covered`);
        return { name, el };
      });
      checked += parts.length;
      for (const [i, a] of parts.entries())
        for (const b of parts.slice(i + 1)) {
          const p = a.el.getBoundingClientRect();
          const q = b.el.getBoundingClientRect();
          const x = Math.min(p.right, q.right) - Math.max(p.left, q.left);
          const y = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
          if (x > 0.5 && y > 0.5)
            wrong.push(`${a.name} overlaps ${b.name} by ${x.toFixed(0)}x${y.toFixed(0)}`);
        }
    }
    return { checked, wrong };
  });
}

const CORNERS = [
  ["a long edit label", "&edit=Bearbeiten", ""],
  ["a 62.5% root font size", "", "html { font-size: 62.5% }"],
  ["4 px card padding", "", ":root { --distill-card-padding: 4px }"],
] as const;

for (const width of [375, 800]) {
  for (const [what, query, css] of CORNERS) {
    test(`the corner of an editable insight, ${what}, ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const wrong: string[] = [];
      // untitled with a claim warning, untitled without one, and titled insights with warnings
      for (const [name, search] of [
        ["notitle", "&case=notitle"],
        ["notitle, no warning", "&case=notitle&warnings=off"],
        ["titled", ""],
        ["titled report", "&mode=report"],
      ] as const) {
        await page.goto(`/claims.html?editable=1${search}${query}`);
        await expect(page.locator(`${ROOT}[data-distill-ready="true"]`)).toHaveCount(1);
        if (!search.includes("warnings=off"))
          await expect(page.locator("[data-distill-claim-badge] button").first()).toBeVisible();
        if (css) await page.addStyleTag({ content: css });
        const result = await corner(page);
        expect(result.checked).toBeGreaterThan(0);
        wrong.push(...result.wrong.map((line) => `${name}: ${line}`));
        if (name === "notitle" && what === "a long edit label" && width === 375) {
          await page.locator("[data-distill-settled]").first().hover();
          await page.screenshot({ path: "../.devflow/evidence/fix1-corner-375.png" });
        }
      }
      expect(wrong).toEqual([]);
    });
  }
}

// no sample has a one-letter entry or evidence name, so the text is shortened in the page
for (const [what, sample, selector] of [
  ["table of contents entry", "m4-toc", "nav[data-distill-toc] button"],
  ["evidence name", "m3-insight-edit", "[data-distill-insight-refs] button"],
] as const) {
  test(`a one-letter ${what} is still 44x44 on narrow`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await open(page, sample, { mode: "report" });
    await expandAll(page);
    const button = page.locator(selector).first();
    if (what === "evidence name")
      await button.locator("xpath=ancestor::*[@data-distill-block][1]").screenshot({
        path: "../.devflow/evidence/fix1-refs-375.png",
      });
    await button.evaluate((element) => (element.textContent = "A"));
    const box = (await button.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(43.5);
    expect(box.height).toBeGreaterThanOrEqual(43.5);
  });
}

// The room comes from parts that are there from the first render, so nothing moves when a part comes or goes.
for (const width of [375, 800]) {
  test(`the edit form opens and closes without a jump, ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/claims.html?editable=1&case=notitle");
    await expect(page.locator("[data-distill-claim-badge] button")).toBeVisible();
    const edit = page.locator("[data-distill-edit-button]");
    const top = () =>
      page
        .locator("[data-distill-edit-actions] + div")
        .evaluate((content) => content.getBoundingClientRect().top + window.scrollY);
    const before = await top();
    await edit.click();
    const form = page.locator("[data-distill-edit-form]");
    await expect(form).toBeVisible();
    expect(await top()).toBe(before);
    const button = (await edit.boundingBox())!;
    expect(button.y + button.height).toBeLessThanOrEqual((await form.boundingBox())!.y + 0.5);
    await page.locator("[data-distill-edit-cancel]").click();
    await expect(form).toHaveCount(0);
    expect(await top()).toBe(before);
  });

  test(`the edit buttons do not lie on the title of an insight without warnings, ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/claims.html?editable=1&case=correct&mode=report");
    await expect(page.locator(`${ROOT}[data-distill-ready="true"]`)).toHaveCount(1);
    await expect(page.locator("[data-distill-claim-badge]")).toHaveCount(0);
    for (const id of ["right", "none"]) {
      const block = page.locator(`[data-distill-block="${id}"]`);
      const title = (await block.locator("[data-ds-block-title]").boundingBox())!;
      for (const selector of ["[data-distill-edit-button]", "[data-distill-edit-menu]"]) {
        const button = (await block.locator(selector).boundingBox())!;
        expect(button.y + button.height, `${id} ${selector}`).toBeLessThanOrEqual(title.y + 0.5);
      }
    }
  });
}

for (const mode of ["dashboard", "report"] as const) {
  for (const editable of [false, true]) {
    test(`a claim badge that follows a fetch moves nothing: ${mode}${editable ? ", editable" : ""}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 375, height: 800 });
      await page.goto(`/claims.html?hold=1&mode=${mode}${editable ? "&editable=1" : ""}`);
      const block = page.locator('[data-distill-block="remote-wrong"]');
      const text = block.getByText("北部の解約率は 12.4% でした。");
      await expect(text).toBeVisible();
      // the inline claims are compared by now
      await expect(
        page.locator('[data-distill-block="wrong"] [data-distill-claim-badge] button'),
      ).toBeVisible();
      await expect(block.locator("[data-distill-claim-badge]")).toHaveCount(0);
      const at = () =>
        Promise.all(
          [block, text].map((part) =>
            part.evaluate((el) => el.getBoundingClientRect().top + window.scrollY),
          ),
        );
      const before = await at();
      await page.evaluate(() =>
        (window as unknown as { __claims: { release(): void } }).__claims.release(),
      );
      await expect(block.locator("[data-distill-claim-badge] button")).toBeVisible();
      expect(await at()).toEqual(before);
    });
  }
}

for (const [what, width, query] of [
  ["narrow", 375, ""],
  ["wide", 1280, ""],
  ["slides", 1280, "&mode=slides"],
] as const) {
  test(`the open review menu lies over the claim badge: ${what}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/claims.html?editable=1${query}`);
    const block = page.locator('[data-distill-block="wrong"]:visible').last();
    await expect(block.locator("[data-distill-claim-badge] button")).toBeVisible();
    await block.locator("[data-distill-edit-menu]").click();
    const items = block.locator("[data-distill-edit-action]");
    await expect(items.first()).toBeVisible();
    const covered = await items.evaluateAll((all) =>
      all.flatMap((item) => {
        const box = item.getBoundingClientRect();
        return [box.x + box.width / 2, box.right - 3]
          .filter((x) => !item.contains(document.elementFromPoint(x, box.y + box.height / 2)))
          .map(
            (x) => `${item.textContent} at ${Math.round(x - box.x)} of ${Math.round(box.width)}`,
          );
      }),
    );
    expect(covered).toEqual([]);
  });
}

test("print leaves no room for the edit row of a folded insight", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/claims.html?editable=1&case=notitle");
  await expect(page.locator("[data-distill-claim-badge] button")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("[data-distill-edit-actions]")).toBeHidden();
});

// ---------------------------------------------------------------------------------------------------------------------
// 3.4 the keyboard rows no other spec presses
// ---------------------------------------------------------------------------------------------------------------------

for (const [what, sample, selector] of [
  ["section", "m3-collapse-report", "h2 > button[aria-expanded]"],
  ["insight", "m6-claims", "[data-distill-settled] > button[aria-expanded]"],
] as const) {
  test(`Enter and Space open and close a folded ${what}`, async ({ page }) => {
    await open(page, sample);
    const button = page.locator(selector).first();
    const before = await button.getAttribute("aria-expanded");
    const flipped = before === "true" ? "false" : "true";
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(button).toHaveAttribute("aria-expanded", flipped);
    await page.keyboard.press(" ");
    await expect(button).toHaveAttribute("aria-expanded", before!);
    await expect(button).toBeFocused();
  });
}

test("slide keys act on the deck that has the focus, and on neither without it", async ({
  page,
}) => {
  await page.goto("/toc-two.html?mode=slides");
  const decks = page.locator("[data-distill-slides]");
  await expect(decks).toHaveCount(2);
  await expect(page.locator(`${ROOT}[data-distill-ready="true"]`)).toHaveCount(2);
  const on = (deck: number, slide: number) =>
    expect(
      decks.nth(deck).locator(`[data-distill-slide-box] [data-distill-slide="${slide}"]`),
    ).toBeAttached();

  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("g");
  await on(0, 0);
  await on(1, 0);
  const overview = page.locator("[data-distill-slide-overview]");
  await expect(overview).toHaveCount(0);
  // the same key with the focus on a deck opens it: the check above can fail
  await decks.nth(0).getByRole("button", { name: "Next", exact: true }).focus();
  await page.keyboard.press("g");
  await expect(overview).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(overview).toHaveCount(0);

  await decks.nth(1).getByRole("button", { name: "Next", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await on(1, 1);
  await on(0, 0);
});

// ---------------------------------------------------------------------------------------------------------------------
// 3.6 rows at the smallest height; axe in the dark scheme
// ---------------------------------------------------------------------------------------------------------------------

test("hit targets stay apart with 28 px table rows", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 800 });
  const wrong: string[] = [];
  for (const sample of ["m3-tables", "m6-repeat"]) {
    await open(page, sample);
    await page.evaluate(() =>
      document.documentElement.style.setProperty("--distill-row-height", "28px"),
    );
    await expect
      .poll(() =>
        page
          .locator("tbody tr")
          .first()
          .evaluate((row) => row.getBoundingClientRect().height),
      )
      .toBeLessThan(32);
    wrong.push(...(await targets(page)).wrong.map((line) => `${sample} ${line}`));
  }
  expect(wrong).toEqual([]);
});

for (const mode of ["dashboard", "report"] as const) {
  test(`axe finds nothing in the dark scheme: ${mode}`, async ({ page }) => {
    test.setTimeout(300_000);
    const found: string[] = [];
    for (const sample of SAMPLES) {
      await open(page, sample, { mode });
      // the host's part of a dark page: the class that switches the tokens, and the surface behind the root
      await page.evaluate(() => {
        document.documentElement.classList.add("dark");
        const root = document.querySelector("[data-distill-root]")!;
        document.body.style.background = getComputedStyle(root).getPropertyValue("--ds-bg");
      });
      const { violations } = await new AxeBuilder({ page })
        .include(ROOT)
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      found.push(
        ...violations.map(
          (v) =>
            `${sample} ${v.id}: ${v.nodes
              .map((n) => n.target.join(" "))
              .slice(0, 3)
              .join(", ")}`,
        ),
      );
    }
    expect(found).toEqual([]);
  });
}
