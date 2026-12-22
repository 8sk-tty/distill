// Printing a deck (m4.md 3.6, ADR 0003): the print button, `target="print"` and Ctrl+P give the same pages, one slide
// per 1280×720 page. `page.pdf()` fires the real `beforeprint` / `afterprint`, so it stands for Ctrl+P.
import { expect, test, type Page } from "@playwright/test";
import { parsePdf, type PdfPage } from "../fixtures/pdf.ts";

const SLIDE = "[data-distill-slide]";
const READY = '[data-distill-ready="true"]';
const NOT_LOADED = "この表の行は読み込まれていません";
/** 1280×720 CSS px in PDF points. */
const PAGE_POINTS = { width: 960, height: 540 };
const PDF_OPTIONS = { preferCSSPageSize: true, printBackground: true } as const;
const NEVER_IN_PRINT = [
  "[data-distill-slides-ui]",
  "[data-distill-slide-overflow]",
  "[data-distill-edit-actions]",
  "[data-distill-edit-form]",
  "[data-distill-notes-panel]",
].join(", ");

type Route = "button" | "direct" | "ctrl-p";
const ROUTES: Route[] = ["button", "direct", "ctrl-p"];

interface Snapshot {
  titles: string[];
  numbers: string[];
  rows: number[];
  pageNames: string[];
  forbidden: number;
}

interface Printed {
  pdf: PdfPage[];
  dom: Snapshot;
}

/**
 * What the print tree holds. Runs in the page, so it takes everything it needs as arguments. `kept` reads the copy of
 * the body that a `beforeprint` listener set aside, instead of the page as it is now.
 */
function snapshot(args: { scope: string; forbidden: string; kept?: boolean }): Snapshot {
  const root = args.kept ? (window as unknown as { __body: HTMLElement }).__body : document;
  const slides = [...root.querySelectorAll<HTMLElement>(args.scope)];
  return {
    titles: slides.map((s) => s.getAttribute("data-distill-slide-title") ?? ""),
    numbers: slides.map(
      (s) => s.querySelector("[data-distill-slide-page]")?.textContent?.trim() ?? "",
    ),
    rows: slides.map((s) => s.querySelectorAll("[data-distill-table] tbody tr").length),
    pageNames: slides.map((s) => s.style.getPropertyValue("page")),
    forbidden: slides.reduce((n, s) => n + s.querySelectorAll(args.forbidden).length, 0),
  };
}

const url = (fixture: string, query = "") => `/e2e-print.html?fixture=${fixture}${query}`;

async function print(page: Page, route: Route, query = ""): Promise<Printed> {
  await page.addInitScript(() => {
    const w = window as unknown as { __printCalls: number };
    w.__printCalls = 0;
    window.print = () => void (w.__printCalls += 1);
  });
  await page.goto(url(route === "direct" ? "slides-direct" : "slides-screen", query));
  await expect(page.locator(READY)).toHaveCount(1, { timeout: 30_000 });
  if (route === "ctrl-p") {
    // added after React's own listener, so it sees the committed print tree
    await page.evaluate(() => {
      window.addEventListener("beforeprint", () => {
        (window as unknown as { __body: Node }).__body = document.body.cloneNode(true);
      });
    });
    const pdf = parsePdf(await page.pdf(PDF_OPTIONS));
    const dom = await page.evaluate(snapshot, {
      scope: SLIDE,
      forbidden: NEVER_IN_PRINT,
      kept: true,
    });
    return { pdf, dom };
  }
  if (route === "button") {
    await page.locator("#print-button").click();
    await expect
      .poll(
        () => page.evaluate(() => (window as unknown as { __printCalls: number }).__printCalls),
        {
          timeout: 30_000,
        },
      )
      .toBe(1);
  }
  const scope = route === "button" ? `[data-distill-print-copy] ${SLIDE}` : SLIDE;
  await page.emulateMedia({ media: "print" });
  const dom = await page.evaluate(snapshot, { scope, forbidden: NEVER_IN_PRINT });
  await page.emulateMedia({ media: null });
  // read the DOM first: `page.pdf()` ends with `afterprint`, which removes the button's copy
  return { pdf: parsePdf(await page.pdf(PDF_OPTIONS)), dom };
}

const sizes = (pdf: PdfPage[]) =>
  pdf.map((p) => ({ width: Math.round(p.width), height: Math.round(p.height) }));

function expectSlidePages({ pdf, dom }: Printed) {
  const count = dom.titles.length;
  expect(count).toBeGreaterThan(5);
  expect(sizes(pdf)).toEqual(Array.from({ length: count }, () => PAGE_POINTS));
  expect(dom.numbers).toEqual(dom.titles.map((_, i) => `${i + 1} / ${count}`));
  for (const [i, p] of pdf.entries())
    expect(p.text.replace(/\s/g, ""), `page ${i + 1}`).toContain(`${i + 1}/${count}`);
  const text = pdf.map((p) => p.text).join("\n");
  expect(text).toContain("SUMMARY-BODY");
  expect(text).not.toContain("SPEAKER-NOTE");
  expect(dom.forbidden).toBe(0);
}

