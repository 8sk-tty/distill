// T2.4 compatibility acceptance: compat samples, reserved samples and the Playground (strict vs tolerant,
// malformed JSON). Samples and the diagnostics codes come from samples/manifest.json; what each sample
// must SHOW (which blocks fall back, which siblings survive) is spelled out below, because the manifest
// only lists codes.
//
// Rendering is observed on the bare e2e page (apps/playground e2e.html): `window.__distill.events` holds
// the diagnostics the renderer reported, `[data-fallback]` marks a local fallback block. The Playground
// part uses its own test ids (apps/playground/src/App.tsx, diagnostics.tsx). The props-level strict
// diagnostic path (`...props.<key>`) is NOT asserted: another PR changes it.
import { expect, test, type Page } from "@playwright/test";
import { e2eUrl, manifest, unsupportedChartUrl } from "../fixtures/samples.ts";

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
const root = (page: Page) => page.locator("[data-distill-root]");

/** Collects console errors and uncaught page errors from before the first navigation. */
function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

async function open(page: Page, sample: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(e2eUrl(sample, { width }));
  await expect(root(page)).toHaveAttribute("data-distill-ready", "true");
  await frames(page);
}

/** Sorted, de-duplicated diagnostics codes of every diagnostics event the renderer reported. */
const codesOf = (events: Probe["events"]) =>
  [
    ...new Set(
      events
        .filter((e) => e.kind === "diagnostics")
        .flatMap((e) => (e.diagnostics ?? []).map((d) => d.code)),
    ),
  ].sort();

/** `kind:blockId` of every local fallback on the page, sorted. */
const fallbacksOf = async (page: Page) =>
  (
    await page
      .locator("[data-fallback]")
      .evaluateAll((els) =>
        els.map((e) => `${e.getAttribute("data-fallback")}:${e.getAttribute("data-block-id")}`),
      )
  ).sort();

/** Ids of every mounted block, in document order. */
const blockIds = (page: Page) =>
  page
    .locator("[data-distill-root] [data-distill-block]")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-distill-block") ?? ""));

// ---------------------------------------------------------------------------------------------
// compat samples
// ---------------------------------------------------------------------------------------------
// `fallbacks`: exact sorted `kind:blockId` list (a local fallback replaces only the bad block).
// `survivors`: sibling blocks that must still be mounted. `wholeDocument`: the root itself is invalid.
const COMPAT: Record<
  string,
  { fallbacks: string[]; survivors: string[]; wholeDocument?: boolean }
> = {
  "unknown-block": { fallbacks: ["invalid:future"], survivors: ["before", "after"] },
  "unknown-root": { fallbacks: ["invalid:root"], survivors: [], wholeDocument: true },
  "unknown-dataset-type": { fallbacks: ["invalid:uses-sql"], survivors: ["uses-m"] },
  "unknown-chart-type": { fallbacks: ["invalid:radar"], survivors: ["after"] },
  "unknown-keys": { fallbacks: [], survivors: ["c"] },
  "min-renderer-too-new": { fallbacks: [], survivors: ["a"] },
};

