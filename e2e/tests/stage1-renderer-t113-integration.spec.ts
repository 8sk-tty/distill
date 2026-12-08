// T1.13 integration checkpoint: the whole renderer with the REAL blocks, UI parts, readiness, data and
// layout. Everything is observed on the bare e2e page (apps/playground e2e.html); nothing here edits
// product code. Screenshots go to <worktree>/.devflow/evidence (gitignored).
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { e2eUrl, manifest, MODES, WIDTHS } from "../fixtures/samples.ts";

const EVIDENCE = join(import.meta.dirname, "../../.devflow/evidence");
mkdirSync(EVIDENCE, { recursive: true });

interface Probe {
  ready: boolean;
  errors: number;
  events: { kind: string; blockId?: string; diagnostics?: { code: string }[] }[];
}

const probe = (page: Page) => page.evaluate(() => (window as unknown as { __distill: Probe }).__distill);
const frames = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

/** Collects console errors and uncaught page errors from before the first navigation. */
function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

/** Viewport AND renderer box get the same width. */
async function open(page: Page, sample: string, width: number, options: Parameters<typeof e2eUrl>[1] = {}) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(e2eUrl(sample, { ...options, width }));
}

const root = (page: Page) => page.locator("[data-distill-root]");

async function waitReady(page: Page) {
  await expect(root(page)).toHaveAttribute("data-distill-ready", "true");
  await frames(page);
}

const shot = async (page: Page, file: string) => {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  console.log(`[T1.13 shot] ${file}: page height ${height}px`);
  if (height > 16_000) {
    // By design (blocks/table/screen-table.tsx, narrow tier): the table is window-virtualised, the PAGE
    // scrolls, and spacer rows give it the height of all 100 000 rows (3.6 million px). Chromium cannot
    // capture a page that tall, so the evidence is the top 2400 px (a taller viewport, same width).
    const width = page.viewportSize()?.width ?? 390;
    await page.setViewportSize({ width, height: 2400 });
    await frames(page);
    console.log(`[T1.13 shot] ${file}: too tall for fullPage, captured the top 2400px instead`);
    await page.screenshot({ path: join(EVIDENCE, file) });
    return;
  }
  await page.screenshot({ path: join(EVIDENCE, file), fullPage: true });
};

const codesOf = (events: Probe["events"]) =>
  [...new Set(events.filter((e) => e.kind === "diagnostics").flatMap((e) => (e.diagnostics ?? []).map((d) => d.code)))].sort();
const diagnosticsEvents = (events: Probe["events"]) => events.filter((e) => e.kind === "diagnostics");

// ---------------------------------------------------------------------------------------------
// (a) clean samples: every mode x width, ready with no errors, no overflow, every block settled
// ---------------------------------------------------------------------------------------------
test.describe("(a) clean samples settle and fit", () => {
  for (const sample of Object.keys(manifest.clean)) {
    for (const mode of MODES) {
      for (const width of WIDTHS) {
        test(`${sample} / ${mode} / ${width}`, async ({ page }) => {
          const consoleErrors = watchConsole(page);
          await open(page, `clean/${sample}`, width, { mode });
          await waitReady(page);
          await expect(root(page)).toHaveAttribute("data-distill-errors", "0");

          const overflow = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
          expect(overflow.scroll, `page scrollWidth ${overflow.scroll} > clientWidth ${overflow.client}`).toBeLessThanOrEqual(overflow.client);

          const events = (await probe(page)).events;
          expect(events.filter((e) => e.kind === "render")).toEqual([]);

          const statuses = await page.locator("[data-distill-root] [data-distill-block]").evaluateAll((els) =>
            els.map((el) => ({ id: el.getAttribute("data-distill-block"), status: el.getAttribute("data-distill-status") })),
          );
          expect(statuses.length).toBeGreaterThan(0);
          for (const s of statuses) expect(["success", "empty"], `block ${s.id} is ${s.status}`).toContain(s.status);

          expect(consoleErrors).toEqual([]);
          await shot(page, `t113-${sample}-${mode}-${width}.png`);
        });
      }
    }
  }
});