test.describe("slides print", () => {
  for (const route of ROUTES) {
    test(`${route}: one slide is one 1280×720 page, without notes, controls or edit UI`, async ({
      page,
    }) => {
      expectSlidePages(await print(page, route));
    });

    for (const [where, query] of [
      ["in <head>", "&hostA4=1"],
      ["after the renderer", "&hostA4=after"],
    ] as const) {
      test(`${route}: a host @page A4 ${where} does not win`, async ({ page }) => {
        expectSlidePages(await print(page, route, query));
      });
    }
  }

  test("the screen deck used for this has the overflow mark and edit UI that print drops", async ({
    page,
  }) => {
    const { dom } = await print(page, "direct");
    const open = async (title: string) => {
      const index = dom.titles.findIndex((t) => t.endsWith(title));
      expect(index, title).toBeGreaterThan(0);
      await page.goto(url("slides-screen", `&slide=${index}`));
      await expect(page.locator(READY)).toHaveCount(1, { timeout: 30_000 });
    };
    await open("所感");
    await expect(page.locator("[data-distill-edit-actions]").first()).toBeAttached();
    await open("長文");
    await expect(page.locator("[data-distill-slide-overflow]")).toBeAttached();
  });

  test("the three routes print the same pages, slide titles and table rows", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000); // three routes, one after the other
    const results: Printed[] = [];
    for (const route of ROUTES) {
      const context = await browser.newContext({ baseURL, locale: "ja-JP" });
      results.push(await print(await context.newPage(), route));
      await context.close();
    }
    const [button, direct, ctrlP] = results as [Printed, Printed, Printed];
    for (const other of [direct, ctrlP]) {
      expect(other.pdf.length).toBe(button.pdf.length);
      expect(other.dom.titles).toEqual(button.dom.titles);
      expect(other.dom.rows).toEqual(button.dom.rows);
    }
    // the table runs over several slides and every row is on one of them
    expect(button.dom.rows.filter((n) => n > 0).length).toBeGreaterThan(1);
    expect(button.dom.rows.reduce((a, b) => a + b, 0)).toBe(45);
  });

  test("Ctrl+P: the screen comes back after printing", async ({ page }) => {
    await print(page, "ctrl-p");
    await expect(page.locator("[data-distill-ready]")).toHaveAttribute(
      "data-distill-target",
      "screen",
    );
    await expect(page.locator(SLIDE)).toHaveCount(1);
  });

  test("two renderers on one page print under distinct page names", async ({ page }) => {
    await page.goto(url("slides-two", "&hostA4=1"));
    await expect(page.locator(READY)).toHaveCount(2, { timeout: 30_000 });
    await page.emulateMedia({ media: "print" });
    const decks = await page.evaluate(() =>
      [...document.querySelectorAll("[data-distill-slides]")].map((deck) => ({
        rules: [...deck.querySelectorAll("style")].map((s) => s.textContent ?? ""),
        names: [...deck.querySelectorAll<HTMLElement>("[data-distill-slide]")].map((s) =>
          s.style.getPropertyValue("page"),
        ),
      })),
    );
    await page.emulateMedia({ media: null });
    const names = decks.map((d) => d.names[0]!);
    expect(new Set(names).size).toBe(2);
    for (const [i, deck] of decks.entries()) {
      expect(names[i]).toMatch(/^distill-slide-[A-Za-z0-9_-]+$/);
      expect(new Set(deck.names)).toEqual(new Set([names[i]]));
      expect(deck.rules).toEqual([
        `@page ${names[i]} {\n  size: 1280px 720px !important;\n  margin: 0 !important;\n}\n`,
      ]);
    }
    const pdf = parsePdf(await page.pdf(PDF_OPTIONS));
    const total = decks[0]!.names.length + decks[1]!.names.length;
    expect(sizes(pdf)).toEqual(Array.from({ length: total }, () => PAGE_POINTS));
  });

  test("Ctrl+P before ready prints the loading state and the notice, then the screen returns", async ({
    page,
  }) => {
    await page.goto(url("slides-screen", "&delay=6000"));
    await expect(page.locator("[data-distill-slides][aria-busy]")).toBeAttached();
    await page.evaluate(() => {
      window.addEventListener("beforeprint", () => {
        const w = window as unknown as { __early: unknown };
        const deck = document.querySelector("[data-distill-slides]")!;
        w.__early = { slides: deck.querySelectorAll("[data-distill-slide]").length };
      });
    });
    const pdf = parsePdf(await page.pdf(PDF_OPTIONS));
    expect(await page.evaluate(() => (window as unknown as { __early: unknown }).__early)).toEqual({
      slides: 0,
    });
    expect(pdf).toHaveLength(1);
    expect(pdf[0]!.text).toContain(NOT_LOADED);
    await expect(page.getByText(NOT_LOADED)).toHaveCount(0);
    await expect(page.locator(SLIDE)).toHaveCount(1, { timeout: 30_000 });
  });

  test("the KPI grid is as wide in print and on the measuring stage as on screen", async ({
    page,
  }) => {
    const KPI = '[data-distill-block="kpi"] ul';
    await page.goto(url("slides-direct"));
    await expect(page.locator(READY)).toHaveCount(1, { timeout: 30_000 });
    const measured = await page.evaluate((selector) => {
      const grid = document.querySelector<HTMLElement>(`[data-distill-slide] ${selector}`)!;
      const slide = grid.closest("[data-distill-slide]")!;
      const block = grid.closest<HTMLElement>("[data-distill-block]")!;
      // the screen geometry: the grid has no card chrome, so it fills its block
      const onSlide = { grid: grid.offsetWidth, block: block.offsetWidth };
      // the same markup on the measuring stage
      const stage = document.createElement("div");
      stage.setAttribute("data-distill-slide-stage", "");
      stage.append(block.cloneNode(true));
      slide.parentElement!.append(stage);
      stage.style.width = `${block.offsetWidth}px`;
      const staged = stage.querySelector<HTMLElement>("ul")!.offsetWidth;
      stage.remove();
      return { ...onSlide, staged };
    }, KPI);
    expect(measured.grid).toBe(measured.block);
    expect(measured.staged).toBe(measured.block);
  });
});
