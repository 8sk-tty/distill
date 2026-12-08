// T1.1 renderer composition (worker w-renderer-core). Everything here is observable with the
// neighbours (blocks / UI / readiness / data / layout) still stubs: no real table rows, chart
// drawing or Tabs styling is asserted.
//
// Not provable on the current e2e page (tagged [needs fixture], see .devflow/report.md):
//   - R1 in the browser: a parent re-render with a fresh inline `blocks` / `resolvers` identity
//   - a throwing / async custom block (error boundary recovery, async registration)
//   - a document with hidden blocks (R3), a missing resolver, counting `onReady` calls
import { expect, test, type Page } from "@playwright/test";
import { e2eUrl, manifest, MODES } from "../fixtures/samples.ts";

interface Probe {
  ready: boolean;
  errors: number;
  events: { kind: string; diagnostics?: { code: string }[] }[];
}

async function settled(page: Page): Promise<Probe> {
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
  // let any late effect (StrictMode runs effects twice) land before counting
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  return page.evaluate(() => (window as unknown as { __distill: Probe }).__distill);
}

/** A ready_timeout belongs to readiness and depends on the neighbours' stubs; it is not a static diagnostic. */
const withoutTimeouts = (events: Probe["events"]) =>
  events.filter((e) => !(e.kind === "diagnostics" && e.diagnostics?.every((d) => d.code === "ready_timeout")));

const codes = (e: Probe["events"][number] | undefined) => [...new Set((e?.diagnostics ?? []).map((d) => d.code))].sort();

test.describe("R2: static diagnostics are ONE event per sample (StrictMode safe)", () => {
  for (const [name, entry] of Object.entries(manifest.reserved)) {
    test(`reserved/${name}`, async ({ page }) => {
      await page.goto(e2eUrl(`reserved/${name}`));
      const events = withoutTimeouts((await settled(page)).events);
      expect(events).toHaveLength(1);
      expect(events[0]?.kind).toBe("diagnostics");
      expect(codes(events[0])).toEqual([...entry.renderer].sort());
    });
  }
  for (const [name, entry] of Object.entries(manifest.props)) {
    test(`props/${name}`, async ({ page }) => {
      await page.goto(e2eUrl(entry.sample, { mode: entry.mode }));
      const events = withoutTimeouts((await settled(page)).events);
      expect(events).toHaveLength(1);
      expect(codes(events[0])).toEqual([...entry.renderer].sort());
    });
  }
  for (const [name, entry] of Object.entries(manifest.compat)) {
    test(`compat/${name}`, async ({ page }) => {
      await page.goto(e2eUrl(`compat/${name}`));
      const events = withoutTimeouts((await settled(page)).events);
      // parser codes, plus renderer_too_old when the sample sets rendererVersion (the page runs VERSION 0.0.0)
      const expected = [...entry.parser, ...(entry.rendererVersion ? (entry.parserWithVersion ?? []) : [])].sort();
      if (expected.length === 0) {
        expect(events).toHaveLength(0);
      } else {
        expect(events).toHaveLength(1);
        expect(events[0]?.kind).toBe("diagnostics");
        expect(codes(events[0])).toEqual(expected);
      }
    });
  }
  test("report mode: the combined list is one event too", async ({ page }) => {
    await page.goto(e2eUrl("reserved/pie-chart", { mode: "report" }));
    const events = withoutTimeouts((await settled(page)).events);
    expect(events).toHaveLength(1);
    expect(codes(events[0])).toEqual(["unsupported_chart_type"]);
  });
  test("clean samples without charts or ref tables emit nothing", async ({ page }) => {
    await page.goto(e2eUrl("clean/kpi-dashboard"));
    expect(withoutTimeouts((await settled(page)).events)).toHaveLength(0);
  });
});