test.describe("compat samples", () => {
  test("every manifest compat sample has an expectation here", () => {
    expect(Object.keys(COMPAT).sort()).toEqual(Object.keys(manifest.compat).sort());
  });

  for (const [name, entry] of Object.entries(manifest.compat)) {
    test(`compat/${name}`, async ({ page }) => {
      const consoleErrors = watchConsole(page);
      await open(page, `compat/${name}`, 1280);
      const want = COMPAT[name]!;
      const p = await probe(page);

      // Never a crash: the root is mounted and visible, and nothing threw.
      await expect(root(page)).toBeVisible();
      expect(p.events.filter((e) => e.kind === "fatal" || e.kind === "render")).toEqual([]);

      // The diagnostics codes are the manifest's. The e2e page passes no rendererVersion, so the parser
      // runs with this package's own VERSION; `min-renderer-too-new` (minRenderer 9.0.0) is then too new
      // and reports `parserWithVersion`.
      expect(codesOf(p.events), `events: ${JSON.stringify(p.events)}`).toEqual(
        [...(entry.parserWithVersion ?? entry.parser)].sort(),
      );

      // Version banner: shown only for `min-renderer-too-new`, and the document still renders under it.
      const banner = page.locator('[data-distill-root] [data-tone="warning"]');
      await expect(banner).toHaveCount(name === "min-renderer-too-new" ? 1 : 0);

      // Bad nodes become local fallbacks; their siblings still render.
      expect(await fallbacksOf(page)).toEqual(want.fallbacks);
      const ids = await blockIds(page);
      for (const id of want.survivors) expect(ids, `block ${id} is mounted`).toContain(id);
      if (want.wholeDocument) {
        // Unknown root: one whole-document fallback instead of any block.
        expect(ids).toEqual([]);
        await expect(page.locator('[data-fallback][data-block-id="root"]')).toBeVisible();
      } else {
        expect(ids).toContain("root");
      }

      expect(consoleErrors).toEqual([]);
    });
  }
});

// ---------------------------------------------------------------------------------------------
// reserved samples
// ---------------------------------------------------------------------------------------------
// Reserved capabilities are parsed but not implemented: the renderer reports the manifest's `renderer`
// codes, shows a block-level fallback only where a block cannot be drawn, and keeps rendering the rest.
const RESERVED: Record<string, { fallbacks: string[]; survivors: string[] }> = {
  "url-dataset": { fallbacks: ["unsupported:remote"], survivors: ["after"] },
  "segmented-switch": { fallbacks: [], survivors: ["seg"] },
};

