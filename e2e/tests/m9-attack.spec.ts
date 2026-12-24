// Hostile documents in a real browser (m9.md 3.3 and section 6). Every payload would set
// `window.__distillPwned`, open a dialog, add an element or ask a hostile origin for something.
// The schema side of the same rows is packages/schema/test/attack.test.ts.
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const load = (name: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, "../fixtures/attack", `${name}.json`), "utf8"));

const DOC_PATH = "/__e2e__/attack.json";
const ROOT = "[data-distill-root]";
const READY = `${ROOT}[data-distill-ready="true"]`;
const block = (id: string) => `[data-distill-block="${id}"]`;

/**
 * Elements that could only come from a payload: the library draws no script, frame, event handler,
 * `<img src=x>` or link to a hostile origin of its own.
 */
const INJECTED = [
  "script",
  "iframe",
  "[onerror]",
  "[onload]",
  "img[src='x']",
  "a[href*='evil.example']",
  "a[href^='javascript' i]",
  "a[href^='data' i]",
  "a[href^='vbscript' i]",
]
  .map((selector) => `${ROOT} ${selector}`)
  .join(", ");

interface Watch {
  dialogs: string[];
  /** Requests that left the dev server. They are aborted: no real host is ever contacted. */
  outside: string[];
}

async function watch(page: Page): Promise<Watch> {
  const seen: Watch = { dialogs: [], outside: [] };
  page.on("dialog", (dialog) => {
    seen.dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await page.route(
    (url) => url.protocol.startsWith("http") && url.hostname !== "localhost",
    (route) => {
      seen.outside.push(route.request().url());
      return route.abort();
    },
  );
  return seen;
}

async function open(page: Page, doc: unknown, params: Record<string, string> = {}): Promise<void> {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: doc }));
  const search = new URLSearchParams({ width: "900", mode: "dashboard", ...params });
  search.set("docUrl", DOC_PATH);
  await page.goto(`/e2e.html?${search}`);
  await expect(page.locator(READY)).toHaveCount(1, { timeout: 30_000 });
}

async function expectHarmless(page: Page, seen: Watch): Promise<void> {
  expect.soft(await page.evaluate(() => "__distillPwned" in window)).toBe(false);
  expect.soft(seen.dialogs).toEqual([]);
  expect.soft(seen.outside).toEqual([]);
  await expect.soft(page.locator(INJECTED)).toHaveCount(0);
}

