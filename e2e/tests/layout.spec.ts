// L5 layout e2e: the nested layout containers and the responsive overrides, measured in real Chromium.
// Behaviour under test: docs/adr/0002-schema-v1.md, B (override precedence) and D (containers).
// Page breaks, the cover and page numbers are in pages.spec.ts.
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";
import { e2eUrl, MODES, SAMPLES_DIR, WIDTHS } from "../fixtures/samples.ts";

const ROOT = "[data-distill-root]";
/** The grid gap, and the gap of a `stack` with the default `gap: "md"`. */
const GAP = 16;
const TIERS = { 390: "narrow", 768: "medium", 1280: "wide" } as const;
const DOC_PATH = "/__layout-doc.json";

const sample = (name: string) =>
  JSON.parse(readFileSync(path.join(SAMPLES_DIR, `clean/${name}.json`), "utf8"));

interface Probe {
  readyLog: string[];
  resolverCalls: { sourceKey: string; aborted: boolean }[];
}

const probe = (page: Page) =>
  page.evaluate(() => {
    const { readyLog, resolverCalls } = (window as unknown as { __distill: Probe }).__distill;
    return { readyLog: [...readyLog], resolverCalls: [...resolverCalls] };
  });

const expectReady = (page: Page) =>
  expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");

async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expectReady(page);
}

