// The `allowedUrls` matcher judged by the browser's own URL parser (design v1/m5.md 3.6, spike S13):
// the fixture of packages/react/test/url-allowlist.test.ts, run against the same source in the page.
import { expect, test } from "@playwright/test";
import cases from "../../packages/react/test/fixtures/url-allowlist.json" with { type: "json" };

type MatchUrl = (url: string, allowedUrls: string[]) => { allowed: boolean };

test("every case of the allowlist fixture @cross-browser", async ({ page }) => {
  await page.goto("/url-allowlist.html");
  const wrong = await page.evaluate((all) => {
    const matchUrl = (window as unknown as { __matchUrl: MatchUrl }).__matchUrl;
    return all.filter((c) => matchUrl(c.url, c.allowedUrls).allowed !== (c.expect === "allow"));
  }, cases);
  expect(cases.length).toBe(107);
  expect(wrong).toEqual([]);
});
