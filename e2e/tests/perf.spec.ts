// T2.5 / acceptance map 5: the inline 5 MB document (50 000 rows) must load and become ready.
//
// Two parts:
//  1. ALWAYS runs: load the 50 000-row fixture, reach data-distill-ready="true" within a generous timeout (30 s) with
//     errors 0 and the table rendered, and print the numbers (fixture bytes, interval, docAt, ready - docAt, load
//     average, browser version). It asserts no time budget.
//  2. Opt-in with E2E_PERF=1: the provisional 3 s budget on the median of 3 runs after one uncounted warm-up
//     (docs/roadmap.md and the design doc call the 3 s target provisional). It is sensitive to machine load and to the
//     other specs' workers, so it must be run as its own invocation:
//       E2E_PERF=1 PLAYGROUND_PORT=<port> pnpm --filter distill-e2e exec playwright test --project=chromium tests/perf.spec.ts --workers=1
//
// Fixture: perfDocument(50_000) from e2e/fixtures/data.ts, one inline dataset `big` (7 columns) shown by one table.
// "A 5 MB document" and "a 50 000-row inline table" are the same document, so there is one fixture here.
// The JSON is built in node on first use and served to the page through page.route (`docUrl` on /e2e.html), so the
// page does not build 50 000 rows itself.
//
// Interval: from navigation start (performance.now() origin in the page) to the first moment a [data-distill-root]
// has data-distill-ready="true" (a MutationObserver in the page records performance.now() as probe.readyAttrAt).
// It includes: the HTML, the module graph from the Vite dev server (a warm-up run populates its transform cache first),
// the fetch and JSON.parse of the 5 MB document (probe.docAt), the schema validation, the render under StrictMode,
// and the fonts + two frames gate. The numbers are therefore Vite DEV mode with StrictMode, not a production build.
// `ready - docAt` is the part the product owns (validation + render + gate).
import os from "node:os";
import { expect, type Page, test } from "@playwright/test";
import { perfDocument } from "../fixtures/data.ts";

const ROWS = 50_000;
const BUDGET_MS = 3_000; // acceptance map 5: provisional, not weakened here
const RUNS = 3;
const READY_TIMEOUT_MS = 30_000;
const DOC_PATH = "/__perf/doc.json";
const OPT_IN = process.env.E2E_PERF === "1";

let cached: { body: string; bytes: number } | undefined;
function fixture(): { body: string; bytes: number } {
  if (!cached) {
    const body = JSON.stringify(perfDocument(ROWS));
    cached = { body, bytes: Buffer.byteLength(body) };
  }
  return cached;
}

type Run = { readyMs: number; docMs: number; load: number };
const runs: Run[] = [];

const median = (xs: number[]): number =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? Number.NaN;
const round = (x: number): number => Math.round(x * 10) / 10;

test.describe.configure({ mode: "serial" });

test.describe("50 000-row inline table (a 5 MB document)", () => {
  test.setTimeout(180_000);

  async function once(page: Page): Promise<Run> {
    const { body } = fixture();
    await page.route(`**${DOC_PATH}`, (route) =>
      route.fulfill({ contentType: "application/json", body }),
    );
    await page.goto(`/e2e.html?${new URLSearchParams({ docUrl: DOC_PATH })}`);
    await expect(page.locator("[data-distill-root]")).toHaveAttribute(
      "data-distill-ready",
      "true",
      { timeout: READY_TIMEOUT_MS },
    );
    const probe = await page.evaluate(() => {
      const p = (
        window as unknown as {
          __distill: { readyAttrAt: number | null; docAt: number | null; errors: number };
        }
      ).__distill;
      return { ready: p.readyAttrAt, doc: p.docAt, errors: p.errors };
    });
    expect(probe.errors).toBe(0);
    expect(probe.ready).not.toBeNull();
    // the table is really there: 50 001 rows announced
    await expect(page.locator("[data-distill-table-scroller] table").first()).toHaveAttribute(
      "aria-rowcount",
      String(ROWS + 1),
    );
    return {
      readyMs: probe.ready ?? Number.NaN,
      docMs: probe.doc ?? Number.NaN,
      load: os.loadavg()[0] ?? Number.NaN,
    };
  }

  test("fixture: size and rows", () => {
    const { bytes } = fixture();
    expect(bytes).toBeGreaterThan(5_000_000);
    expect(bytes).toBeLessThan(6_500_000);
    console.log(
      `PERF fixture perfDocument(${ROWS}): ${bytes} bytes of JSON, ${ROWS} rows x 7 columns`,
    );
  });

  test("always: the 50 000-row document reaches ready with no errors and a rendered table", async ({
    page,
    browser,
    browserName,
  }) => {
    const r = await once(page);
    console.log(
      `PERF always: ready=${round(r.readyMs)} ms, docAt=${round(r.docMs)} ms, ready-docAt=${round(r.readyMs - r.docMs)} ms, ` +
        `load avg ${os.loadavg().map(round).join("/")}, ${browserName} ${browser.version()} (no budget asserted here; E2E_PERF=1 asserts ${BUDGET_MS} ms)`,
    );
    await expect(page.locator("[data-distill-table-scroller] tbody tr").first()).toBeVisible();
  });

  test.describe("E2E_PERF=1: the provisional 3 s budget (run as its own invocation, --workers=1)", () => {
    test.skip(!OPT_IN, "set E2E_PERF=1 and run tests/perf.spec.ts alone with --workers=1");

    test("warm-up (not counted)", async ({ page }) => {
      const r = await once(page);
      console.log(`PERF warm-up ready=${round(r.readyMs)} ms (not counted)`);
    });

    for (let i = 1; i <= RUNS; i++) {
      test(`run ${i} of ${RUNS}`, async ({ page, browserName, browser }) => {
        const r = await once(page);
        runs.push(r);
        console.log(
          `PERF run ${i}: ready=${round(r.readyMs)} ms (docAt ${round(r.docMs)} ms, ready-docAt ${round(r.readyMs - r.docMs)} ms) load1=${round(r.load)} browser=${browserName} ${browser.version()}`,
        );
      });
    }

    test(`median is within ${BUDGET_MS} ms`, () => {
      expect(runs).toHaveLength(RUNS);
      const m = median(runs.map((r) => r.readyMs));
      const cpus = os.cpus();
      console.log(
        `PERF median=${round(m)} ms of [${runs.map((r) => round(r.readyMs)).join(", ")}] budget=${BUDGET_MS} ms -> ${m <= BUDGET_MS ? "PASS" : "FAIL"}; ` +
          `machine=${cpus[0]?.model} x${cpus.length}, ${Math.round(os.totalmem() / 2 ** 30)} GiB, load avg ${os.loadavg().map(round).join("/")}`,
      );
      expect(m).toBeLessThanOrEqual(BUDGET_MS);
    });
  });
});
