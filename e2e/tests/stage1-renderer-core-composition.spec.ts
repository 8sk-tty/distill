// T1.1 renderer composition (worker w-renderer-core). Everything here is observable with the
// neighbours (blocks / UI / readiness / data / layout) still stubs: no real table rows, chart
// drawing or Tabs styling is asserted.
//
// Not provable on the current e2e page (tagged [needs fixture], see .devflow/report.md):
//   - R1 in the browser: a parent re-render with a fresh inline `blocks` / `resolvers` identity
//   - a throwing / async custom block (error boundary recovery, async registration)
//   - a document with hidden blocks (R3), a missing resolver, counting `onReady` calls
import { expect, test, type Page } from "@playwright/test";
import {
  e2eUrl,
  manifest,
  manifestSampleUrl,
  MODES,
  type PageOptions,
  unsupportedChartUrl,
} from "../fixtures/samples.ts";

interface Probe {
  ready: boolean;
  errors: number;
  events: { kind: string; diagnostics?: { code: string }[] }[];
}

const frames = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );

/**
 * Mount gate, NOT the ready attribute: static diagnostics are emitted by a mount effect and have
 * nothing to do with readiness (with real readiness and stub charts, ready only appears after the
 * 10 s timeout). Waits until something rendered, then two animation frames.
 */
async function mounted(page: Page): Promise<Probe> {
  await page
    .locator("[data-distill-root] :is([data-distill-block], [data-fallback])")
    .first()
    .waitFor();
  await frames(page);
  return probe(page);
}

const probe = (page: Page) =>
  page.evaluate(() => (window as unknown as { __distill: Probe }).__distill);

/** Waits until exactly `n` non-timeout events exist, lets two frames pass, and checks the count held. */
async function eventsSettledAt(page: Page, n: number): Promise<Probe["events"]> {
  await mounted(page);
  const count = async () => withoutTimeouts((await probe(page)).events).length;
  if (n > 0) await expect.poll(count).toBe(n);
  await frames(page);
  expect(await count()).toBe(n); // StrictMode runs effects twice: it must not have doubled
  return withoutTimeouts((await probe(page)).events);
}

/** A ready_timeout belongs to readiness and depends on the neighbours' stubs; it is not a static diagnostic. */
const withoutTimeouts = (events: Probe["events"]) =>
  events.filter(
    (e) => !(e.kind === "diagnostics" && e.diagnostics?.every((d) => d.code === "ready_timeout")),
  );

const codes = (e: Probe["events"][number] | undefined) =>
  [...new Set((e?.diagnostics ?? []).map((d) => d.code))].sort();

test.describe("R2: static diagnostics are ONE event per sample (StrictMode safe)", () => {
  for (const [name, entry] of Object.entries(manifest.reserved)) {
    test(`reserved/${name}`, async ({ page }) => {
      await page.goto(e2eUrl(`reserved/${name}`));
      const events = await eventsSettledAt(page, 1);
      expect(events[0]?.kind).toBe("diagnostics");
      expect(codes(events[0])).toEqual([...entry.renderer].sort());
    });
  }
  for (const [name, entry] of Object.entries(manifest.props)) {
    test(`props/${name}`, async ({ page }) => {
      // the entry's start state goes in as the URL params url-props.ts reads
      const state = entry.state as Pick<PageOptions, "hiddenSeries" | "openSections"> | undefined;
      await page.goto(
        manifestSampleUrl(entry.sample, {
          mode: entry.mode,
          hiddenSeries: state?.hiddenSeries,
          openSections: state?.openSections,
        }),
      );
      // An entry with no renderer codes emits no diagnostics event at all.
      const events = await eventsSettledAt(page, entry.renderer.length > 0 ? 1 : 0);
      expect(codes(events[0])).toEqual([...entry.renderer].sort());
    });
  }
  for (const [name, entry] of Object.entries(manifest.compat)) {
    test(`compat/${name}`, async ({ page }) => {
      await page.goto(e2eUrl(`compat/${name}`));
      // parser codes, plus renderer_too_old when the sample sets rendererVersion (the page runs this package's VERSION, below 9.0.0)
      const expected = [
        ...entry.parser,
        ...(entry.rendererVersion ? (entry.parserWithVersion ?? []) : []),
      ].sort();
      const events = await eventsSettledAt(page, expected.length === 0 ? 0 : 1);
      if (expected.length > 0) {
        expect(events[0]?.kind).toBe("diagnostics");
        expect(codes(events[0])).toEqual(expected);
      }
    });
  }
  // pie / donut are drawn since M3, so an unsupported chart type is `clean/pie-chart` served as scatter
  // (fixtures/samples.ts `unsupportedChartUrl`); it is not a manifest `reserved` entry any more.
  test("an unsupported chartType (clean/pie-chart served as scatter): one event", async ({
    page,
  }) => {
    await page.goto(await unsupportedChartUrl(page));
    const events = await eventsSettledAt(page, 1);
    expect(events[0]?.kind).toBe("diagnostics");
    expect(codes(events[0])).toEqual(["unsupported_chart_type"]);
  });
  test("report mode: the combined list is one event too", async ({ page }) => {
    await page.goto(await unsupportedChartUrl(page, { mode: "report" }));
    const events = await eventsSettledAt(page, 1);
    expect(codes(events[0])).toEqual(["unsupported_chart_type"]);
  });
  test("a clean sample without charts or ref tables emits nothing", async ({ page }) => {
    await page.goto(e2eUrl("clean/kpi-dashboard"));
    await eventsSettledAt(page, 0);
  });
});

