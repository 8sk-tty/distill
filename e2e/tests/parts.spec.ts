// M3 T2 parts: callout, divider, image, source / footnote, and the KPI target / sparkline / comparisons,
// on samples/clean/m3-parts.json (and the fourth-comparison case on samples/edge/). Locators use [data-distill-block], roles and data attributes, and find a
// block's frame with closest("[data-distill-block]") (the frame wraps the content in a content area).
// Screenshots go to .devflow/evidence/.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { e2eUrl, SAMPLES_DIR } from "../fixtures/samples.ts";

const EVIDENCE = join(import.meta.dirname, "../../.devflow/evidence");
mkdirSync(EVIDENCE, { recursive: true });

const SAMPLE = "clean/m3-parts";
const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);
type Diag = { code?: string; blockId?: string; path?: unknown[] };
/** The diagnostics the host received through onError (events of kind "diagnostics", flattened). */
const events = (page: Page) =>
  page.evaluate(() =>
    (
      ((window as unknown as { __distill?: { events?: unknown[] } }).__distill?.events ?? []) as {
        kind?: string;
        diagnostics?: Diag[];
      }[]
    ).flatMap((e) => (e.kind === "diagnostics" ? (e.diagnostics ?? []) : [])),
  ) as Promise<Diag[]>;

async function open(page: Page, query: Record<string, string | number> = {}, width = 1280) {
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.setViewportSize({ width, height: 900 });
  const url = `${e2eUrl(SAMPLE, { mode: "report", width })}&${new URLSearchParams(
    Object.entries(query).map(([k, v]) => [k, String(v)]),
  )}`;
  await page.goto(url);
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
  return { pageErrors };
}

/** The m3-parts document with extra image blocks appended to the notes section, served through docUrl. */
async function openWithImages(
  page: Page,
  images: { id: string; src: string; alt: string }[],
  width = 1280,
) {
  const doc = JSON.parse(readFileSync(join(SAMPLES_DIR, `${SAMPLE}.json`), "utf8"));
  const notes = doc.root.children.find((c: { id: string }) => c.id === "notes");
  for (const { id, src, alt } of images) {
    notes.children.push({ id, type: "image", props: { src, alt } });
  }
  await page.route("**/__parts-doc.json", (route) => route.fulfill({ json: doc }));
  await page.setViewportSize({ width, height: 900 });
  await page.goto(
    `/e2e.html?${new URLSearchParams({ docUrl: "/__parts-doc.json", mode: "report" })}`,
  );
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
}

test.describe("callout", () => {
  test("an aside with role=note: the tone name first, then the text; markdown is rendered", async ({
    page,
  }) => {
    const { pageErrors } = await open(page);
    const info = block(page, "note-info").getByRole("note");
    await expect(info).toHaveCount(1);
    await expect(info).toHaveAttribute("data-tone", "info");
    await expect(info).toContainText("Sales grew in every month of the half.");
    // the tone name is read before the text
    const text =
      (await info.innerText()) + (await info.locator(".ds\\:sr-only").first().textContent());
    expect(text).toContain("Information");
    const warning = block(page, "note-warning").getByRole("note");
    await expect(warning.locator("strong")).toHaveText("faster");
    await expect(warning.getByRole("listitem")).toHaveCount(2);
    expect(pageErrors).toEqual([]);
    await block(page, "notes").screenshot({ path: join(EVIDENCE, "parts-notes-section.png") });
  });

  test("the review badge appears only with reviewBadge=1, and only on blocks that have a status", async ({
    page,
  }) => {
    await open(page);
    await expect(page.locator("[data-review-status]")).toHaveCount(0);
    await open(page, { reviewBadge: 1 });
    await expect(
      block(page, "note-reviewed").locator("[data-review-status='reviewed']"),
    ).toHaveCount(1);
    await expect(block(page, "note-edited").locator("[data-review-status='edited']")).toHaveCount(
      1,
    );
    await expect(block(page, "note-info").locator("[data-review-status]")).toHaveCount(0);
  });

  test("the tone line sits on the inline-start side: left in ltr, right in rtl", async ({
    page,
  }) => {
    await open(page, { dir: "ltr" });
    const side = (id: string) =>
      block(page, id)
        .getByRole("note")
        .evaluate((el) => {
          const s = getComputedStyle(el);
          return {
            start: s.borderInlineStartWidth,
            left: s.borderLeftWidth,
            right: s.borderRightWidth,
          };
        });
    const ltr = await side("note-info");
    expect(ltr.left).toBe("4px");
    expect(ltr.right).toBe("0px");
    await open(page, { dir: "rtl" });
    const rtl = await side("note-info");
    expect(rtl.right).toBe("4px");
    expect(rtl.left).toBe("0px");
  });
});

test.describe("divider", () => {
  test("no label is an <hr>; a label is a separator named by it", async ({ page }) => {
    await open(page);
    await expect(block(page, "rule-plain").locator("hr")).toHaveCount(1);
    const labelled = block(page, "rule-label").getByRole("separator", { name: "Picture" });
    await expect(labelled).toBeVisible();
    await expect(labelled).toContainText("Picture");
  });
});

