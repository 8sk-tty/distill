// Stage 1 (T1.6 + T1.9): kpi_grid, insight and markdown against the clean samples.
// Locators use [data-distill-block], roles and aria-*; never the Card's markup or class names.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const EVIDENCE = join(import.meta.dirname, "../../.devflow/evidence");
mkdirSync(EVIDENCE, { recursive: true });

const WIDTHS = [390, 1280] as const;
const MODES = ["dashboard", "report"] as const;

/** Opens a sample at a viewport width and waits for ready. Collects uncaught page errors. */
async function open(page: Page, sample: string, mode: (typeof MODES)[number], width: number) {
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.setViewportSize({ width, height: 900 });
  await page.goto(e2eUrl(sample, { mode, width }));
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
  return { pageErrors };
}

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);

async function noHorizontalOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
}

for (const sample of ["clean/kpi-dashboard", "clean/monthly-report"]) {
  for (const mode of MODES) {
    for (const width of WIDTHS) {
      test(`${sample} ${mode} @${width}: simple blocks are visible, no errors, no page overflow`, async ({
        page,
      }) => {
        const { pageErrors } = await open(page, sample, mode, width);
        await expect(block(page, "kpi")).toBeVisible();
        await expect(block(page, "kpi").locator("[data-distill-settled='success']")).toBeVisible();
        if (sample === "clean/monthly-report") {
          await expect(block(page, "summary")).toBeVisible();
          await expect(
            block(page, "summary").locator("[data-distill-settled='success']"),
          ).toBeVisible();
          // notes: visibility ["report"]
          await expect(block(page, "notes")).toHaveCount(mode === "report" ? 1 : 0);
          if (mode === "report") await expect(block(page, "notes")).toBeVisible();
        } else {
          // q3-note / q4-note are the candidates of one switch: exactly one of them is mounted.
          // Which one depends on the switch (the stub shows the first, the real one defaultValue "q4").
          const note = page.locator(
            '[data-distill-block="q3-note"], [data-distill-block="q4-note"]',
          );
          await expect(note).toHaveCount(1);
          await expect(note).toBeVisible();
        }
        expect(
          await page.evaluate(
            () => (window as unknown as { __distill?: { errors: number } }).__distill?.errors,
          ),
        ).toBe(0);
        expect(pageErrors).toEqual([]);
        await noHorizontalOverflow(page);
        // Block screenshots, not fullPage: only the KPI and text blocks are the subject here (the 100k-row
        // reference table scrolls inside its block, so the page itself is short).
        const name = `simple-${sample.split("/")[1]}-${mode}-${width}`;
        await block(page, "kpi").screenshot({ path: join(EVIDENCE, `${name}-kpi.png`) });
        const text =
          sample === "clean/monthly-report"
            ? block(page, mode === "report" ? "notes" : "summary")
            : page.locator('[data-distill-block="q3-note"], [data-distill-block="q4-note"]');
        await text.screenshot({ path: join(EVIDENCE, `${name}-text.png`) });
      });
    }
  }
}

test.describe("kpi_grid", () => {
  test("narrow (390): the KPI cards are laid out in 2 columns", async ({ page }) => {
    await open(page, "clean/monthly-report", "dashboard", 390);
    const cards = block(page, "kpi").getByRole("listitem");
    await expect(cards).toHaveCount(4);
    type Box = { x: number; y: number; width: number; height: number };
    const [b0, b1, b2, b3] = (await Promise.all(
      [0, 1, 2, 3].map((i) => cards.nth(i).boundingBox()),
    )) as [Box, Box, Box, Box];
    // same row, side by side
    expect(b1.y).toBeCloseTo(b0.y, 0);
    expect(b1.x).toBeGreaterThan(b0.x + b0.width - 1);
    // second row starts below, in the same columns
    expect(b2.y).toBeGreaterThan(b0.y + b0.height - 1);
    expect(b2.x).toBeCloseTo(b0.x, 0);
    expect(b3.x).toBeCloseTo(b1.x, 0);
  });

  test("wide (1280): all four cards of monthly-report sit in one row", async ({ page }) => {
    await open(page, "clean/monthly-report", "dashboard", 1280);
    const cards = block(page, "kpi").getByRole("listitem");
    const ys = await Promise.all(
      [0, 1, 2, 3].map(async (i) => (await cards.nth(i).boundingBox())!.y),
    );
    expect(new Set(ys.map((y) => Math.round(y))).size).toBe(1);
  });

  test("each card shows its label and a value; the first comparison carries a sentiment", async ({
    page,
  }) => {
    await open(page, "clean/monthly-report", "dashboard", 1280);
    const cards = block(page, "kpi").getByRole("listitem");
    await expect(cards.nth(0)).toContainText("月間売上");
    await expect(cards.nth(3)).toContainText("CPA");
    // CPA: sentiment negative although the value rose; 解約率: positive although the value fell.
    await expect(cards.nth(3).locator("[data-sentiment]")).toHaveAttribute(
      "data-sentiment",
      "negative",
    );
    await expect(cards.nth(2).locator("[data-sentiment]")).toHaveAttribute(
      "data-sentiment",
      "positive",
    );
  });

  test("no outer frame: nothing between the block root and the list has a border, background or padding; the items keep theirs; other blocks keep their card", async ({
    page,
  }) => {
    for (const width of [390, 1280]) {
      await open(page, "clean/monthly-report", "dashboard", width);
      const frames = await block(page, "kpi").evaluate((root) => {
        const ul = root.querySelector("ul")!;
        const out: { tag: string; border: number; padding: number; bg: string }[] = [];
        for (
          let el: Element | null = ul.parentElement;
          el && el !== root.parentElement;
          el = el.parentElement
        ) {
          const cs = getComputedStyle(el);
          out.push({
            tag: el.tagName,
            border: parseFloat(cs.borderTopWidth) + parseFloat(cs.borderLeftWidth),
            padding: parseFloat(cs.paddingTop) + parseFloat(cs.paddingLeft),
            bg: cs.backgroundColor,
          });
        }
        return out;
      });
      expect(frames.length, `@${width}`).toBeGreaterThan(0);
      for (const f of frames) {
        expect(f.border, `${f.tag} border @${width}`).toBe(0);
        expect(f.padding, `${f.tag} padding @${width}`).toBe(0);
        expect(f.bg, `${f.tag} background @${width}`).toBe("rgba(0, 0, 0, 0)");
      }
      const item = block(page, "kpi").getByRole("listitem").first();
      expect(
        await item.evaluate((el) => parseFloat(getComputedStyle(el).borderTopWidth)),
      ).toBeGreaterThan(0);
      // (the samples' kpi_grid has no title; the titled markup is covered by blocks-simple-kpi.test.tsx)
    }
    // the shared Card is unchanged for other blocks
    const summary = block(page, "summary").locator("section").first();
    expect(
      await summary.evaluate((el) => parseFloat(getComputedStyle(el).borderTopWidth)),
    ).toBeGreaterThan(0);
  });

  test("the item without a value shows the formatter's dash and keeps its card (kpi-dashboard NPS)", async ({
    page,
  }) => {
    await open(page, "clean/kpi-dashboard", "dashboard", 1280);
    const nps = block(page, "kpi").getByRole("listitem").filter({ hasText: "NPS" });
    await expect(nps).toHaveCount(1);
    await expect(nps).toContainText("—");
  });
});

