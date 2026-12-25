// Does a Renderer embedded in the Starlight page work (S28, docs/design/v1/m10.md 5), and does every
// page of the built site? The front page is checked in detail; the build modes then open every page in
// light and dark (console, requests, live examples, axe) and run one Japanese and one English search.
//   node test/check-preview.mjs             build, then `astro preview` on port 5821
//   node test/check-preview.mjs --react18   the same with React 18.3
//   node test/check-preview.mjs --dev       `astro dev` on port 5822 (development React reports more; React 19
//                                           only; the front page only)
// Run `pnpm build` at the root first. Uses the Playwright of the e2e package. Not part of `pnpm test`.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const app = fileURLToPath(new URL("..", import.meta.url));
const fromE2e = createRequire(join(app, "../../e2e/package.json"));
const { chromium } = fromE2e("@playwright/test");
const { AxeBuilder } = fromE2e("@axe-core/playwright");
const astroPackage = createRequire(join(app, "package.json")).resolve("astro/package.json");
const astro = join(dirname(astroPackage), "bin/astro.mjs");
const evidence = join(app, "../../.devflow/evidence");

const react18 = process.argv.includes("--react18");
const dev = process.argv.includes("--dev");
// The alias of astro.react18.config.mjs works in a build only: the dev server cannot load CommonJS React.
assert.ok(!(dev && react18), "--dev and --react18 cannot be combined");
const react = react18 ? "18.3.1" : "19.3.1";
const port = dev ? 5822 : 5821;
const origin = `http://localhost:${port}`;
const config = react18 ? ["--config", "test/astro.react18.config.mjs"] : [];
// Astro puts its servers in the background when an AI agent runs them. "0" keeps them a child of this script.
const env = {
  ...process.env,
  ASTRO_TELEMETRY_DISABLED: "1",
  ASTRO_DEV_BACKGROUND: "0",
  ASTRO_PREVIEW_BACKGROUND: "0",
};
const label = `${dev ? "dev" : "preview"}-react${react}`;

// The reference pages are copies made before a build.
const copied = spawnSync(process.execPath, ["scripts/copy-reference.mjs"], {
  cwd: app,
  encoding: "utf8",
});
assert.equal(copied.status, 0, copied.stdout + copied.stderr);

if (!dev) {
  const built = spawnSync(process.execPath, [astro, "build", ...config], {
    cwd: app,
    env,
    encoding: "utf8",
  });
  assert.equal(built.status, 0, built.stdout + built.stderr);
}

const server = spawn(
  process.execPath,
  [astro, dev ? "dev" : "preview", "--port", String(port), ...config],
  { cwd: app, env, stdio: ["ignore", "pipe", "pipe"] },
);
let serverLog = "";
server.stdout.on("data", (chunk) => (serverLog += chunk));
server.stderr.on("data", (chunk) => (serverLog += chunk));