test.describe("image", () => {
  test("the data-URI images load, are ready, and carry the privacy attributes", async ({
    page,
  }) => {
    await open(page);
    const img = block(page, "figure").locator("img");
    await expect(img).toHaveAttribute("referrerpolicy", "no-referrer");
    await expect(img).toHaveAttribute("decoding", "async");
    await expect(img).toHaveAttribute("alt", "A one pixel brand mark");
    expect(await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBe(1);
    await expect(block(page, "figure").locator("figcaption")).toHaveText("Figure 1. Brand mark");
    await expect(block(page, "figure").locator("figure")).toHaveCount(1);
    const deco = block(page, "figure-decorative").locator("img");
    await expect(deco).toHaveAttribute("alt", "");
    await expect(deco).toHaveAttribute("role", "presentation");
    await expect(block(page, "figure-decorative").locator("figure")).toHaveCount(0);
  });

  test("a blocked https image keeps its place with its alt text and a message, and is reported; the page is still ready", async ({
    page,
  }) => {
    await openWithImages(page, [
      { id: "blocked-a", src: "https://cdn.example.com/a.png", alt: "Chart A" },
      { id: "blocked-b", src: "https://cdn.example.com/b.png", alt: "Chart B" },
    ]);
    for (const [id, alt] of [
      ["blocked-a", "Chart A"],
      ["blocked-b", "Chart B"],
    ] as const) {
      const state = block(page, id).locator("[data-distill-image-state='blocked']");
      await expect(state).toBeVisible();
      await expect(state).toContainText(alt);
      await expect(block(page, id).locator("img")).toHaveCount(0);
    }
    const blocked = (await events(page)).filter((e) => e.code === "image_src_blocked");
    // two blocks, two different paths: neither report hides the other
    expect(blocked).toHaveLength(2);
    expect(new Set(blocked.map((e) => JSON.stringify(e.path))).size).toBe(2);
    expect(new Set(blocked.map((e) => e.blockId))).toEqual(new Set(["blocked-a", "blocked-b"]));
    await block(page, "blocked-a").screenshot({ path: join(EVIDENCE, "parts-image-blocked.png") });
  });

  test("a data URI that does not decode shows the failure message, is reported, and the page is still ready", async ({
    page,
  }) => {
    await openWithImages(page, [
      { id: "broken", src: "data:image/png;base64,AAAA", alt: "Broken chart" },
    ]);
    const state = block(page, "broken").locator("[data-distill-image-state='failed']");
    await expect(state).toBeVisible();
    await expect(state).toContainText("Broken chart");
    expect((await events(page)).filter((e) => e.code === "image_load_failed")).toHaveLength(1);
  });

  test("a lazy image far below the fold does not hold readiness back", async ({ page }) => {
    const PNG =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const doc = JSON.parse(readFileSync(join(SAMPLES_DIR, `${SAMPLE}.json`), "utf8"));
    const notes = doc.root.children.find((c: { id: string }) => c.id === "notes");
    notes.children = [
      ...Array.from({ length: 40 }, (_, i) => ({
        id: `filler-${i}`,
        type: "markdown",
        props: { content: `Filler paragraph ${i}. `.repeat(20) },
      })),
      { id: "far-image", type: "image", props: { src: PNG, alt: "Far below the fold" } },
    ];
    await page.route("**/__parts-doc.json", (route) => route.fulfill({ json: doc }));
    await page.setViewportSize({ width: 390, height: 600 });
    await page.goto(
      `/e2e.html?${new URLSearchParams({ docUrl: "/__parts-doc.json", mode: "report" })}`,
    );
    const root = page.locator("[data-distill-root]");
    // ready without any scrolling
    await expect(root).toHaveAttribute("data-distill-ready", "true");
    await expect(root).toHaveAttribute("data-distill-errors", "0");
    const img = block(page, "far-image").locator("img");
    await expect(img).toHaveAttribute("loading", "lazy");
    // it really is far below the first screen (scrollY is still 0)
    const top = await img.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    expect(top).toBeGreaterThan(5000);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect((await events(page)).filter((e) => e.code === "ready_timeout")).toEqual([]);
  });

  test("the picture never grows past its cell at a narrow width", async ({ page }) => {
    await open(page, {}, 390);
    const box = await block(page, "figure").locator("img").boundingBox();
    const frame = await block(page, "figure").boundingBox();
    expect(box!.width).toBeLessThanOrEqual(frame!.width + 0.5);
  });
});

test.describe("source and footnote", () => {
  test("they sit under the block's content, inside its frame, in order", async ({ page }) => {
    await open(page);
    const frame = block(page, "notes");
    const notes = frame.locator("[data-distill-notes]").last();
    await expect(notes.locator("[data-distill-source]")).toHaveText(
      "Source: Finance team, 2026-07",
    );
    await expect(notes.locator("[data-distill-footnote]")).toHaveText(
      "Note: Figures are rounded to the nearest unit.",
    );
    // the frame found from the notes is the section's own, not a child's
    expect(
      await notes.evaluate((el) =>
        el.closest("[data-distill-block]")?.getAttribute("data-distill-block"),
      ),
    ).toBe("notes");
    const last = await block(page, "figure-decorative").boundingBox();
    const n = await notes.boundingBox();
    expect(n!.y).toBeGreaterThanOrEqual(last!.y + last!.height - 1);
    const src = await notes.locator("[data-distill-source]").boundingBox();
    const foot = await notes.locator("[data-distill-footnote]").boundingBox();
    expect(foot!.y).toBeGreaterThan(src!.y);
  });

  test("the KPI grid has its own source and footnote", async ({ page }) => {
    await open(page);
    const own = block(page, "goal-kpis").locator("[data-distill-notes]").last();
    await expect(own).toBeVisible();
  });
});

test.describe("kpi_grid: comparisons, target, sparkline", () => {
  test("three comparisons show and nothing is reported (the sample is clean)", async ({ page }) => {
    await open(page);
    const sales = block(page, "goal-kpis").getByRole("listitem").first();
    await expect(sales.locator("[data-sentiment]")).toHaveCount(3);
    expect((await events(page)).filter((e) => e.code === "kpi_comparisons_truncated")).toEqual([]);
  });

  test("edge/kpi-comparisons-truncated: the fourth is not drawn and is reported once", async ({
    page,
  }) => {
    const expected = (
      JSON.parse(readFileSync(join(SAMPLES_DIR, "manifest.json"), "utf8")) as {
        edge: Record<string, { renderer: string[] }>;
      }
    ).edge["kpi-comparisons-truncated"]!.renderer;
    const doc = JSON.parse(
      readFileSync(join(SAMPLES_DIR, "edge/kpi-comparisons-truncated.json"), "utf8"),
    );
    await page.route("**/__parts-doc.json", (route) => route.fulfill({ json: doc }));
    await page.goto(
      `/e2e.html?${new URLSearchParams({ docUrl: "/__parts-doc.json", mode: "report" })}`,
    );
    await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
    const sales = block(page, "many-comparisons").getByRole("listitem").first();
    await expect(sales.locator("[data-sentiment]")).toHaveCount(3);
    await expect(sales).not.toContainText("vs last half");
    const codes = (await events(page)).map((e) => e.code);
    expect(codes).toEqual(expected);
    expect((await events(page))[0]!.blockId).toBe("many-comparisons");
  });

  test("the target, the achievement rate and the bar", async ({ page }) => {
    await open(page);
    const sales = block(page, "goal-kpis").getByRole("listitem").first();
    await expect(sales).toContainText("Goal");
    await expect(sales).toContainText("Achievement");
    await expect(sales).toContainText("90.5%");
    const bar = sales.locator("[data-distill-achievement-bar]");
    const track = bar.locator("xpath=..");
    const [b, t] = [await bar.boundingBox(), await track.boundingBox()];
    expect(b!.width / t!.width).toBeCloseTo(0.905, 2);
    // an item without `achievement` has a target line but no bar
    const orders = block(page, "goal-kpis").getByRole("listitem").nth(1);
    await expect(orders).toContainText("Target");
    await expect(orders.locator("[data-distill-achievement-bar]")).toHaveCount(0);
    await block(page, "goal-kpis").screenshot({ path: join(EVIDENCE, "parts-kpi.png") });
  });

  test("the sparkline is an aria-hidden SVG that draws, and a null breaks the line", async ({
    page,
  }) => {
    await open(page);
    const items = block(page, "goal-kpis").getByRole("listitem");
    const spark = items.first().locator("svg[data-distill-sparkline]");
    await expect(spark).toHaveAttribute("aria-hidden", "true");
    const box = await spark.boundingBox();
    expect(box!.width).toBeGreaterThan(20);
    expect(box!.height).toBeGreaterThan(8);
    const broken = items.nth(1).locator("svg[data-distill-sparkline] path");
    expect(((await broken.getAttribute("d")) ?? "").match(/M/g)!.length).toBeGreaterThanOrEqual(2);
  });

  test("a narrow card wraps its comparisons instead of overflowing the page", async ({ page }) => {
    await open(page, {}, 390);
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
  });
});

test.describe("print", () => {
  test("the print tree: notes avoid a break before them, images load at once and are decoded, the callout keeps its colours", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 794, height: 1123 });
    await page.goto(e2eUrl(SAMPLE, { mode: "report", target: "print" }));
    await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
    await page.emulateMedia({ media: "print" });
    const notes = block(page, "notes").locator("[data-distill-notes]").last();
    expect(await notes.evaluate((el) => getComputedStyle(el).breakBefore)).toBe("avoid");
    const img = block(page, "figure").locator("img");
    await expect(img).toHaveAttribute("loading", "eager");
    expect(await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBe(1);
    const aside = block(page, "note-info").getByRole("note");
    expect(await aside.evaluate((el) => getComputedStyle(el).breakInside)).toBe("avoid");
    expect(
      await aside.evaluate((el) => getComputedStyle(el).getPropertyValue("print-color-adjust")),
    ).toBe("exact");
  });
});