// ---------------------------------------------------------------------------------------------
// (b) compat samples: tolerant rendering, local fallbacks, the exact event set of the manifest
// ---------------------------------------------------------------------------------------------
test.describe("(b) compat samples render tolerantly", () => {
  for (const [name, entry] of Object.entries(manifest.compat)) {
    for (const width of [390, 1280]) {
      test(`${name} / ${width}`, async ({ page }) => {
        const consoleErrors = watchConsole(page);
        await open(page, `compat/${name}`, width);
        await waitReady(page);
        const p = await probe(page);

        await expect(root(page)).toBeVisible();
        const banner = page.locator('[data-distill-root] [data-tone="warning"]');
        // The e2e page passes no rendererVersion: the parser runs with this package's VERSION (0.0.0).
        // `renderer_too_old` (manifest: parserWithVersion) belongs to the case where minRenderer is
        // newer than that version, which is exactly when the version banner shows. So the expected
        // codes are the parser codes, plus parserWithVersion if and only if the banner is on screen.
        const bannerShown = (await banner.count()) > 0;
        const expected = [...entry.parser, ...(bannerShown ? (entry.parserWithVersion ?? []) : [])].sort();
        expect(codesOf(p.events), `events: ${JSON.stringify(p.events)}`).toEqual(expected);
        expect(diagnosticsEvents(p.events).length).toBe(expected.length === 0 ? 0 : 1);
        expect(p.events.filter((e) => e.kind === "render" || e.kind === "fatal")).toEqual([]);
        console.log(`[T1.13 b] ${name}@${width}: banner=${bannerShown} codes=${JSON.stringify(codesOf(p.events))} ready=${p.ready} errors=${p.errors}`);
        console.log(
          `[T1.13 b] ${name}@${width}: fallbacks=${JSON.stringify(
            await page.locator("[data-fallback]").evaluateAll((els) => els.map((e) => `${e.getAttribute("data-fallback")}:${e.getAttribute("data-block-id")}`)),
          )} blocks=${JSON.stringify(await page.locator("[data-distill-root] [data-distill-block]").evaluateAll((els) => els.map((e) => `${e.getAttribute("data-distill-block")}=${e.getAttribute("data-distill-status")}`)))}`,
        );
        expect(consoleErrors).toEqual([]);
        await shot(page, `t113-compat-${name}-${width}.png`);
      });
    }
  }
});