test.describe("fallbacks and the version banner", () => {
  test("minRenderer too new: a banner above the document, the document still renders", async ({ page }) => {
    await page.goto(e2eUrl("compat/min-renderer-too-new"));
    await settled(page);
    const banner = page.locator("[data-distill-root] [role=status]");
    await expect(banner).toHaveCount(1);
    await expect(banner).toContainText("9.0.0");
    await expect(page.locator("[data-distill-block=a]")).toHaveCount(1);
    // the banner comes before the first block in the document order
    const bannerFirst = await page.evaluate(() => {
      const b = document.querySelector("[role=status]");
      const a = document.querySelector("[data-distill-block]");
      return !!b && !!a && !!(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(bannerFirst).toBe(true);
  });

  test("an unknown block: one fallback for it, its siblings still render", async ({ page }) => {
    await page.goto(e2eUrl("compat/unknown-block"));
    await settled(page);
    await expect(page.locator('[data-fallback="invalid"]')).toHaveCount(1);
    await expect(page.locator("[data-distill-block=before]")).toHaveCount(1);
    await expect(page.locator("[data-distill-block=after]")).toHaveCount(1);
  });

  test("an unknown root: exactly ONE fallback for the whole document", async ({ page }) => {
    await page.goto(e2eUrl("compat/unknown-root"));
    await settled(page);
    await expect(page.locator("[data-fallback]")).toHaveCount(1);
    await expect(page.locator('[data-fallback="invalid"]')).toHaveCount(1);
    await expect(page.locator("[data-distill-block]")).toHaveCount(0);
  });

  test("a reserved chartType: that block falls back as unsupported, the sibling renders", async ({ page }) => {
    await page.goto(e2eUrl("reserved/pie-chart"));
    await settled(page);
    await expect(page.locator('[data-fallback="unsupported"]')).toHaveCount(1);
    await expect(page.locator("[data-distill-block=after]")).toHaveCount(1);
    await expect(page.locator("[data-distill-block=pie]")).toHaveCount(0);
  });

  test("a url dataset: the table falls back as unsupported, the sibling renders", async ({ page }) => {
    await page.goto(e2eUrl("reserved/url-dataset"));
    await settled(page);
    await expect(page.locator('[data-fallback="unsupported"]')).toHaveCount(1);
    await expect(page.locator("[data-distill-block=after]")).toHaveCount(1);
  });

  test("filters and segmented are warnings only: nothing falls back", async ({ page }) => {
    for (const name of ["filters", "segmented-switch"]) {
      await page.goto(e2eUrl(`reserved/${name}`));
      await settled(page);
      await expect(page.locator("[data-fallback]")).toHaveCount(0);
    }
  });
});

test.describe("root element", () => {
  for (const mode of MODES) {
    test(`data attributes and container-type (${mode})`, async ({ page }) => {
      await page.goto(e2eUrl("clean/kpi-dashboard", { mode, theme: "shadcn" }));
      await settled(page);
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
    await settled(page);
    await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-mode", "report");
  });
  test('target="print": tier print and no container-type', async ({ page }) => {
    await page.goto(e2eUrl("clean/kpi-dashboard", { target: "print" }));
    await settled(page);
    const root = page.locator("[data-distill-root]");
    await expect(root).toHaveAttribute("data-distill-target", "print");
    await expect(root).toHaveAttribute("data-distill-tier", "print");
    expect(await root.evaluate((el) => getComputedStyle(el).containerType)).toBe("normal");
  });
  test("the offscreen print copy is not mounted while nothing prints", async ({ page }) => {
    await page.goto(e2eUrl("clean/kpi-dashboard"));
    await settled(page);
    await expect(page.locator("[data-distill-print-copy]")).toHaveCount(0);
  });
});

test.describe("data-distill-status mirror", () => {
  test("a non-async block goes pending → success", async ({ page }) => {
    await page.goto(e2eUrl("clean/kpi-dashboard"));
    await settled(page);
    await expect(page.locator("[data-distill-block=kpi]")).toHaveAttribute("data-distill-status", "success");
    await expect(page.locator("[data-distill-block=q3-note]")).toHaveAttribute("data-distill-status", "success");
  });
});
