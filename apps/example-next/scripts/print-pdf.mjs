// Automated PDF (design ch.7). Not part of the library (ADR 0001): this app drives a browser.
// One run produces the PRINT COPY through both print paths and writes two PDFs:
//   1. direct path: GET /print (mode="report" target="print"), wait for ready, assert, page.pdf()  -> --out
//   2. button path: GET / with window.print stubbed, click the print button, wait for the copy,
//      assert, page.pdf() while the run is open, then check the run ends                           -> <out>-button.pdf
// Exit code 1 (with "FAILED: <assertion>") when an assertion fails or a page reports errors.
//
//   pnpm --filter distill-example-next build
//   pnpm --filter distill-example-next start --port 3000
//   pnpm --filter distill-example-next pdf --url http://localhost:3000 --out report.pdf
//   (run from the repo root or from apps/example-next: ./report.pdf lands there and is gitignored by both .gitignore files)
//
// Options: --url <base URL> (default http://localhost:3000), --out <file> (default .next/pdf/report.pdf,
// gitignored; a relative --out resolves against the directory pnpm was run from, INIT_CWD, else the cwd),
// --timeout <ms> (default 120000). Chromium only. Install once with:
//   pnpm --filter distill-example-next exec playwright install chromium
//
// The PDF is checked at two levels: DOM assertions on the print tree before page.pdf(), and a page
// count taken from the PDF bytes (the print copy must be far longer than the plain screen print).
// The PDF text itself is not extracted (no PDF library, no new dependency).
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";

const { values } = parseArgs({
  options: { url: { type: "string" }, out: { type: "string" }, timeout: { type: "string" } },
});
const base = (values.url ?? "http://localhost:3000").replace(/\/+$/, "");
const out = values.out
  ? resolve(process.env.INIT_CWD ?? process.cwd(), values.out)
  : resolve(".next/pdf/report.pdf");
const outButton = `${out.slice(0, out.length - extname(out).length)}-button.pdf`;
const timeout = Number(values.timeout ?? 120_000);

// page.pdf options (T2.6 reuses them). print.css declares `@page distill-a4 { size: 210mm 297mm; margin: 12mm }`;
// preferCSSPageSize makes the PDF use it, as the browser print does (A4, 12mm margins, 186mm content width).
// `format` is the fallback when the CSS page size is absent. Observed: with the CSS present both give the
// same page count; only the MediaBox differs (594.96 x 841.92 pt with preferCSSPageSize, the exact 210 x 297 mm).
const PDF_OPTIONS = { format: "A4", preferCSSPageSize: true, printBackground: true };

// samples/clean/monthly-report.json block "orders-table": print.maxRows 500; the `orders` resolver
// (src/app/distill-view.tsx) has 1200 rows, so 700 are omitted ("他 700 件" in ja-JP).
const TABLE = '[data-distill-block="orders-table"]';
const SHOWN_ROWS = 500;
const OMITTED_ROWS = 700;
const OMITTED_NOTE = /他\s*700\s*件/;
// The print copy must be longer than this multiple of the plain screen print's page count.
const PAGE_RATIO = 2;

const READY = '[data-distill-root][data-distill-ready="true"]';
// The direct root has data-distill-root and target="print" but not data-distill-print-copy (that marks the
// button path's copy only); the copy inside the portal carries data-distill-print-copy and no data-distill-root.
const DIRECT_TREE = '[data-distill-root][data-distill-target="print"]';
const BUTTON_COPY = "[data-distill-print-portal] [data-distill-print-copy]";

class AssertionError extends Error {}
function check(name, ok, detail = "") {
  if (!ok) throw new AssertionError(`${name}${detail ? ` (${detail})` : ""}`);
}

/** Leaf page objects of a Chromium PDF (`/Type /Page`, not `/Type /Pages`). */
const pageCount = (pdf) =>
  (pdf.toString("latin1").match(/\/Type\s*\/Page(?![A-Za-z])/g) ?? []).length;

async function checkPrintTree(page, scope, label) {
  const tree = await page.evaluate(
    ({ scope: rootSelector, table }) => {
      const root = document.querySelector(rootSelector);
      const block = root?.querySelector(table);
      return {
        found: !!root,
        ready: root?.getAttribute("data-distill-ready") ?? null,
        errors: root?.getAttribute("data-distill-errors") ?? null,
        native: !!block?.querySelector("table"),
        rows: block?.querySelectorAll("tbody tr").length ?? 0,
        text: block?.textContent ?? "",
      };
    },
    { scope, table: TABLE },
  );
  check(`${label}: print tree present`, tree.found, scope);
  check(`${label}: print tree ready`, tree.ready === "true", `data-distill-ready=${tree.ready}`);
  check(`${label}: no block errors`, tree.errors === "0", `data-distill-errors=${tree.errors}`);
  check(`${label}: orders-table is a native <table>`, tree.native);
  check(
    `${label}: orders-table has ${SHOWN_ROWS} body rows`,
    tree.rows === SHOWN_ROWS,
    `got ${tree.rows}`,
  );
  check(
    `${label}: omitted-rows note for ${OMITTED_ROWS} rows`,
    OMITTED_NOTE.test(tree.text),
    `block text ends "${tree.text.slice(-30)}"`,
  );
}

