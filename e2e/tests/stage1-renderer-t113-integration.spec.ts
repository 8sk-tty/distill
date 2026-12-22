// T1.13 integration checkpoint: the whole renderer with the REAL blocks, UI parts, readiness, data and
// layout. Everything is observed on the bare e2e page (apps/playground e2e.html); nothing here edits
// product code. Screenshots go to <worktree>/.devflow/evidence (gitignored).
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  e2eUrl,
  manifest,
  manifestSampleUrl,
  MODES,
  unsupportedChartUrl,
  WIDTHS,
} from "../fixtures/samples.ts";

const EVIDENCE = join(import.meta.dirname, "../../.devflow/evidence");
mkdirSync(EVIDENCE, { recursive: true });

interface Probe {
  ready: boolean;
  errors: number;
  events: { kind: string; blockId?: string; diagnostics?: { code: string }[] }[];
}

const probe = (page: Page) =>
  page.evaluate(() => (window as unknown as { __distill: Probe }).__distill);
const frames = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );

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
async function open(
  page: Page,
  sample: string,
  width: number,
  options: Parameters<typeof e2eUrl>[1] = {},
) {
  await page.setViewportSize({ width, height: 900 });
  // a sample with a `paging: "cursor"` dataset gets the cursor fixture (manifestSampleUrl)
  await page.goto(manifestSampleUrl(sample, { ...options, width }));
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
    // Since fix round 2 the 100k-row table scrolls inside its block at every tier, so pages stay short.
    // Guard kept for a page taller than Chromium can capture: the evidence is then the top 2400 px.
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
  [
    ...new Set(
      events
        .filter((e) => e.kind === "diagnostics")
        .flatMap((e) => (e.diagnostics ?? []).map((d) => d.code)),
    ),
  ].sort();
const diagnosticsEvents = (events: Probe["events"]) =>
  events.filter((e) => e.kind === "diagnostics");

/** Every block's settle status, in document order. */
const blockStatuses = (page: Page) =>
  page.locator("[data-distill-root] [data-distill-block]").evaluateAll((els) =>
    els.map((el) => ({
      id: el.getAttribute("data-distill-block") ?? "",
      status: el.getAttribute("data-distill-status") ?? "",
    })),
  );

/** `kind:blockId` of every local fallback on the page, sorted. */
const fallbacksOf = async (page: Page) =>
  (
    await page
      .locator("[data-fallback]")
      .evaluateAll((els) =>
        els.map((e) => `${e.getAttribute("data-fallback")}:${e.getAttribute("data-block-id")}`),
      )
  ).sort();

const blockIds = async (page: Page) => (await blockStatuses(page)).map((b) => b.id);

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

          const overflow = await page.evaluate(() => ({
            scroll: document.documentElement.scrollWidth,
            client: document.documentElement.clientWidth,
          }));
          expect(
            overflow.scroll,
            `page scrollWidth ${overflow.scroll} > clientWidth ${overflow.client}`,
          ).toBeLessThanOrEqual(overflow.client);

          // A clean sample emits nothing: no diagnostics event at all, and no render event.
          const events = (await probe(page)).events;
          expect(
            events.filter((e) => e.kind === "diagnostics"),
            `events: ${JSON.stringify(events)}`,
          ).toEqual([]);
          expect(events.filter((e) => e.kind === "render")).toEqual([]);

          const statuses = await blockStatuses(page);
          expect(statuses.length).toBeGreaterThan(0);
          for (const s of statuses)
            expect(["success", "empty"], `block ${s.id} is ${s.status}`).toContain(s.status);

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
// What each sample must show (block ids are read from samples/compat/*.json). `fallbacks` is the exact
// sorted list of `kind:blockId`; `blocks` are ids that must be mounted (the siblings that survive).
const COMPAT: Record<string, { fallbacks: string[]; blocks: string[]; noBlocks?: boolean }> = {
  "unknown-block": { fallbacks: ["invalid:future"], blocks: ["before", "after"] },
  "unknown-root": { fallbacks: ["invalid:root"], blocks: [], noBlocks: true },
  "unknown-dataset-type": { fallbacks: ["invalid:uses-sql"], blocks: ["uses-m"] },
  "unknown-chart-type": { fallbacks: ["invalid:radar"], blocks: ["after"] },
  "unknown-keys": { fallbacks: [], blocks: ["c"] },
  "min-renderer-too-new": { fallbacks: [], blocks: ["a"] },
};

test.describe("(b) compat samples render tolerantly", () => {
  test("every manifest compat sample has an expectation", () => {
    expect(Object.keys(COMPAT).sort()).toEqual(Object.keys(manifest.compat).sort());
  });

  for (const [name, entry] of Object.entries(manifest.compat)) {
    for (const width of [390, 1280]) {
      test(`${name} / ${width}`, async ({ page }) => {
        const consoleErrors = watchConsole(page);
        await open(page, `compat/${name}`, width);
        await waitReady(page);
        const p = await probe(page);
        const want = COMPAT[name]!;

        await expect(root(page)).toBeVisible();
        const banner = page.locator('[data-distill-root] [data-tone="warning"]');
        // The e2e page passes no rendererVersion, so the parser runs with this package's VERSION (below 9.0.0)
        // and `min-renderer-too-new` (minRenderer 9.0.0) is too new for it: the banner IS shown and the
        // codes are exactly the manifest's `parserWithVersion` (`renderer_too_old`). The manifest's own
        // `rendererVersion` (0.1.0) is the version its parser test runs with; the page's VERSION is also below 9.0.0, so the
        // same case applies. Every other sample has no minRenderer: no banner, the manifest's `parser` codes.
        let expected: string[];
        if (name === "min-renderer-too-new") {
          await expect(banner).toHaveCount(1);
          expected = [...(entry.parserWithVersion ?? [])].sort();
          expect(expected).toEqual(["renderer_too_old"]);
          await expect(page.locator("[data-distill-root] [data-distill-block=a]")).toHaveCount(1);
        } else {
          await expect(banner).toHaveCount(0);
          expected = [...entry.parser].sort();
        }
        expect(codesOf(p.events), `events: ${JSON.stringify(p.events)}`).toEqual(expected);
        expect(diagnosticsEvents(p.events)).toHaveLength(1);
        expect(p.events.filter((e) => e.kind === "render" || e.kind === "fatal")).toEqual([]);
        expect(p.errors).toBe(0);

        // Bad nodes show a LOCAL fallback, their siblings still render.
        expect(await fallbacksOf(page)).toEqual(want.fallbacks);
        const ids = await blockIds(page);
        for (const id of want.blocks) expect(ids, `block ${id} is mounted`).toContain(id);
        if (want.noBlocks) expect(ids).toEqual([]);
        else expect(ids).toContain("root");

        expect(consoleErrors).toEqual([]);
        await shot(page, `t113-compat-${name}-${width}.png`);
      });
    }
  }
});

// ---------------------------------------------------------------------------------------------
// (c) reserved samples and the slides prop
// ---------------------------------------------------------------------------------------------
// `unsupported` fallbacks are tolerated by design and do not register for readiness, so errors stay 0.
const RESERVED: Record<string, { fallbacks: string[]; blocks: string[] }> = {
  "url-dataset": { fallbacks: ["unsupported:remote"], blocks: ["after"] },
  "segmented-switch": { fallbacks: [], blocks: ["seg"] },
};

test.describe("(c) reserved capabilities", () => {
  test("every manifest reserved sample has an expectation", () => {
    expect(Object.keys(RESERVED).sort()).toEqual(Object.keys(manifest.reserved).sort());
  });

  for (const [name, entry] of Object.entries(manifest.reserved)) {
    test(`reserved/${name}`, async ({ page }) => {
      const consoleErrors = watchConsole(page);
      await open(page, `reserved/${name}`, 1280);
      await waitReady(page);
      const p = await probe(page);
      const want = RESERVED[name]!;
      expect(codesOf(p.events)).toEqual([...entry.renderer].sort());
      expect(diagnosticsEvents(p.events)).toHaveLength(1);
      expect(await fallbacksOf(page)).toEqual(want.fallbacks);
      const ids = await blockIds(page);
      for (const id of want.blocks) expect(ids, `block ${id} is mounted`).toContain(id);
      expect(p.errors).toBe(0);
      expect(consoleErrors).toEqual([]);
    });
  }
  // pie / donut are drawn since M3 (`clean/pie-chart`): an unsupported chart type is that sample served as scatter
  // (fixtures/samples.ts `unsupportedChartUrl`), so it is not a manifest entry.
  test("an unsupported chartType (clean/pie-chart served as scatter)", async ({ page }) => {
    const consoleErrors = watchConsole(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(await unsupportedChartUrl(page, { width: 1280 }));
    await waitReady(page);
    const p = await probe(page);
    expect(codesOf(p.events)).toEqual(["unsupported_chart_type"]);
    expect(diagnosticsEvents(p.events)).toHaveLength(1);
    expect(await fallbacksOf(page)).toEqual(["unsupported:pie"]);
    expect(await blockIds(page)).toContain("after");
    expect(p.errors).toBe(0);
    expect(consoleErrors).toEqual([]);
  });
  test("props/mode-slides", async ({ page }) => {
    const entry = manifest.props["mode-slides"]!;
    const consoleErrors = watchConsole(page);
    await open(page, entry.sample, 1280, { mode: entry.mode });
    await waitReady(page);
    const p = await probe(page);
    expect(codesOf(p.events)).toEqual([...entry.renderer].sort());
    expect(diagnosticsEvents(p.events)).toHaveLength(0);
    await expect(root(page)).toHaveAttribute("data-distill-mode", "slides");
    await expect(root(page)).toHaveAttribute("data-distill-errors", "0");
    expect(consoleErrors).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// (d) A4: the report flow in a box as wide as the content area of an A4 page
// ---------------------------------------------------------------------------------------------
test.describe("(d) A4 content width", () => {
  // geometry.ts: CONTENT_WIDTH_PX = floor(186 * 96 / 25.4) = 702 (A4 minus margins), so 702 IS the A4
  // content width. e2e does not import react sources, so the number is repeated here.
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
        return {
          name,
          tag: el.tagName.toLowerCase(),
          left: b.left,
          right: b.right,
          width: b.width,
        };
      };
      const blocks = [...r.querySelectorAll("[data-distill-block]")].map(describe);
      const graphics = [...r.querySelectorAll("svg, canvas")].map((el) => ({
        ...describe(el),
        inBlock: el.closest("[data-distill-block]")?.getAttribute("data-distill-block") ?? "",
        decorative: el.getBoundingClientRect().width < 40,
      }));
      // Card chrome: a block element or a section whose content is wider than its own box. The card
      // is the section inside the block's content area (the block's own child div), not a direct child.
      const cards = [...r.querySelectorAll("[data-distill-block] > div > section")];
      const chrome = [...r.querySelectorAll("[data-distill-block]"), ...cards]
        .map((el) => ({
          ...describe(el),
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
        }))
        .filter((x) => x.scrollWidth > x.clientWidth + 0.5);
      return {
        root: { left: rr.left, right: rr.right, width: rr.width },
        blocks,
        graphics,
        cardCount: cards.length,
        chrome,
        doc: {
          scroll: document.documentElement.scrollWidth,
          client: document.documentElement.clientWidth,
        },
      };
    });

    console.log(
      `[T1.13 d] root: left=${m.root.left} right=${m.root.right} width=${m.root.width}; viewport ${A4}; document scrollWidth=${m.doc.scroll} clientWidth=${m.doc.client}`,
    );
    for (const b of m.blocks)
      console.log(
        `[T1.13 d] block ${b.name}: width=${b.width.toFixed(2)} right=${b.right.toFixed(2)} (available ${m.root.width}, root right ${m.root.right})`,
      );
    for (const g of m.graphics) {
      console.log(
        `[T1.13 d] ${g.tag} in ${g.inBlock || "-"}: width=${g.width.toFixed(2)} right=${g.right.toFixed(2)} decorative=${g.decorative}`,
      );
    }
    for (const c of m.chrome)
      console.log(
        `[T1.13 d] chrome overflow: ${c.name} scrollWidth=${c.scrollWidth} clientWidth=${c.clientWidth}`,
      );
    await shot(page, "t113-a4-702.png");

    // The card selector must match something, or the card half of the chrome check passes vacuously.
    expect(
      m.cardCount,
      "no card section found by [data-distill-block] > div > section",
    ).toBeGreaterThan(0);

    const tolerance = 0.5;
    const outside = [...m.blocks, ...m.graphics].filter(
      (x) => x.right > m.root.right + tolerance || x.left < m.root.left - tolerance,
    );
    const problems = [
      ...outside.map(
        (x) =>
          `${x.tag} ${x.name}: right ${x.right.toFixed(2)} > root right ${m.root.right.toFixed(2)} (width ${x.width.toFixed(2)}, available ${m.root.width})`,
      ),
      ...m.chrome.map(
        (c) => `chrome ${c.name}: scrollWidth ${c.scrollWidth} > clientWidth ${c.clientWidth}`,
      ),
      ...(m.doc.scroll > m.doc.client
        ? [`document scrollWidth ${m.doc.scroll} > clientWidth ${m.doc.client}`]
        : []),
    ];
    expect(problems, problems.join("\n")).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});

// target=print (tier print): charts get FIXED sizes (PRINT_CHART: full 702 x 300, half 343 x 240), as wide as
// their block. The Card drops its horizontal border and padding in a print tree (T2.2), so each chart starts at
// its block's edge and fits. Two tests in a serial group: the first one is the readiness test (the print target
// is ready and settled, no console error) and takes the measurements; the second one holds ONLY the geometry
// expectations, so a readiness or crash problem fails the first test.
test.describe.serial("(d) A4 702 target=print", () => {
  const A4 = 702;
  const CHARTS = ["sales-chart", "mrr-chart", "tokyo", "osaka"];
  interface Box {
    left: number;
    right: number;
    width: number;
  }
  interface PrintMeasure {
    root: Box;
    doc: { scroll: number; client: number };
    charts: {
      id: string;
      block: Box;
      svg: Box | undefined;
      card: { scrollWidth: number; clientWidth: number } | undefined;
    }[];
  }
  let measured: PrintMeasure | undefined;

  test("print target is ready and settled", async ({ page }) => {
    const consoleErrors = watchConsole(page);
    await open(page, "clean/monthly-report", A4, { mode: "report", target: "print" });
    await waitReady(page);
    await expect(root(page)).toHaveAttribute("data-distill-errors", "0");
    await expect(root(page)).toHaveAttribute("data-distill-tier", "print");

    const events = (await probe(page)).events;
    expect(events.filter((e) => e.kind === "render")).toEqual([]);
    const statuses = await blockStatuses(page);
    expect(statuses.length).toBeGreaterThan(0);
    for (const s of statuses)
      expect(["success", "empty"], `block ${s.id} is ${s.status}`).toContain(s.status);
    expect(consoleErrors).toEqual([]);

    measured = await page.evaluate((ids) => {
      const box = (el: Element) => {
        const b = el.getBoundingClientRect();
        return { left: b.left, right: b.right, width: b.width };
      };
      const charts = ids.map((id) => {
        const block = document.querySelector(`[data-distill-block="${id}"]`) as HTMLElement;
        // the chart svg is the widest svg in the block (the legend / icons are small)
        const svg = [...block.querySelectorAll("svg")].sort(
          (a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width,
        )[0];
        const card = block.querySelector("section") as HTMLElement | null;
        return {
          id,
          block: box(block),
          svg: svg ? box(svg) : undefined,
          card: card ? { scrollWidth: card.scrollWidth, clientWidth: card.clientWidth } : undefined,
        };
      });
      return {
        root: box(document.querySelector("[data-distill-root]") as HTMLElement),
        doc: {
          scroll: document.documentElement.scrollWidth,
          client: document.documentElement.clientWidth,
        },
        charts,
      };
    }, CHARTS);

    console.log(
      `[T1.13 d-print] root left=${measured.root.left} right=${measured.root.right} width=${measured.root.width}; document scrollWidth=${measured.doc.scroll} clientWidth=${measured.doc.client} (diff ${measured.doc.scroll - measured.doc.client})`,
    );
    for (const c of measured.charts) {
      console.log(
        `[T1.13 d-print] ${c.id}: block ${c.block.left.toFixed(2)}..${c.block.right.toFixed(2)} (width ${c.block.width.toFixed(2)}); ` +
          `svg ${c.svg ? `${c.svg.left.toFixed(2)}..${c.svg.right.toFixed(2)} (width ${c.svg.width.toFixed(2)})` : "none"}; ` +
          `card scrollWidth=${c.card?.scrollWidth} clientWidth=${c.card?.clientWidth}`,
      );
    }
    await shot(page, "t113-a4-print-702.png");
  });

  test(
    "A4 702 target=print: a full and a half chart fit inside their blocks",
    {
      annotation: {
        type: "T2.2",
        description: "A4 chart overflow: Card chrome vs fixed print chart size",
      },
    },
    () => {
      const m = measured;
      expect(m, "the readiness test above takes the measurements").toBeDefined();
      if (!m) return;
      const problems = [
        ...(m.doc.scroll > m.doc.client
          ? [`document scrollWidth ${m.doc.scroll} > clientWidth ${m.doc.client}`]
          : []),
        ...m.charts.flatMap((c) => [
          ...(c.svg && c.svg.right > c.block.right + 0.5
            ? [
                `${c.id}: svg right ${c.svg.right.toFixed(2)} > block right ${c.block.right.toFixed(2)} (svg width ${c.svg.width.toFixed(2)}, block width ${c.block.width.toFixed(2)})`,
              ]
            : []),
          ...(c.card && c.card.scrollWidth > c.card.clientWidth
            ? [
                `${c.id}: Card section scrollWidth ${c.card.scrollWidth} > clientWidth ${c.card.clientWidth}`,
              ]
            : []),
        ]),
      ];
      expect(problems, problems.join("\n")).toEqual([]);
    },
  );
});

// ---------------------------------------------------------------------------------------------
// (i) interactions keep readiness
// ---------------------------------------------------------------------------------------------
test.describe("interactions keep readiness", () => {
  for (const width of [1280, 390]) {
    test(`monthly-report at ${width}: the region switch and the table sort keep ready true / errors 0`, async ({
      page,
    }) => {
      test.setTimeout(60_000);
      const consoleErrors = watchConsole(page);
      await open(page, "clean/monthly-report", width);
      const r = root(page);
      await waitReady(page);
      await expect(r).toHaveAttribute("data-distill-errors", "0");

      // 1) the region switch -> 大阪 (tabs at wide, a select at narrow)
      if (width >= 640) await page.getByRole("tab", { name: "大阪" }).click();
      else await page.getByRole("combobox").first().selectOption({ label: "大阪" });
      await expect(r).toHaveAttribute("data-distill-ready", "true", { timeout: 8_000 });
      await expect(r).toHaveAttribute("data-distill-errors", "0");

      // 2) the sort header of the orders table: 金額 becomes ascending
      const header = page.getByRole("columnheader", { name: /金額/ }).first();
      await header.scrollIntoViewIfNeeded();
      const control = header.locator("button");
      await ((await control.count()) > 0 ? control.first() : header).click();
      await expect(header).toHaveAttribute("aria-sort", "ascending");
      await expect(r).toHaveAttribute("data-distill-ready", "true", { timeout: 8_000 });
      await expect(r).toHaveAttribute("data-distill-errors", "0");
      await frames(page);

      for (const s of await blockStatuses(page))
        expect(s.status, `block ${s.id} is ${s.status}`).toBe("success");
      const events = (await probe(page)).events;
      expect(events.filter((e) => e.kind === "render")).toEqual([]);
      expect(consoleErrors).toEqual([]);
    });
  }
});
