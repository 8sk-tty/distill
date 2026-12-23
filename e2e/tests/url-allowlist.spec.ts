// The `allowedUrls` matcher judged by the browser's own URL parser (design v1/m5.md 3.6, spike S13):
// the fixture of packages/react/test/url-allowlist.test.ts, run against the same source in the page.
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import cases from "../../packages/react/test/fixtures/url-allowlist.json" with { type: "json" };

const matcher = `/@fs${join(import.meta.dirname, "../../packages/react/src/data/url-allowlist.ts")}`;

test("every case of the allowlist fixture @cross-browser", async ({ page }) => {
  await page.goto("/e2e.html");
  const wrong = await page.evaluate(
    async ({ matcher, cases }) => {
      const { matchUrl } = (await import(/* @vite-ignore */ matcher)) as {
        matchUrl: (url: string, allowedUrls: string[]) => { allowed: boolean };
      };
      return cases.filter((c) => matchUrl(c.url, c.allowedUrls).allowed !== (c.expect === "allow"));
    },
    { matcher, cases },
  );
  expect(cases.length).toBe(107);
  expect(wrong).toEqual([]);
});