/** Serves `doc` to the e2e page (`docUrl`), which also makes the page record its readiness history. */
async function gotoDoc(page: Page, doc: unknown, params: Record<string, string> = {}) {
  await page.route(`**${DOC_PATH}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(doc) }),
  );
  await page.goto(`/e2e.html?${new URLSearchParams({ docUrl: DOC_PATH, ...params })}`);
}

async function openDoc(page: Page, doc: unknown, params: Record<string, string> = {}) {
  await gotoDoc(page, doc, params);
  await expectReady(page);
}

interface Box {
  id: string;
  /** The nearest block around this one, `null` for the root block. */
  parent: string | null;
  /** Content width of that block, or of the renderer root for the root block. */
  available: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Every block element, in DOM order. */
const boxes = (page: Page): Promise<Box[]> =>
  page.locator("[data-distill-block]").evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      const parent = element.parentElement?.closest("[data-distill-block]") ?? null;
      const container = parent ?? element.closest("[data-distill-root]")!;
      const style = getComputedStyle(container);
      const available =
        container.getBoundingClientRect().width -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight) -
        Number.parseFloat(style.borderLeftWidth) -
        Number.parseFloat(style.borderRightWidth);
      return {
        id: element.getAttribute("data-distill-block")!,
        parent: parent?.getAttribute("data-distill-block") ?? null,
        available,
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
      };
    }),
  );

const byId = (all: Box[], id: string): Box => {
  const box = all.find((b) => b.id === id);
  expect(box, `block ${id} is on the page`).toBeDefined();
  return box!;
};

const childrenOf = (all: Box[], id: string) => all.filter((b) => b.parent === id);

/** Width of a cell that spans `span` of the 12 columns of a dashboard grid `available` px wide. */
const spanWidth = (available: number, span: number) =>
  ((available - 11 * GAP) / 12) * span + (span - 1) * GAP;

function expectWidth(box: Box, expected: number): void {
  expect
    .soft(Math.abs(box.width - expected), `width of ${box.id}: ${box.width}, expected ${expected}`)
    .toBeLessThanOrEqual(1);
}

function expectSameRow(left: Box, right: Box): void {
  expect(Math.abs(left.y - right.y), `${left.id} and ${right.id} share a top`).toBeLessThan(1);
  expect(right.x, `${right.id} is right of ${left.id}`).toBeGreaterThan(left.x + left.width - 1);
}

/** One column: each box starts below the end of the one before it, in this order. */
function expectColumn(column: Box[]): void {
  for (let i = 1; i < column.length; i++) {
    const above = column[i - 1]!;
    const below = column[i]!;
    expect(below.y, `${below.id} is below ${above.id}`).toBeGreaterThanOrEqual(
      above.y + above.height - 1,
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------
// A. nested-layout.json: grid / switch / stack / section, six levels deep
// ---------------------------------------------------------------------------------------------------------------

interface JsonBlock {
  id: string;
  children?: JsonBlock[];
}
const idsOf = (block: JsonBlock): string[] => [block.id, ...(block.children ?? []).flatMap(idsOf)];
const NESTED_IDS = idsOf(sample("nested-layout").root);

/**
 * The blocks that share a row with one sibling above the narrow tier: two charts in a horizontal
 * stack and two `colSpan: 6` charts in a grid. Every other block fills its container.
 */
const PAIRED = new Set(["revenue-by-month", "cost-by-month", "orders-by-month", "margin-by-month"]);
/** A page break renders nothing on a dashboard, and its tabs show the first candidate only. */
const NOT_ON_A_DASHBOARD = new Set(["before-outlook", "outlook-upside"]);

test.describe("nested layout", () => {
  test.use({ viewport: { width: 1400, height: 900 } });

  for (const mode of MODES) {
    for (const width of WIDTHS) {
      test(`${mode} at ${width}px: every block renders at the width of the span table`, async ({
        page,
      }) => {
        await open(page, e2eUrl("clean/nested-layout", { mode, width }));
        const tier = TIERS[width as keyof typeof TIERS];
        await expect(page.locator(ROOT)).toHaveAttribute("data-distill-tier", tier);
        await expect(page.locator(ROOT)).toHaveAttribute("data-distill-errors", "0");
        await expect(page.locator("[data-fallback]")).toHaveCount(0);

        const all = await boxes(page);
        const expected = NESTED_IDS.filter(
          (id) => mode !== "dashboard" || !NOT_ON_A_DASHBOARD.has(id),
        );
        expect(all.map((b) => b.id).sort()).toEqual([...expected].sort());
        for (const box of all) {
          const paired = PAIRED.has(box.id) && tier !== "narrow";
          expectWidth(box, paired ? (box.available - GAP) / 2 : box.available);
        }
      });
    }

    test(`${mode}: a horizontal stack is a row at 1280px and a column at 390px`, async ({
      page,
    }) => {
      await open(page, e2eUrl("clean/nested-layout", { mode, width: 1280 }));
      const wide = await boxes(page);
      expectSameRow(byId(wide, "revenue-by-month"), byId(wide, "cost-by-month"));

      await open(page, e2eUrl("clean/nested-layout", { mode, width: 390 }));
      const narrow = await boxes(page);
      expectColumn([byId(narrow, "revenue-by-month"), byId(narrow, "cost-by-month")]);
    });

    test(`${mode}: section headings are numbered by depth and tagged h2 to h4`, async ({
      page,
    }) => {
      await open(page, e2eUrl("clean/nested-layout", { mode, width: 1280 }));
      const headings = await page.locator("section[data-ds-section-level]").evaluateAll((all) =>
        all.map((section) => {
          const heading = section.firstElementChild!;
          return [
            section.closest("[data-distill-block]")!.getAttribute("data-distill-block"),
            heading.tagName.toLowerCase(),
            heading.textContent,
          ];
        }),
      );
      expect(headings).toEqual([
        ["performance", "h2", "1 Performance review"],
        ["revenue", "h3", "1.1 Revenue"],
        ["regions", "h4", "1.1.1 By region"],
        ["operations", "h3", "1.2 Operations"],
        ["details", "h4", "1.2.1 Details"],
        // `numbered: false`: no number, and its child counts under the nearest numbered section.
        ["asides", "h3", "Asides"],
        ["risks", "h4", "1.3 Risks"],
        ["outlook", "h3", "1.4 Outlook"],
        ["appendix", "h2", "2 Appendix"],
      ]);
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------
// C. Responsive overrides
// ---------------------------------------------------------------------------------------------------------------

const note = (id: string, layout?: object) => ({
  id,
  type: "markdown",
  ...(layout ? { layout } : {}),
  props: { content: `Note ${id}.` },
});

const doc = (children: object[], datasets: object = {}) => ({
  version: "1",
  meta: { title: "Layout test", locale: "en-US", currency: "USD", timezone: "Asia/Tokyo" },
  datasets,
  root: { id: "root", type: "grid", children },
});

/** Every override field, with values that differ from what the tier does on its own. */
const OVERRIDES = doc([
  note("a", { colSpan: 12, medium: { colSpan: 4 }, narrow: { colSpan: 6 } }),
  note("b", { colSpan: 12, medium: { colSpan: 8 }, narrow: { colSpan: 6 } }),
  note("c", { medium: { order: 2 }, narrow: { order: 2 } }),
  note("d", { medium: { order: 1 }, narrow: { order: 1 } }),
  note("e", { medium: { hidden: true } }),
  note("f", { narrow: { hidden: true } }),
]);

const rootOrder = (all: Box[]) => childrenOf(all, "root").map((b) => b.id);

test.describe("responsive overrides", () => {
  test.use({ viewport: { width: 1400, height: 900 } });

  test("narrow-overrides at 390px: narrow colSpan, order and hidden apply", async ({ page }) => {
    await open(page, e2eUrl("clean/narrow-overrides", { width: 390 }));
    const all = await boxes(page);
    expect(rootOrder(all)).toEqual([
      "headline",
      "shown-first",
      "shown-second",
      "monthly-table",
      "side-by-side",
      "closing",
    ]);
    // `wide-only` and both children of `extras` are hidden, so the section goes too, heading included.
    for (const id of ["wide-only", "extras", "extra-a", "extra-b"])
      await expect(page.locator(`[data-distill-block="${id}"]`)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /Extras for wide screens/ })).toHaveCount(0);
    const column = childrenOf(all, "root");
    expectColumn(column);
    for (const box of column) expectWidth(box, box.available);
    expectColumn(childrenOf(all, "side-by-side"));
  });

  test("narrow-overrides at 768px: the narrow overrides do not apply", async ({ page }) => {
    await open(page, e2eUrl("clean/narrow-overrides", { width: 768 }));
    const all = await boxes(page);
    expect(rootOrder(all)).toEqual([
      "headline",
      "shown-second",
      "shown-first",
      "wide-only",
      "monthly-table",
      "side-by-side",
      "extras",
      "closing",
    ]);
    expectSameRow(byId(all, "shown-second"), byId(all, "shown-first"));
    for (const id of ["shown-second", "shown-first", "wide-only"]) {
      const box = byId(all, id);
      expectWidth(box, spanWidth(box.available, 6));
    }
    const table = byId(all, "monthly-table");
    expectWidth(table, table.available);
  });

  for (const { width, order, spans } of [
    { width: 390, order: ["a", "b", "d", "c", "e"], spans: { a: 6, b: 6, c: 12, d: 12, e: 12 } },
    { width: 768, order: ["a", "b", "d", "c", "f"], spans: { a: 4, b: 8, c: 12, d: 12, f: 12 } },
    {
      width: 1280,
      order: ["a", "b", "c", "d", "e", "f"],
      spans: { a: 12, b: 12, c: 12, d: 12, e: 12, f: 12 },
    },
  ]) {
    test(`colSpan, order and hidden overrides at ${width}px`, async ({ page }) => {
      await openDoc(page, OVERRIDES, { width: String(width) });
      const all = await boxes(page);
      expect(rootOrder(all)).toEqual(order);
      for (const [id, span] of Object.entries(spans)) {
        const box = byId(all, id);
        expectWidth(box, spanWidth(box.available, span));
      }
      if (width < 1280) expectSameRow(byId(all, "a"), byId(all, "b"));
    });
  }

  test("print ignores the narrow and medium overrides", async ({ page }) => {
    for (const width of ["390", "768"]) {
      await openDoc(page, OVERRIDES, { target: "print", width });
      const all = await boxes(page);
      expect(rootOrder(all)).toEqual(["a", "b", "c", "d", "e", "f"]);
      for (const box of childrenOf(all, "root")) expectWidth(box, box.available);
    }
  });

  test("print of narrow-overrides keeps document order, halves and hidden blocks", async ({
    page,
  }) => {
    await open(page, e2eUrl("clean/narrow-overrides", { target: "print", width: 390 }));
    const all = await boxes(page);
    expect(rootOrder(all)).toEqual([
      "headline",
      "shown-second",
      "shown-first",
      "wide-only",
      "monthly-table",
      "side-by-side",
      "extras",
      "closing",
    ]);
    expectSameRow(byId(all, "shown-second"), byId(all, "shown-first"));
    for (const id of ["shown-second", "shown-first", "wide-only"]) {
      const box = byId(all, id);
      expectWidth(box, (box.available - GAP) / 2);
    }
    for (const id of ["extra-a", "extra-b"]) byId(all, id);
  });

  test("Ctrl+P from a 390px screen prints the blocks that screen hides", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await open(page, e2eUrl("clean/narrow-overrides"));
    await expect(page.locator('[data-distill-block="wide-only"]')).toHaveCount(0);
    const text = parsePdf(await page.pdf({ preferCSSPageSize: true, printBackground: true }))
      .map((p) => p.text)
      .join("\n");
    expect(text).toContain("This note is hidden on narrow screens.");
    expect(text).toContain("Extras for wide screens");
    expect(text).toContain("Extra A");
  });

  // On screen only: a printed dashboard follows `layout.report`.
  for (const [mode, order] of [
    ["dashboard", ["fixed", "m2", "m3", "m1"]],
    ["report", ["fixed", "m3", "m1", "m2"]],
  ] as const) {
    test(`the ${mode} order override applies`, async ({ page }) => {
      await openDoc(
        page,
        doc([
          note("fixed"),
          note("m1", { dashboard: { order: 3 }, report: { order: 2 } }),
          note("m2", { dashboard: { order: 1 }, report: { order: 3 } }),
          note("m3", { dashboard: { order: 2 }, report: { order: 1 } }),
        ]),
        { mode, width: "1280" },
      );
      const all = await boxes(page);
      expect(rootOrder(all)).toEqual(order);
      expectColumn(childrenOf(all, "root"));
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------
// C. Readiness and hidden blocks
// ---------------------------------------------------------------------------------------------------------------

const HIDDEN_REF = doc(
  [
    note("always"),
    {
      id: "wide-table",
      type: "table",
      dataset: "later",
      layout: { narrow: { hidden: true } },
      props: { columns: ["name"] },
    },
  ],
  {
    later: {
      type: "ref",
      sourceKey: "later",
      columns: [{ key: "name", label: "Name", type: "string" }],
    },
  },
);
/** A resolver that does not answer within the test. */
const NEVER_MS = "600000";

test.describe("readiness and hidden blocks", () => {
  test("a block hidden at this tier is not counted", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    // Ready although the table's resolver never answers.
    await openDoc(page, HIDDEN_REF, { delay: NEVER_MS });
    await expect(page.locator('[data-distill-block="wide-table"]')).toHaveCount(0);
    // The first render is "wide" until the box is measured, so a request may start; it is dropped.
    expect((await probe(page)).resolverCalls.filter((call) => !call.aborted)).toEqual([]);
  });

  test("the same block, shown, holds readiness back", async ({ page }) => {
    // The control of the test above: at this width the request stays open and the page never gets ready.
    await page.setViewportSize({ width: 1280, height: 900 });
    await gotoDoc(page, HIDDEN_REF, { delay: NEVER_MS });
    await expect(page.locator('[data-distill-block="always"]')).toHaveAttribute(
      "data-distill-status",
      "success",
    );
    await expect
      .poll(async () => (await probe(page)).resolverCalls.some((call) => !call.aborted))
      .toBe(true);
    await expect(page.locator('[data-distill-block="wide-table"]')).toHaveAttribute(
      "data-distill-status",
      "pending",
    );
    await expect(page.locator(ROOT)).not.toHaveAttribute("data-distill-ready");
  });

  /** Resizes, then waits until readiness was withdrawn and given again at the new tier. */
  async function resizeToTier(page: Page, width: number, tier: string): Promise<void> {
    const before = (await probe(page)).readyLog.length;
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator(ROOT)).toHaveAttribute("data-distill-tier", tier);
    await expect
      .poll(async () => {
        const since = (await probe(page)).readyLog.slice(before);
        return [since[0], since.at(-1)];
      })
      .toEqual(["absent", "true"]);
  }

  test("crossing a tier boundary starts a new readiness generation", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openDoc(page, sample("narrow-overrides"));
    await expect(page.locator(ROOT)).toHaveAttribute("data-distill-tier", "wide");

    await resizeToTier(page, 768, "medium");
    await resizeToTier(page, 390, "narrow");
    await expect(page.locator('[data-distill-block="wide-only"]')).toHaveCount(0);
    await resizeToTier(page, 1280, "wide");
    await expect(page.locator('[data-distill-block="wide-only"]')).toHaveCount(1);
  });

  test("a block that appears on a tier change is waited for", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    // Slow enough that the single read below cannot arrive after the data of a too-early "ready".
    await openDoc(page, HIDDEN_REF, { delay: "2000" });
    await resizeToTier(page, 1280, "wide");
    // Ready again means the table that just appeared has its data. Read once: a retrying assertion would
    // wait for the data and pass even if readiness had come back too early.
    const table = page.locator('[data-distill-block="wide-table"]');
    expect(await table.getAttribute("data-distill-status")).toBe("success");
  });
});