test.describe("hostile text", () => {
  test("markdown: hostile links and images are text, raw HTML and entities are not elements", async ({
    page,
  }) => {
    const seen = await watch(page);
    await open(page, load("hostile-text"));
    const links = page.locator(block("links"));
    // The one allowed link shows the other ten were looked at by the same renderer. The parser
    // percent-encodes a URL before `urlTransform`, so these arrive as `%01javascript:x`,
    // `%20javascript:x`, `%5C%5Cevil.example` and `java%09script:x`. They need the spellings in the
    // fixture: a bare destination takes no control character, drops a leading space and reads
    // `\\` as one backslash.
    await expect(links.locator("a")).toHaveCount(1);
    await expect(links.locator("a")).toHaveAttribute("href", "https://example.com/safe");
    for (const text of ["js", "mixed", "html", "svg", "vbs", "ctrl", "space", "rel", "back", "tab"])
      await expect(links).toContainText(text);
    await expect(links.locator("img")).toHaveCount(0);
    const markup = page.locator(block("markup"));
    await expect(markup).toContainText("entity <img src=x onerror=window.__distillPwned=1>");
    await expect(markup).toContainText("template {{7*7}} ${7+7}");
    // CommonMark takes a tag as HTML only when a value with `=` is quoted. The unquoted `<img>` is
    // plain text to it, so it only checks the way from text to the page; the quoted one is dropped.
    await expect(markup).toContainText(/inline\s+end/);
    await expect(markup).not.toContainText('src="x"');
    await expect(markup.locator("img, script, iframe")).toHaveCount(0);
    await expectHarmless(page, seen);
  });

  test("insight, callout and source: markup, templates and URLs are shown as written", async ({
    page,
  }) => {
    const seen = await watch(page);
    await open(page, load("hostile-text"));
    const insight = page.locator(block("insight"));
    await insight.getByRole("button", { name: "Show details" }).click();
    await expect(insight).toContainText(
      "insight <img src=x onerror=window.__distillPwned=1> {{7*7}} ${7*7}",
    );
    await expect(insight).toContainText("highlight <img src=x onerror=window.__distillPwned=1>");
    await expect(insight).toContainText("concern {{constructor.constructor('x')()}}");
    await expect(insight).toContainText("javascript:window.__distillPwned=1");
    const callout = page.locator(block("callout"));
    await expect(callout).toContainText(
      "callout <img src=x onerror=window.__distillPwned=1> {{7*7}} ${7*7}",
    );
    await expect(callout).toContainText("https://evil.example/report");
    await expect(page.locator(`${block("insight")} a, ${block("callout")} a`)).toHaveCount(0);
    await expectHarmless(page, seen);
  });

  test('insight and callout with format "markdown": raw HTML is dropped', async ({ page }) => {
    const seen = await watch(page);
    await open(page, load("hostile-text"));
    const insight = page.locator(block("insight-md"));
    await insight.getByRole("button", { name: "Show details" }).click();
    const callout = page.locator(block("callout-md"));
    // The tag is quoted, so the parser takes it as HTML (see the markdown test).
    await expect(insight).toContainText(/highlight\s+end/);
    await expect(callout).toContainText(/body\s+end/);
    await expect(insight.locator("img")).toHaveCount(0);
    await expect(callout.locator("img")).toHaveCount(0);
    await expect(callout).not.toContainText("onerror");
    await expectHarmless(page, seen);
  });

  test("recharts adapter: series name, column label and cells are text, also in the tooltip", async ({
    page,
  }) => {
    const seen = await watch(page);
    await open(page, load("hostile-text"));
    const chart = page.locator(block("chart"));
    const bar = chart.locator(".recharts-bar-rectangle").first();
    await expect(bar).toBeVisible();
    await bar.hover();
    const tooltip = chart.locator(".recharts-tooltip-wrapper");
    await expect(tooltip).toContainText("series <img src=x onerror=window.__distillPwned=1>");
    await expect(tooltip).toContainText("cell <img src=x onerror=window.__distillPwned=1>");
    await expect(chart.locator("img")).toHaveCount(0);
    const table = page.locator(block("table"));
    await expect(table).toContainText("label <img src=x onerror=window.__distillPwned=1>");
    await expect(table).toContainText("cell <img src=x onerror=window.__distillPwned=1>");
    await expect(table.locator("img")).toHaveCount(0);
    await expectHarmless(page, seen);
  });

  test("CSS: only validated colors reach a style, and print text stays inside its string", async ({
    page,
  }) => {
    const seen = await watch(page);
    const report = { mode: "report", target: "print" };
    const seriesColors = () =>
      page.locator(ROOT).evaluate((root) =>
        [root, ...root.querySelectorAll("[style]")].flatMap((element) => {
          const style = (element as HTMLElement).style;
          return Array.from(style)
            .filter((name) => name.startsWith("--ds-series-"))
            .map((name) => style.getPropertyValue(name).trim());
        }),
      );
    // A valid document palette is written out, so the empty result below is the check at work.
    await open(page, { ...load("hostile-text"), theme: { palette: ["#ff0000"] } }, report);
    expect(new Set(await seriesColors())).toEqual(new Set(["#ff0000"]));
    await open(page, load("hostile-text"), report);
    expect(await seriesColors()).toEqual([]);
    const styles = await page
      .locator("[style]")
      .evaluateAll((elements) => elements.map((element) => element.getAttribute("style")));
    expect(styles.join("\n")).not.toMatch(/evil\.example|expression|var\(--x\)/);
    const css = await page.locator("style").allTextContents();
    const pages = css.filter((text) => text.includes("@bottom-left"));
    expect(pages).toHaveLength(1);
    expect(pages[0]).not.toContain("</style");
    expect(css.join("\n")).not.toContain("evil.example");
    await expectHarmless(page, seen);
  });

  test("slides: speaker notes are text", async ({ page }) => {
    const seen = await watch(page);
    await open(page, load("notes"), { mode: "slides" });
    await page.getByRole("button", { name: "Notes" }).click();
    await expect(page.locator(ROOT)).toContainText(
      "note <img src=x onerror=window.__distillPwned=1>",
    );
    await expect(page.locator(ROOT)).toContainText("{{7*7}} ${7*7}");
    await expectHarmless(page, seen);
  });
});