async function waitForServer() {
  const until = Date.now() + 60_000;
  for (let i = 0; i < 150 && Date.now() < until; i++) {
    if (server.exitCode !== null) break;
    // The server's own message first: something else may already be answering on the port.
    if (serverLog.includes(`:${port}`)) {
      const response = await fetch(origin, { signal: AbortSignal.timeout(20000) }).catch(
        () => null,
      );
      if (response?.ok) return response.text();
      if (response) throw new Error(`${origin} answered ${response.status}\n${serverLog}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`no server on ${origin}\n${serverLog}`);
}

// The computed styles of everything outside the Renderer, with and without the library's CSS layers.
function outsideStyles() {
  return [...document.querySelectorAll("body *")]
    .filter((element) => !element.closest(".ds-root"))
    .map((element) => {
      const style = getComputedStyle(element);
      return [...style].map((name) => `${name}:${style.getPropertyValue(name)}`).join(";");
    });
}

function removeLibraryCss() {
  let removed = 0;
  const strip = (list) => {
    for (let i = list.cssRules.length - 1; i >= 0; i--) {
      const rule = list.cssRules[i];
      if (rule instanceof CSSLayerBlockRule && /^distill(\.|$)/.test(rule.name)) {
        list.deleteRule(i);
        removed++;
      } else if (rule.cssRules) strip(rule);
    }
  };
  for (const sheet of document.styleSheets) strip(sheet);
  return removed;
}

// Every page of the build. 404.html is left out: it answers with status 404.
function builtPages() {
  return readdirSync(join(app, react18 ? "dist/react18" : "dist"), { recursive: true })
    .map((file) => `/${file.replaceAll("\\", "/")}`)
    .filter((file) => file.endsWith("/index.html"))
    .map((file) => file.slice(0, -"index.html".length))
    .sort();
}

const hasExample = (path) =>
  path === "/" || path === "/write/slides/" || /^\/write\/blocks\/[^/]+\/$/.test(path);

async function checkPage(page, path, theme) {
  const response = await page.goto(origin + path);
  assert.equal(response.status(), 200, path);
  await page.locator(`html[data-theme="${theme}"]`).waitFor();
  await page.addStyleTag({ content: "*,*::before,*::after{transition:none!important}" });
  const islands = page.locator("astro-island");
  const count = await islands.count();
  for (let i = 0; i < count; i++) {
    const island = islands.nth(i);
    // Several examples on one page hydrate only when they are scrolled to.
    if (count > 1) assert.equal(await island.getAttribute("client"), "visible", path);
    await island.locator(".live-example").scrollIntoViewIfNeeded();
    await page.locator("astro-island").nth(i).and(page.locator(":not([ssr])")).waitFor();
    const root = island.locator(".ds-root").first();
    await root.and(page.locator('[data-distill-ready="true"]')).waitFor();
    assert.equal(await root.getAttribute("data-distill-errors"), "0", `${path}: a block failed`);
    assert.ok((await root.boundingBox()).height > 20, `${path}: the example has no height`);
    assert.equal(await island.getByRole("alert").count(), 0, `${path}: the example shows an alert`);
  }
  if (hasExample(path)) assert.ok(count > 0, `${path}: no live example`);
  await page.evaluate(() => window.scrollTo(0, 0));
  // A scrolling code block becomes focusable when the page is idle.
  await page
    .waitForFunction(
      () =>
        [...document.querySelectorAll(".expressive-code pre")].every(
          (pre) => pre.scrollWidth <= pre.clientWidth || pre.hasAttribute("tabindex"),
        ),
      null,
      { timeout: 5000 },
    )
    .catch(() => {}); // Left as it is, axe reports it below.
  // Markdown is not read in the cells the tables are built from, so a backtick there shows as is.
  const raw = await page.locator("th, td").filter({ hasText: "`" }).allInnerTexts();
  assert.deepEqual(raw, [], `${path}: a table cell shows a backtick`);
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map(
      (v) =>
        `${path} (${theme}) ${v.impact} ${v.id}: ${v.nodes.length} node(s), e.g. ${v.nodes[0].target.join(" ")}`,
    );
}

async function search(page, query) {
  await page.goto(origin);
  await page.locator("site-search button[data-open-modal]").click();
  await page.locator("site-search input").fill(query);
  const results = page.locator("site-search .pagefind-ui__result-title a");
  await results.first().waitFor();
  const found = await results.evaluateAll((links) =>
    links.map((link) => `${link.textContent.trim()} ${link.getAttribute("href")}`),
  );
  console.log(`search "${query}": ${found.length} result(s) shown`);
  for (const line of found) console.log(`  ${line}`);
}

let browser;
try {
  const html = await waitForServer();
  // Server rendering used the same React as the browser will.
  assert.match(html, new RegExp(`data-react-version="${react.replaceAll(".", "\\.")}"`));

  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 1500 } });
  const requests = [];
  const problems = [];
  async function watch(watched) {
    watched.on("request", (request) => requests.push(request.url()));
    watched.on("console", (message) => {
      if (["error", "warning"].includes(message.type()) || /hydrat/i.test(message.text()))
        problems.push(`${watched.url()} ${message.type()}: ${message.text()}`);
    });
    watched.on("pageerror", (error) =>
      problems.push(`${watched.url()} pageerror: ${error.message}`),
    );
    // Nothing outside this machine is let through, and any attempt stays in `requests`.
    await watched.route(
      (url) => url.hostname !== "localhost",
      (route) => route.abort(),
    );
  }
  await watch(page);

  await page.goto(origin);
  // Astro removes `ssr` from an island once it is hydrated.
  await page.locator("astro-island:not([ssr]) .live-example").waitFor();
  const example = page.locator(".live-example");
  const bars = example.locator(".ds-root .recharts-bar-rectangle");
  await bars.nth(2).waitFor();
  assert.equal(await bars.count(), 3);
  assert.equal(await example.getAttribute("data-react-version"), react);

  const textarea = page.getByRole("textbox", { name: "文書の JSON" });
  const original = await textarea.inputValue();
  const edited = JSON.parse(original);
  edited.root.children[0].title = "書き換えた題";
  edited.datasets.sales.rows.push({ month: "4月", amount: 210 });
  await textarea.fill(JSON.stringify(edited, null, 2));
  await example.locator(".ds-root").getByText("書き換えた題").first().waitFor();
  await bars.nth(3).waitFor();
  assert.equal(await bars.count(), 4);

  await textarea.fill("{");
  await example.getByRole("alert").waitFor();
  assert.equal(await bars.count(), 4);
  await textarea.fill(original);
  await bars.nth(3).waitFor({ state: "detached" });
  await textarea.blur();

  // Starlight's reset sets `margin: 0` on everything: the library's margin utilities have to win over it.
  const margins = await page.evaluate(() =>
    [...document.querySelectorAll(".ds-root [class]")]
      .filter((element) => /(^| )ds:-?m[trblxyse]?-(?!0( |$))/.test(element.getAttribute("class")))
      .map((element) => getComputedStyle(element).margin),
  );
  assert.ok(margins.length > 0, "no element with a margin utility to check");
  assert.ok(
    margins.some((margin) => margin !== "0px"),
    `the reset won over every margin utility: ${margins.join(", ")}`,
  );

  mkdirSync(evidence, { recursive: true });
  const themeSelect = page.locator("starlight-theme-select select").first();
  const backgrounds = [];
  for (const theme of ["light", "dark"]) {
    await themeSelect.selectOption(theme);
    await page.locator(`html[data-theme="${theme}"]`).waitFor();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(600);
    backgrounds.push(
      await example
        .locator("[data-ds-card]")
        .first()
        .evaluate((card) => getComputedStyle(card).backgroundColor),
    );
    await page.screenshot({ path: join(evidence, `docs-${label}-${theme}.png`) });
  }
  assert.notEqual(backgrounds[0], backgrounds[1], "the Renderer did not follow Starlight's theme");

  // The other direction: removing the library's CSS changes nothing outside the Renderer.
  await page.addStyleTag({ content: "*,*::before,*::after{transition:none!important}" });
  // The Renderer's height follows its CSS, so it is held still to keep the rest of the page in place.
  await page.evaluate(() => {
    const root = document.querySelector(".ds-root");
    root.style.cssText += `;height:${root.offsetHeight}px;overflow:hidden`;
  });
  const before = await page.evaluate(outsideStyles);
  assert.ok((await page.evaluate(removeLibraryCss)) > 0, "found no library CSS to remove");
  const after = await page.evaluate(outsideStyles);
  assert.deepEqual(after, before);

  if (!dev) {
    const pages = builtPages();
    const findings = [];
    for (const theme of ["light", "dark"]) {
      // A new context: no stored theme, so Starlight follows the emulated color scheme.
      const context = await browser.newContext({
        viewport: { width: 1280, height: 900 },
        colorScheme: theme,
      });
      const swept = await context.newPage();
      await watch(swept);
      for (const path of pages) findings.push(...(await checkPage(swept, path, theme)));
      if (theme === "light") {
        await search(swept, "改ページ");
        await search(swept, "resolver");
      }
      await context.close();
    }
    console.log(`pages opened: ${pages.length}, in light and dark`);
    console.log(`axe serious/critical: ${findings.length}`);
    assert.deepEqual(findings, []);
  }

  const hosts = [...new Set(requests.map((url) => new URL(url).host))];
  console.log(`requests: ${requests.length}, hosts: ${hosts.join(", ")}`);
  assert.deepEqual(
    hosts.filter((host) => host !== "" && host !== `localhost:${port}`),
    [],
  );
  assert.deepEqual(problems, []);
  console.log(`OK ${label}: console errors/warnings 0, outside hosts 0`);
} finally {
  await browser?.close();
  server.kill();
}