// ---------------------------------------------------------------------------------------------
// (c) reserved samples and the slides prop
// ---------------------------------------------------------------------------------------------
test.describe("(c) reserved capabilities", () => {
  for (const [name, entry] of Object.entries(manifest.reserved)) {
    test(`reserved/${name}`, async ({ page }) => {
      const consoleErrors = watchConsole(page);
      await open(page, `reserved/${name}`, 1280);
      await waitReady(page);
      const p = await probe(page);
      expect(codesOf(p.events)).toEqual([...entry.renderer].sort());
      expect(diagnosticsEvents(p.events)).toHaveLength(1);
      console.log(
        `[T1.13 c] ${name}: ready=${p.ready} errors=${p.errors} fallbacks=${JSON.stringify(
          await page.locator("[data-fallback]").evaluateAll((els) => els.map((e) => `${e.getAttribute("data-fallback")}:${e.getAttribute("data-block-id")}`)),
        )}`,
      );
      expect(consoleErrors).toEqual([]);
    });
  }
  test("props/mode-slides", async ({ page }) => {
    const entry = manifest.props["mode-slides"]!;
    const consoleErrors = watchConsole(page);
    await open(page, entry.sample, 1280, { mode: entry.mode });
    await waitReady(page);
    const p = await probe(page);
    expect(codesOf(p.events)).toEqual([...entry.renderer].sort());
    expect(diagnosticsEvents(p.events)).toHaveLength(1);
    await expect(root(page)).toHaveAttribute("data-distill-mode", "report");
    await expect(root(page)).toHaveAttribute("data-distill-errors", "0");
    expect(consoleErrors).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// (d) A4: the report flow in a box as wide as the content area of an A4 page
// ---------------------------------------------------------------------------------------------
test.describe("(d) A4 content width", () => {
  // geometry.ts: CONTENT_WIDTH_PX = 703 (A4 minus margins); e2e does not import react sources, 702 is used.
  const A4 = 702;

  test("monthly-report in report mode: nothing extends beyond the root box", async ({ page }) => {
    const consoleErrors = watchConsole(page);
    await open(page, "clean/monthly-report", A4, { mode: "report" });
    await waitReady(page);
    await expect(root(page)).toHaveAttribute("data-distill-errors", "0");

    const m = await page.evaluate(() => {
      const r = document.querySelector("[data-distill-root]") as HTMLElement;
      const rr = r.getBoundingClientRect();
      const describe = (el: Element) => {
        const b = el.getBoundingClientRect();
        const name = el.getAttribute("data-distill-block") ?? el.tagName.toLowerCase();
        return { name, tag: el.tagName.toLowerCase(), left: b.left, right: b.right, width: b.width };
      };
      const blocks = [...r.querySelectorAll("[data-distill-block]")].map(describe);
      const graphics = [...r.querySelectorAll("svg, canvas")].map((el) => ({
        ...describe(el),
        inBlock: el.closest("[data-distill-block]")?.getAttribute("data-distill-block") ?? "",
        decorative: el.getBoundingClientRect().width < 40,
      }));
      // Card chrome: a block element or a section whose content is wider than its own box
      const chrome = [...r.querySelectorAll("[data-distill-block], [data-distill-block] > section")]
        .map((el) => ({ ...describe(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }))
        .filter((x) => x.scrollWidth > x.clientWidth + 0.5);
      return { root: { left: rr.left, right: rr.right, width: rr.width }, blocks, graphics, chrome, doc: { scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth } };
    });

    console.log(`[T1.13 d] root: left=${m.root.left} right=${m.root.right} width=${m.root.width}; viewport ${A4}; document scrollWidth=${m.doc.scroll} clientWidth=${m.doc.client}`);
    for (const b of m.blocks) console.log(`[T1.13 d] block ${b.name}: width=${b.width.toFixed(2)} right=${b.right.toFixed(2)} (available ${m.root.width}, root right ${m.root.right})`);
    for (const g of m.graphics) {
      console.log(`[T1.13 d] ${g.tag} in ${g.inBlock || "-"}: width=${g.width.toFixed(2)} right=${g.right.toFixed(2)} decorative=${g.decorative}`);
    }
    for (const c of m.chrome) console.log(`[T1.13 d] chrome overflow: ${c.name} scrollWidth=${c.scrollWidth} clientWidth=${c.clientWidth}`);
    await shot(page, "t113-a4-702.png");

    const tolerance = 0.5;
    const outside = [...m.blocks, ...m.graphics].filter((x) => x.right > m.root.right + tolerance || x.left < m.root.left - tolerance);
    const problems = [
      ...outside.map((x) => `${x.tag} ${x.name}: right ${x.right.toFixed(2)} > root right ${m.root.right.toFixed(2)} (width ${x.width.toFixed(2)}, available ${m.root.width})`),
      ...m.chrome.map((c) => `chrome ${c.name}: scrollWidth ${c.scrollWidth} > clientWidth ${c.clientWidth}`),
      ...(m.doc.scroll > m.doc.client ? [`document scrollWidth ${m.doc.scroll} > clientWidth ${m.doc.client}`] : []),
    ];
    expect(problems, problems.join("\n")).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  // target=print gives charts FIXED sizes (PRINT_CHART: full 703 x 300, half 343 x 240) which are wider than
  // the Card content box (block width minus its chrome), so the chart overflows its block by ~17 px.
  // Known defect in src/blocks/chart and src/ui/card (not fixed here). test.fail() keeps the suite green and
  // turns into a failure, as a reminder to remove it, when the defect is fixed.
  test(
    "A4 702 target=print: a full and a half chart fit inside their blocks",
    { annotation: { type: "T2.2", description: "A4 chart overflow: Card chrome vs fixed print chart size" } },
    async ({ page }) => {
      test.fail();
      const consoleErrors = watchConsole(page);
      await open(page, "clean/monthly-report", A4, { mode: "report", target: "print" });
      await waitReady(page);
      await expect(root(page)).toHaveAttribute("data-distill-tier", "print");

      const m = await page.evaluate((ids) => {
        const rr = (document.querySelector("[data-distill-root]") as HTMLElement).getBoundingClientRect();
        const charts = ids.map((id) => {
          const block = document.querySelector(`[data-distill-block="${id}"]`) as HTMLElement;
          const bb = block.getBoundingClientRect();
          // the chart svg is the widest svg in the block (the legend / icons are small)
          const svg = [...block.querySelectorAll("svg")].sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
          const sb = svg?.getBoundingClientRect();
          const card = block.querySelector("section") as HTMLElement | null;
          return {
            id,
            block: { left: bb.left, right: bb.right, width: bb.width },
            svg: sb ? { left: sb.left, right: sb.right, width: sb.width } : undefined,
            card: card ? { scrollWidth: card.scrollWidth, clientWidth: card.clientWidth } : undefined,
          };
        });
        return { root: { left: rr.left, right: rr.right, width: rr.width }, charts, doc: { scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth } };
      }, ["sales-chart", "mrr-chart", "tokyo", "osaka"]);

      console.log(`[T1.13 d-print] root left=${m.root.left} right=${m.root.right} width=${m.root.width}; document scrollWidth=${m.doc.scroll} clientWidth=${m.doc.client} (diff ${m.doc.scroll - m.doc.client})`);
      for (const c of m.charts) {
        console.log(
          `[T1.13 d-print] ${c.id}: block ${c.block.left.toFixed(2)}..${c.block.right.toFixed(2)} (width ${c.block.width.toFixed(2)}); ` +
            `svg ${c.svg ? `${c.svg.left.toFixed(2)}..${c.svg.right.toFixed(2)} (width ${c.svg.width.toFixed(2)})` : "none"}; ` +
            `card scrollWidth=${c.card?.scrollWidth} clientWidth=${c.card?.clientWidth}`,
        );
      }
      await shot(page, "t113-a4-print-702.png");

      const problems = [
        ...(m.doc.scroll > m.doc.client ? [`document scrollWidth ${m.doc.scroll} > clientWidth ${m.doc.client}`] : []),
        ...m.charts.flatMap((c) => [
          ...(c.svg && c.svg.right > c.block.right + 0.5 ? [`${c.id}: svg right ${c.svg.right.toFixed(2)} > block right ${c.block.right.toFixed(2)} (svg width ${c.svg.width.toFixed(2)}, block width ${c.block.width.toFixed(2)})`] : []),
          ...(c.card && c.card.scrollWidth > c.card.clientWidth ? [`${c.id}: Card section scrollWidth ${c.card.scrollWidth} > clientWidth ${c.card.clientWidth}`] : []),
        ]),
      ];
      expect(problems, problems.join("\n")).toEqual([]);
      expect(consoleErrors).toEqual([]);
    },
  );
});