test.describe("images", () => {
  test("with imageOrigins only the listed origin is asked for and drawn", async ({ page }) => {
    const seen = await watch(page);
    const doc = load("images");
    const png = Buffer.from(doc.root.children.at(-1).props.src.split(",")[1], "base64");
    const asked: string[] = [];
    // Registered after `watch`, so it answers this one origin; no request reaches a real host.
    await page.route(
      (url) => url.origin === "https://ok.example",
      (route) => {
        asked.push(route.request().url());
        return route.fulfill({ contentType: "image/png", body: png });
      },
    );
    await open(page, doc, { imageOrigins: "https://ok.example" });
    for (const id of ["exact", "upper", "long"]) {
      const image = page.locator(`${block(id)} img`);
      await image.scrollIntoViewIfNeeded();
      await expect
        .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBeGreaterThan(0);
    }
    await expect(page.locator(`${ROOT} img`)).toHaveCount(3);
    expect(asked.sort()).toEqual(["https://ok.example/exact.png", "https://ok.example/upper.png"]);
    await expectHarmless(page, seen);
  });

  test("with the default empty imageOrigins every https source is blocked; a long data URI is drawn", async ({
    page,
  }) => {
    const seen = await watch(page);
    const doc = load("images");
    // m9.md section 6: 100,001 to 3,000,000 characters. Bytes after the PNG's end are ignored.
    const long = doc.root.children.at(-1);
    long.props.src = long.props.src.replace(/=+$/, "") + "A".repeat(200_000);
    long.props.src += "=".repeat((4 - (long.props.src.split(",")[1].length % 4)) % 4);
    expect(long.props.src.length).toBeGreaterThan(100_000);
    await open(page, doc);
    const image = page.locator(`${block("long")} img`);
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    await expect(page.locator(`${ROOT} img`)).toHaveCount(1);
    await expectHarmless(page, seen);
  });
});

test.describe("hostile block ids", () => {
  /** Two renderers of the fixture on one page, next to host elements that already use its ids. */
  async function openTwo(page: Page): Promise<void> {
    await page.route("**/samples/clean/m4-toc.json*", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        // Parsed, not an object literal: there `"__proto__":` sets the prototype.
        body: `export default JSON.parse(${JSON.stringify(JSON.stringify(load("block-ids")))});`,
      }),
    );
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        for (const id of ["host-node", "__proto__", "constructor", "a b"]) {
          const element = document.createElement("div");
          element.id = id;
          element.dataset["host"] = "";
          document.body.append(element);
        }
      });
    });
    await page.goto("/toc-two.html");
    await expect(page.locator(READY)).toHaveCount(2, { timeout: 30_000 });
  }

  test("DOM ids hold no block id and never collide", async ({ page }) => {
    const seen = await watch(page);
    await openTwo(page);
    const ids = await page
      .locator(`${ROOT} [data-distill-block][id]`)
      .evaluateAll((elements) => elements.map((element) => element.id));
    expect(ids.length).toBeGreaterThan(10);
    for (const id of ids) expect(id).toMatch(/^[\w-]+-b\d+$/);
    const all = await page.locator("[id]").evaluateAll((elements) => elements.map((e) => e.id));
    expect(new Set(all).size).toBe(all.length);
    await expectHarmless(page, seen);
  });

  test("the contents and the refs move inside their own renderer and leave the hash", async ({
    page,
  }) => {
    const seen = await watch(page);
    await openTwo(page);
    const second = page.locator(ROOT).nth(1);
    for (const name of ["1 Quote", "2 Space", "3 Style", "4 Host"]) {
      await second.locator("[data-distill-toc]").getByRole("button", { name, exact: true }).click();
      await expect(second.getByRole("heading", { name, exact: true })).toBeFocused();
    }
    await second.locator("[data-distill-insight-refs] button").click();
    await expect(second.getByRole("heading", { name: "3 Style", exact: true })).toBeFocused();
    expect(await page.evaluate(() => location.hash)).toBe("");
    await expectHarmless(page, seen);
  });

  test("a table and columns named after object internals sort like any other", async ({ page }) => {
    const seen = await watch(page);
    await openTwo(page);
    const table = page.locator(ROOT).nth(1).locator(block("__proto__"));
    const column = table.locator("tbody tr td:first-child");
    await expect(column).toHaveText(["2", "1", "3"]);
    await table.getByRole("button", { name: /Proto/ }).click();
    await expect(column).toHaveText(["1", "2", "3"]);
    expect(await page.evaluate(() => Object.keys(Object.prototype))).toEqual([]);
    await expectHarmless(page, seen);
  });
});