test.describe("insight", () => {
  for (const width of WIDTHS) {
    test(`dashboard @${width}: one line, expands through its button`, async ({ page }) => {
      await open(page, "clean/monthly-report", "dashboard", width);
      const summary = block(page, "summary");
      const button = summary.getByRole("button");
      await expect(button).toHaveAttribute("aria-expanded", "false");
      // touch target
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      // the summary text is a single line
      const text = button.locator("span").first();
      const { height, fontSize } = await text.evaluate((el) => ({
        height: el.getBoundingClientRect().height,
        fontSize: parseFloat(getComputedStyle(el).fontSize),
      }));
      expect(height).toBeLessThan(fontSize * 2);
      // the lists are not shown while collapsed
      await expect(summary.getByRole("list")).toHaveCount(0);
      const collapsedHeight = (await summary.boundingBox())!.height;

      await button.click();
      await expect(button).toHaveAttribute("aria-expanded", "true");
      await expect(summary.getByRole("list")).toHaveCount(2);
      await expect(summary).toContainText("SaaSプランのMRRが過去最高を更新");
      await expect(summary).toContainText("広告経由のCPAが前月比15%上昇");
      expect((await summary.boundingBox())!.height).toBeGreaterThan(collapsedHeight);
      await summary.screenshot({ path: join(EVIDENCE, `simple-insight-expanded-${width}.png`) });

      await button.click();
      await expect(button).toHaveAttribute("aria-expanded", "false");
      await expect(summary.getByRole("list")).toHaveCount(0);
      await noHorizontalOverflow(page);
    });

    test(`report @${width}: the full structure, no button, taller than the collapsed dashboard line`, async ({
      page,
    }) => {
      await open(page, "clean/monthly-report", "report", width);
      const summary = block(page, "summary");
      await expect(summary.getByRole("button")).toHaveCount(0);
      const lists = summary.getByRole("list");
      await expect(lists).toHaveCount(2);
      await expect(lists.nth(0)).toContainText("SaaSプランのMRRが過去最高を更新");
      await expect(lists.nth(1)).toContainText("広告経由のCPAが前月比15%上昇");
      const reportHeight = (await summary.boundingBox())!.height;

      await open(page, "clean/monthly-report", "dashboard", width);
      expect((await block(page, "summary").boundingBox())!.height).toBeLessThan(reportHeight);
    });
  }
});

test.describe("markdown", () => {
  for (const width of WIDTHS) {
    test(`report @${width}: heading, list, table; the link opens safely; the table scrolls inside the block`, async ({
      page,
    }) => {
      await open(page, "clean/monthly-report", "report", width);
      const notes = block(page, "notes");
      await expect(notes.getByRole("heading", { name: "補足" })).toBeVisible();
      await expect(notes.getByRole("listitem")).toHaveCount(2);
      await expect(notes.getByRole("table")).toBeVisible();
      const link = notes.getByRole("link", { name: "社内ポータル" });
      await expect(link).toHaveAttribute("href", "https://example.com");
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", /noopener/);
      await noHorizontalOverflow(page);
      // The block itself never grows wider than its box.
      const box = (await notes.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
    });
  }
});