async function directPdf(browser) {
  const page = await browser.newPage({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  await page.goto(`${base}/print`, { waitUntil: "domcontentloaded", timeout });
  await page.waitForSelector(READY, { state: "attached", timeout });
  await checkPrintTree(page, DIRECT_TREE, "direct");
  check(
    "direct: html[data-distill-printing] is set",
    await page.evaluate(() => document.documentElement.hasAttribute("data-distill-printing")),
  );
  const pdf = await page.pdf(PDF_OPTIONS);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, pdf);
  await page.close();
  return pdf;
}

async function buttonPdf(browser) {
  const page = await browser.newPage({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  await page.addInitScript(() => {
    // window.print is recorded, never opened (no dialog).
    window.__printCalls = 0;
    window.print = () => {
      window.__printCalls += 1;
    };
    // Safeguard: a focus / visibilitychange after the return-gate grace period (500 ms) would end the run
    // before page.pdf() captures. Headless Chromium fires neither (observed), but swallow them anyway.
    // Capture phase on window sees every element's focus, so only stop events aimed at the window itself.
    window.addEventListener(
      "focus",
      (e) => e.target === window && e.stopImmediatePropagation(),
      true,
    );
    document.addEventListener(
      "visibilitychange",
      (e) => e.target === document && e.stopImmediatePropagation(),
      true,
    );
  });
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout });
  await page.waitForSelector(READY, { state: "attached", timeout });
  await page.getByTestId("print-button").click();
  await page
    .waitForFunction(() => window.__printCalls > 0, undefined, { timeout })
    .catch(() => check("button: window.print was called", false));
  check(
    "button: html[data-distill-printing] is set",
    await page.evaluate(() => document.documentElement.hasAttribute("data-distill-printing")),
  );
  check(
    "button: print button is disabled during the run",
    await page.getByTestId("print-button").isDisabled(),
  );
  await checkPrintTree(page, BUTTON_COPY, "button");

  // Chromium fires beforeprint / afterprint around page.pdf() itself. beforeprint is ignored while the
  // marker is held (no second print tree); afterprint ends the run, after the PDF was laid out.
  const pdf = await page.pdf(PDF_OPTIONS);
  const gone = () =>
    page.waitForFunction(
      () =>
        !document.documentElement.hasAttribute("data-distill-printing") &&
        !document.querySelector("[data-distill-print-portal]"),
      undefined,
      { timeout: 5_000 },
    );
  await gone().catch(() => check("button: portal and marker are gone after the print", false));
  // A real afterprint after the run ended changes nothing.
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await gone().catch(() => check("button: portal and marker stay gone after afterprint", false));
  check(
    "button: print button is enabled again",
    await page.getByTestId("print-button").isEnabled(),
  );
  await writeFile(outButton, pdf);
  await page.close();
  return pdf;
}

async function screenPageCount(browser) {
  // Baseline: the screen page printed as it is, with no print run.
  const page = await browser.newPage({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout });
  await page.waitForSelector(READY, { state: "attached", timeout });
  const count = pageCount(await page.pdf(PDF_OPTIONS));
  await page.close();
  return count;
}

const browser = await chromium.launch();
try {
  const direct = await directPdf(browser);
  const button = await buttonPdf(browser);
  const screen = await screenPageCount(browser);
  console.log(`wrote ${out} (${direct.length} bytes)`);
  console.log(`wrote ${outButton} (${button.length} bytes)`);
  console.log(`pages: direct=${pageCount(direct)} button=${pageCount(button)} screen=${screen}`);
  check("screen baseline has pages", screen > 0);
  check(
    "direct PDF is the print copy (page count)",
    pageCount(direct) > screen * PAGE_RATIO,
    `${pageCount(direct)} pages vs screen ${screen}`,
  );
  check(
    "button PDF is the print copy (page count)",
    pageCount(button) > screen * PAGE_RATIO,
    `${pageCount(button)} pages vs screen ${screen}`,
  );
  console.log("errors: 0");
} catch (error) {
  console.error(`FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