test.describe("fallbacks and the version banner", () => {
  test("minRenderer too new: a banner above the document, the document still renders", async ({
    page,
  }) => {
    await page.goto(e2eUrl("compat/min-renderer-too-new"));
    await mounted(page);
    const banner = page.locator('[data-distill-root] [data-tone="warning"]');
    await expect(banner).toHaveCount(1);
    await expect(banner).toContainText("9.0.0");
    await expect(page.locator("[data-distill-block=a]")).toHaveCount(1);
    // the banner comes before the first block in the document order
    const bannerFirst = await page.evaluate(() => {
      const b = document.querySelector('[data-tone="warning"]');
      const a = document.querySelector("[data-distill-block]");
      return !!b && !!a && !!(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(bannerFirst).toBe(true);
  });

  test("an unknown block: one fallback for it, its siblings still render", async ({ page }) => {
    await page.goto(e2eUrl("compat/unknown-block"));
    await mounted(page);
    await expect(page.locator('[data-fallback="invalid"]')).toHaveCount(1);
    await expect(page.locator("[data-distill-block=before]")).toHaveCount(1);
    await expect(page.locator("[data-distill-block=after]")).toHaveCount(1);
  });

  test("an unknown root: exactly ONE fallback for the whole document", async ({ page }) => {
    await page.goto(e2eUrl("compat/unknown-root"));
    await mounted(page);
    await expect(page.locator("[data-fallback]")).toHaveCount(1);
    await expect(page.locator('[data-fallback="invalid"]')).toHaveCount(1);
    await expect(page.locator("[data-distill-block]")).toHaveCount(0);
  });

  test("an unsupported chartType (clean/pie-chart served as scatter): that block falls back, the sibling renders", async ({
    page,
  }) => {
    await page.goto(await unsupportedChartUrl(page));
    await mounted(page);
    await expect(page.locator('[data-fallback="unsupported"]')).toHaveCount(1);
    await expect(page.locator("[data-distill-block=after]")).toHaveCount(1);
    await expect(page.locator("[data-distill-block=pie]")).toHaveCount(0);
  });

  test("a url dataset: the table falls back as unsupported, the sibling renders", async ({
    page,
  }) => {
    await page.goto(e2eUrl("reserved/url-dataset"));
    await mounted(page);
    await expect(page.locator('[data-fallback="unsupported"]')).toHaveCount(1);
    await expect(page.locator("[data-distill-block=after]")).toHaveCount(1);
  });

  test("filters and segmented are warnings only: nothing falls back", async ({ page }) => {
    for (const name of ["clean/filters", "reserved/segmented-switch"]) {
      await page.goto(e2eUrl(name));
      await mounted(page);
      await expect(page.locator("[data-fallback]")).toHaveCount(0);
    }
  });
});

test.describe("root element", () => {
  for (const mode of MODES) {
    test(`data attributes and container-type (${mode})`, async ({ page }) => {
      await page.goto(e2eUrl("clean/kpi-dashboard", { mode, theme: "shadcn" }));
      await mounted(page);
      const root = page.locator("[data-distill-root]");
      await expect(root).toHaveAttribute("data-distill-mode", mode);
      await expect(root).toHaveAttribute("data-distill-target", "screen");
      await expect(root).toHaveAttribute("data-ds-theme", "shadcn");
      await expect(root).toHaveClass(/\bds-root\b/);
      expect(await root.evaluate((el) => getComputedStyle(el).containerType)).toBe("inline-size");
    });
  }
  test('mode "slides" is rendered as report', async ({ page }) => {
    await page.goto(e2eUrl("clean/kpi-dashboard", { mode: "slides" }));
    await mounted(page);
    await expect(page.locator("[data-distill-root]")).toHaveAttribute(
      "data-distill-mode",
      "report",
    );
  });
  test('target="print": tier print and no container-type', async ({ page }) => {
    await page.goto(e2eUrl("clean/kpi-dashboard", { target: "print" }));
    await mounted(page);
    const root = page.locator("[data-distill-root]");
    await expect(root).toHaveAttribute("data-distill-target", "print");
    await expect(root).toHaveAttribute("data-distill-tier", "print");
    expect(await root.evaluate((el) => getComputedStyle(el).containerType)).toBe("normal");
  });
  test("the offscreen print copy is not mounted while nothing prints", async ({ page }) => {
    await page.goto(e2eUrl("clean/kpi-dashboard"));
    await mounted(page);
    await expect(page.locator("[data-distill-print-copy]")).toHaveCount(0);
  });
});

test.describe("data-distill-status mirror", () => {
  test("a non-async block goes pending → success", async ({ page }) => {
    await page.goto(e2eUrl("clean/kpi-dashboard"));
    await mounted(page);
    await expect(page.locator("[data-distill-block=kpi]")).toHaveAttribute(
      "data-distill-status",
      "success",
    );
    // Blocks that are mounted with the stub AND the real switch (which candidate shows differs): a grid and a kpi grid.
    await expect(page.locator("[data-distill-block=root]")).toHaveAttribute(
      "data-distill-status",
      "success",
    );
  });
});
