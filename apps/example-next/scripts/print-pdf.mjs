// Automated PDF (design ch.7). Not part of the library (ADR 0001): this app drives a browser.
// Opens /print (mode="report" target="print"), waits for [data-distill-ready], calls page.pdf().
//
//   pnpm --filter distill-example-next build
//   pnpm --filter distill-example-next start --port 3000
//   pnpm --filter distill-example-next pdf --url http://localhost:3000 --out report.pdf
//
// Options: --url <base URL> (default http://localhost:3000), --out <file>
// (default .next/pdf/report.pdf, which is gitignored), --timeout <ms> (default 120000).
// Chromium only. Install once with: pnpm --filter distill-example-next exec playwright install chromium
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";

const { values } = parseArgs({
  options: { url: { type: "string" }, out: { type: "string" }, timeout: { type: "string" } },
});
const base = (values.url ?? "http://localhost:3000").replace(/\/+$/, "");
const out = resolve(values.out ?? ".next/pdf/report.pdf");
const timeout = Number(values.timeout ?? 120_000);

// While pending, data-distill-ready is absent; it is "true" only when ready (a ready page can
// still have failed blocks: read data-distill-errors).
const READY = '[data-distill-root][data-distill-ready="true"]';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  await page.goto(`${base}/print`, { waitUntil: "domcontentloaded", timeout });
  await page.waitForSelector(READY, { state: "attached", timeout });
  const errors = Number(await page.locator(READY).getAttribute("data-distill-errors"));
  // Phase B hook: DOM-side checks of the print-copy content go here, before page.pdf().
  const pdf = await page.pdf({ format: "A4", printBackground: true });
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, pdf);
  console.log(`wrote ${out} (${pdf.length} bytes)`);
  console.log(`errors: ${errors}`);
  if (!(errors === 0)) process.exitCode = 1;
} finally {
  await browser.close();
}