test.describe("reserved samples", () => {
  test("every manifest reserved sample has an expectation here", () => {
    expect(Object.keys(RESERVED).sort()).toEqual(Object.keys(manifest.reserved).sort());
  });

  for (const [name, entry] of Object.entries(manifest.reserved)) {
    test(`reserved/${name}`, async ({ page }) => {
      const consoleErrors = watchConsole(page);
      await open(page, `reserved/${name}`, 1280);
      const want = RESERVED[name]!;
      const p = await probe(page);

      // One diagnostics event with exactly the manifest's renderer codes (read from the events, not the DOM).
      expect(codesOf(p.events), `events: ${JSON.stringify(p.events)}`).toEqual(
        [...entry.renderer].sort(),
      );
      expect(p.events.filter((e) => e.kind === "diagnostics")).toHaveLength(1);
      expect(p.events.filter((e) => e.kind === "fatal" || e.kind === "render")).toEqual([]);

      // Unsupported is tolerated by design: it is not a block error, and the rest of the page renders.
      expect(p.errors).toBe(0);
      await expect(root(page)).toBeVisible();
      expect(await fallbacksOf(page)).toEqual(want.fallbacks);
      const ids = await blockIds(page);
      for (const id of want.survivors) expect(ids, `block ${id} is mounted`).toContain(id);

      expect(consoleErrors).toEqual([]);
    });
  }

  // pie / donut are drawn since M3 (`clean/pie-chart`), so an unsupported chart type is `clean/pie-chart` served with
  // chartType "scatter" (fixtures/samples.ts `unsupportedChartUrl`). It is not a manifest entry: no codes to read from there.
  test("an unsupported chartType (clean/pie-chart served as scatter) falls back and keeps the sibling", async ({
    page,
  }) => {
    const consoleErrors = watchConsole(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(await unsupportedChartUrl(page, { width: 1280 }));
    await expect(root(page)).toHaveAttribute("data-distill-ready", "true");
    await frames(page);
    const p = await probe(page);

    expect(codesOf(p.events), `events: ${JSON.stringify(p.events)}`).toEqual([
      "unsupported_chart_type",
    ]);
    expect(p.events.filter((e) => e.kind === "diagnostics")).toHaveLength(1);
    expect(p.events.filter((e) => e.kind === "fatal" || e.kind === "render")).toEqual([]);
    expect(p.errors).toBe(0);
    await expect(root(page)).toBeVisible();
    expect(await fallbacksOf(page)).toEqual(["unsupported:pie"]);
    expect(await blockIds(page)).toContain("after");
    expect(consoleErrors).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// Playground (apps/playground/index.html)
// ---------------------------------------------------------------------------------------------
const everySample = [
  ...Object.keys(manifest.clean).map((n) => `clean/${n}`),
  ...Object.keys(manifest.compat).map((n) => `compat/${n}`),
  ...Object.keys(manifest.reserved).map((n) => `reserved/${n}`),
];

test.describe("Playground", () => {
  for (const sample of everySample) {
    test(`loads ${sample}`, async ({ page }) => {
      const consoleErrors = watchConsole(page);
      await page.goto(`/?sample=${sample}`);
      await expect(page.getByTestId("sample-picker")).toHaveValue(sample);
      const text = await page.getByTestId("json-editor").inputValue();
      expect(() => JSON.parse(text)).not.toThrow();
      await expect(page.getByTestId("parse-error")).toHaveCount(0);
      await expect(page.getByTestId("preview")).toBeVisible();
      // The preview renders the document (a mounted renderer root, even for a compat / reserved sample).
      await expect(page.getByTestId("preview").locator("[data-distill-root]")).toBeVisible();
      expect(consoleErrors).toEqual([]);
    });
  }

  test("malformed JSON shows the location (line and column) of the error", async ({ page }) => {
    await page.goto("/?sample=clean/kpi-dashboard");
    // A missing comma between two members: the parser stops at the start of the second member (line 3, column 3).
    await page.getByTestId("json-editor").fill('{\n  "version": "1"\n  "meta": {}\n}');
    const error = page.getByTestId("parse-error").first();
    await expect(error).toBeVisible();
    await expect(error).toContainText(/line \d+, column \d+/);
    await expect(error).toContainText("line 3, column 3");
    // Schema validation is skipped while the JSON is malformed, and the page does not crash.
    await expect(page.getByTestId("schema-diagnostic")).toHaveCount(0);
    await expect(page.getByTestId("preview")).toBeVisible();
  });

  test("strict vs tolerant changes the severity of the compat/unknown-keys diagnostics", async ({
    page,
  }) => {
    // Only the count and severity are asserted, never the path text (the props-level path is changing).
    const items = page.getByTestId("schema-diagnostic");
    const severities = () =>
      items.evaluateAll((els) =>
        [...new Set(els.map((el) => el.getAttribute("data-severity")))].sort(),
      );

    await page.goto("/?sample=compat/unknown-keys");
    await expect(page.getByTestId("strict-toggle")).not.toBeChecked();
    await expect(items.first()).toBeVisible();
    const tolerant = await items.count();
    expect(tolerant).toBeGreaterThan(0);
    await expect.poll(severities).toEqual(["warning"]);

    await page.getByTestId("strict-toggle").check();
    await expect.poll(severities).toEqual(["error"]);
    const strict = await items.count();
    expect(strict).toBeGreaterThan(0);

    // Strict reports each unknown key at the same object path as tolerant (d18028d / 728a4a3):
    // the same number of diagnostics, only the severity changes.
    expect(strict, `tolerant ${tolerant} vs strict ${strict}`).toBe(tolerant);

    // Strict does not stop the preview from rendering, and toggling back restores the tolerant result.
    await expect(page.getByTestId("preview").locator("[data-distill-root]")).toBeVisible();
    await page.getByTestId("strict-toggle").uncheck();
    await expect.poll(() => items.count()).toBe(tolerant);
    await expect.poll(severities).toEqual(["warning"]);
  });
});
