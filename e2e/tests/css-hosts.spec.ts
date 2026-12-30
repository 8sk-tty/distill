// T2.7: CSS isolation in three hosts (e2e/hosts/{tw4,tw3,plain}), both import orders, both directions (ADR 0003).
//   (a) Distill unchanged: computed styles of every element in the Distill root equal the isolated reference
//   (b) host unchanged: computed styles of the host chrome equal the baseline without Distill (?distill=0)
//   (c) `@property --tw-*` registrations of Distill's styles.css do not conflict with the host's
// The hosts consume the BUILT packages: run `pnpm build` first, then `E2E_HOSTS=1 pnpm e2e -- css-hosts`.
// Reference for (a): the e2e playground page (/e2e.html, width=960) of this worktree's own server. It loads only
// styles.css and has no host CSS at all, which is the "isolated" case; the plain host cannot be the reference because
// it is deliberately aggressive (element selectors). Both render the same document in a 960 px wide box.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { hostPorts } from "../playwright.config.ts";
import { e2eUrl } from "../fixtures/samples.ts";

test.skip(
  !process.env.E2E_HOSTS,
  "needs the host servers: run `pnpm build`, then E2E_HOSTS=1 pnpm e2e -- css-hosts",
);

// Each test opens two pages on vite dev servers that compile on first request (and the machine may be shared).
test.describe.configure({ timeout: 90_000 });

const HOSTS = ["tw4", "tw3", "plain"] as const;
const ORDERS = ["before", "after"] as const;
const PAGES = ["dashboard", "table"] as const;
type Host = (typeof HOSTS)[number];
type Order = (typeof ORDERS)[number];
type Pg = (typeof PAGES)[number];

const SAMPLE: Record<Pg, string> = {
  dashboard: "clean/kpi-dashboard",
  table: "clean/monthly-report",
};
const WRAP_WIDTH = 960;
const REPO_ROOT = join(import.meta.dirname, "../..");
const EVIDENCE_DIR = join(REPO_ROOT, ".devflow/evidence");

/** Style properties compared. Sizes (width/height/position) are left out on purpose: a scrollbar or a taller page moves them. */
const PROPS = [
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
  "text-transform",
  "text-align",
  "text-decoration-line",
  "text-indent",
  "white-space",
  "vertical-align",
  "color",
  "background-color",
  "background-image",
  "opacity",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "border-top-style",
  "border-right-style",
  "border-bottom-style",
  "border-left-style",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
  "border-collapse",
  "box-sizing",
  "display",
  "overflow-x",
  "overflow-y",
  "cursor",
  "outline-style",
  "outline-width",
  "box-shadow",
] as const;

interface Snap {
  key: string;
  styles: Record<string, string>;
}

/** Computed styles of the matched elements (and, for `tree`, their descendants except what lives inside an <svg>). */
async function snapshot(
  page: Page,
  targets: { self?: string[]; tree?: string[] },
): Promise<Snap[]> {
  return page.evaluate(
    ({ self, tree, props }) => {
      const els: Element[] = [];
      for (const sel of self) for (const el of document.querySelectorAll(sel)) els.push(el);
      for (const sel of tree) {
        for (const root of document.querySelectorAll(sel)) {
          els.push(root);
          for (const el of root.querySelectorAll("*"))
            if (!el.parentElement?.closest("svg")) els.push(el);
        }
      }
      return els.map((el, i) => {
        const cs = getComputedStyle(el);
        const styles: Record<string, string> = {};
        for (const p of props) styles[p] = cs.getPropertyValue(p);
        // A border that is not painted (width 0 or style none/hidden) has no visible style or colour: Tailwind's preflight
        // (`* { border: 0 solid }`) turns `none` into `solid` + 0px, which looks the same. Compare what is painted.
        for (const side of ["top", "right", "bottom", "left"]) {
          const style = styles[`border-${side}-style`];
          if (style === "none" || style === "hidden" || styles[`border-${side}-width`] === "0px") {
            styles[`border-${side}-style`] = "none";
            styles[`border-${side}-width`] = "0px";
            styles[`border-${side}-color`] = "-";
          }
        }
        return {
          key: `${i}:${el.tagName.toLowerCase()}${el.getAttribute("role") ? `[${el.getAttribute("role")}]` : ""}`,
          styles,
        };
      });
    },
    { self: targets.self ?? [], tree: targets.tree ?? [], props: [...PROPS] },
  );
}

/** Differing properties grouped by element kind: `<tag>  <prop>: <reference> -> <actual>  xN` (sorted, one line per kind and value pair). */
function diff(reference: Snap[], actual: Snap[]): string[] {
  const groups = new Map<string, number>();
  if (reference.length !== actual.length)
    groups.set(`element count: ${reference.length} -> ${actual.length}`, 1);
  for (let i = 0; i < Math.min(reference.length, actual.length); i++) {
    const r = reference[i];
    const a = actual[i];
    if (!r || !a) continue;
    const kind = a.key.replace(/^\d+:/, "");
    for (const p of PROPS) {
      if (r.styles[p] === a.styles[p]) continue;
      const line = `${kind}  ${p}: ${r.styles[p]} -> ${a.styles[p]}`;
      groups.set(line, (groups.get(line) ?? 0) + 1);
    }
  }
  return [...groups].sort(([x], [y]) => x.localeCompare(y)).map(([line, n]) => `${line}  x${n}`);
}

function dump(name: string, data: unknown): void {
  if (!process.env.CSS_DUMP) return;
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  writeFileSync(join(EVIDENCE_DIR, `${name}.json`), JSON.stringify(data, null, 2));
}

interface HostOptions {
  order?: Order;
  distill: boolean;
  page?: Pg;
  /** ADR 0003's recommended `@layer` statement, before both sheets. */
  layers?: "adr";
}

async function openHost(page: Page, host: Host, o: HostOptions): Promise<void> {
  const q = new URLSearchParams({
    order: o.order ?? "before",
    page: o.page ?? "dashboard",
    distill: o.distill ? "1" : "0",
  });
  if (o.layers) q.set("layers", o.layers);
  await page.goto(`http://localhost:${hostPorts[host]}/?${q}`);
  await expect(page.locator("html")).toHaveAttribute("data-host-ready", "true");
  if (o.distill)
    await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
  await page.evaluate(() => document.fonts.ready);
}

async function openReference(page: Page, pg: Pg): Promise<void> {
  await page.goto(
    e2eUrl(SAMPLE[pg], { width: WRAP_WIDTH, ...(pg === "table" ? { rows: 40 } : {}) }),
  );
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
  await page.evaluate(() => document.fonts.ready);
}

/** The suffix 既知の制約 26 tells a host to add to its element selectors, read from the README so that the two cannot differ. */
const SKIP_DISTILL = /`h3(:[^`{]+) \{ … \}`/.exec(
  readFileSync(join(REPO_ROOT, "packages/react/README.md"), "utf8"),
)?.[1];

/** The host's CSS after the change 既知の制約 26 asks for: the v3 reset in its own layer, or element selectors that skip Distill. */
function fixedHostCss(host: Host, css: string): string {
  if (host === "tw3") {
    const dir = join(REPO_ROOT, "e2e/hosts/tw3");
    const args = ["-c", "tailwind.config.cjs", "-i", "src/host-layered.css"];
    const out = execFileSync(join(dir, "node_modules/.bin/tailwindcss"), args, {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    expect(out).toMatch(/@layer host \{[\s\S]*border-width: 0/);
    return out;
  }
  expect(SKIP_DISTILL).toContain(".ds-root *");
  const out = css.replace(/^(h3|table) \{/gm, `$1${SKIP_DISTILL} {`);
  expect(out.split(`${SKIP_DISTILL} {`)).toHaveLength(3);
  return out;
}

test("既知の制約 26: the element selector still loses to the host's own classes, and skips Distill", async ({
  page,
}) => {
  await page.setContent(
    `<style>.title { color: rgb(0, 0, 255) } h3${SKIP_DISTILL} { color: rgb(255, 0, 0) }</style>
    <h3>host</h3><h3 class="title">host title</h3><div class="ds-root"><h3>distill</h3></div>`,
  );
  const colors = await page
    .locator("h3")
    .evaluateAll((all) => all.map((el) => getComputedStyle(el).color));
  expect(colors).toEqual(["rgb(255, 0, 0)", "rgb(0, 0, 255)", "rgb(0, 0, 0)"]);
});

const DISTILL = { tree: ["[data-distill-root]"] };
const CHROME = { self: ["html", "body", ".host-header"], tree: ["[data-host=chrome]"] };

interface PropertyRule {
  name: string;
  syntax: string;
  inherits: boolean;
  initialValue: string | null;
  source: "distill" | "host";
}

/** Every `@property` rule of every stylesheet (also inside @layer / @media / @supports), tagged by its source sheet. */
async function registeredProperties(page: Page): Promise<PropertyRule[]> {
  return page.evaluate(() => {
    const out: PropertyRule[] = [];
    const walk = (rules: CSSRuleList, source: "distill" | "host") => {
      for (const rule of Array.from(rules)) {
        if (rule instanceof CSSPropertyRule) {
          out.push({
            name: rule.name,
            syntax: rule.syntax,
            inherits: rule.inherits,
            initialValue: rule.initialValue,
            source,
          });
        } else if ("cssRules" in rule) {
          walk((rule as CSSGroupingRule).cssRules, source);
        }
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      const source =
        sheet.ownerNode instanceof HTMLElement && sheet.ownerNode.hasAttribute("data-distill-css")
          ? "distill"
          : "host";
      walk(sheet.cssRules, source);
    }
    return out;
  });
}

/** Document order of the sheets: index of Distill's, of the host's own (`/host.css` link) and whether any @layer distill* exists. */
async function sheetOrder(
  page: Page,
): Promise<{ distill: number; host: number; distillLayers: number }> {
  return page.evaluate(() => {
    const sheets = Array.from(document.styleSheets);
    const isDistill = (s: CSSStyleSheet) =>
      s.ownerNode instanceof HTMLElement && s.ownerNode.hasAttribute("data-distill-css");
    const isHost = (s: CSSStyleSheet) =>
      s.ownerNode instanceof HTMLLinkElement && s.ownerNode.href.endsWith("/host.css");
    let distillLayers = 0;
    const walk = (rules: CSSRuleList) => {
      for (const rule of Array.from(rules)) {
        if (rule instanceof CSSLayerBlockRule && rule.name.startsWith("distill")) distillLayers++;
        if (
          rule instanceof CSSLayerStatementRule &&
          rule.nameList.some((n) => n.startsWith("distill"))
        )
          distillLayers++;
        if ("cssRules" in rule) walk((rule as CSSGroupingRule).cssRules);
      }
    };
    for (const s of sheets) walk(s.cssRules);
    return { distill: sheets.findIndex(isDistill), host: sheets.findIndex(isHost), distillLayers };
  });
}

let builtCss: string | undefined;
/** `@property --tw-*` declarations read from the built file itself (minified or not). Read lazily, so the spec loads (and skips) without a build. */
function builtProperties(): Map<
  string,
  { syntax: string; inherits: string; initialValue: string | null }
> {
  builtCss ??= readFileSync(join(REPO_ROOT, "packages/react/dist/styles.css"), "utf8");
  const out = new Map<string, { syntax: string; inherits: string; initialValue: string | null }>();
  for (const m of builtCss.matchAll(/@property\s+(--[\w-]+)\s*\{([^}]*)\}/g)) {
    const body = m[2] ?? "";
    const get = (k: string) => new RegExp(`${k}\\s*:\\s*([^;]+)`).exec(body)?.[1]?.trim() ?? null;
    out.set(m[1] ?? "", {
      syntax: (get("syntax") ?? "").replace(/^"|"$/g, ""),
      inherits: get("inherits") ?? "",
      initialValue: get("initial-value"),
    });
  }
  return out;
}

/*
 * Product defects measured by (a), keyed `host/order/layers` (`layers`: "none" or "adr"); each combination has the same defect
 * on both pages (dashboard, table). The (a) test runs its setup (navigation, readiness, non-empty reference) as normal
 * assertions, then calls `test.fail(true, defect)` right before the diff assertion: the assertion itself is not weakened, and
 * a setup error still fails the test for real. Remove the entry when the defect is fixed (the test then fails as "expected to
 * fail but passed").
 *
 *   D1  tw4, Distill first, no @layer statement: `distill` is the lowest layer, so the host's preflight (layer base) overrides
 *       Distill's ds: utilities (padding, borders, font-weight on button/li/section/h3/select/td/th).
 *   D3  tw3: its UNLAYERED preflight (`*{border:0 solid}`, `button,select{padding:0}`, `h1-h6{font-weight:inherit}`) beats every
 *       Distill rule in @layer, in either order and with the @layer statement.
 *   D4  plain: unlayered element selectors (`h3 { color; text-transform }`, `table { border }`) reach Distill in either order.
 *       Distill does not set these properties itself, so a layer for the host's CSS does not help either.
 *
 * Repro (needs `pnpm build` first), for example D1:
 *   PLAYGROUND_PORT=5189 HOST_PORT_BASE=5389 E2E_HOSTS=1 pnpm --filter distill-e2e exec playwright test --project=chromium "css-hosts.*tw4.*\\(a\\).*before, dashboard\\)"
 * Per-element values (selector, property, reference value, actual value) are written as JSON by `CSS_DUMP=1` (add it to the
 * command above) to `.devflow/evidence/a-<host>-<order>-<page>[-adr].json`, one entry per differing computed style.
 */
const D_TW4_LAYER_ORDER =
  "D1: Tailwind v4 host, Distill first, no @layer statement: `distill` is the lowest layer, so the host's preflight (layer base) overrides Distill's ds: utilities (padding, borders, font-weight on button/li/section/h3/select/td/th)";
const D_TW3_UNLAYERED =
  "D3: Tailwind v3 host: its UNLAYERED preflight (`*{border:0 solid}`, `button,select{padding:0}`, `h1-h6{font-weight:inherit}`) beats every Distill rule in @layer, in either order and with the @layer statement";
const D_PLAIN_ELEMENT_SELECTORS =
  "D4: plain host: unlayered element selectors (`h3 { color; text-transform }`, `table { border }`) reach Distill in either order";
const A_DEFECTS: Record<string, string> = {
  "tw4/before/none": D_TW4_LAYER_ORDER,
  "tw3/before/none": D_TW3_UNLAYERED,
  "tw3/before/adr": D_TW3_UNLAYERED,
  "tw3/after/none": D_TW3_UNLAYERED,
  "tw3/after/adr": D_TW3_UNLAYERED,
  "plain/before/none": D_PLAIN_ELEMENT_SELECTORS,
  "plain/after/none": D_PLAIN_ELEMENT_SELECTORS,
};

for (const host of HOSTS) {
  test.describe(`host ${host}`, () => {
    // Warm the host's vite dev server once (first request compiles / pre-bundles). In the full suite the first test of a host
    // hit the 90 s timeout in page.goto while the other specs were loading the machine.
    test.beforeAll(async ({ browser }) => {
      test.setTimeout(240_000);
      const warm = await browser.newPage();
      try {
        await warm.goto(
          `http://localhost:${hostPorts[host]}/?order=before&page=dashboard&distill=1`,
          { timeout: 200_000 },
        );
        await warm.locator("html[data-host-ready=true]").waitFor({ timeout: 30_000 });
      } finally {
        await warm.close();
      }
    });

    for (const order of ORDERS) {
      for (const pg of PAGES) {
        test(`the import order switch works (${order}, ${pg})`, async ({ page }) => {
          await openHost(page, host, { order, distill: true, page: pg });
          const o = await sheetOrder(page);
          expect(o.distill).toBeGreaterThanOrEqual(0);
          expect(o.host).toBeGreaterThanOrEqual(0);
          if (order === "before") expect(o.distill).toBeLessThan(o.host);
          else expect(o.distill).toBeGreaterThan(o.host);
          expect(o.distillLayers).toBeGreaterThan(0);
          await expect(page.locator("html")).toHaveAttribute("data-host-order", order);
        });

        // "adr": the host also declares ADR 0003's recommended `@layer theme, base, components, distill, utilities;` first.
        // Plain CSS has no layers, so that variant only exists for the Tailwind hosts.
        for (const layers of host === "plain" ? [undefined] : [undefined, "adr" as const]) {
          const variant = layers ? ", with the ADR @layer statement" : "";
          test(`(a) Distill unchanged (${order}, ${pg}${variant})`, async ({ page }) => {
            const defect = A_DEFECTS[`${host}/${order}/${layers ?? "none"}`];
            // Setup first, as normal assertions: a setup error must fail the test for real, not count as the expected failure.
            await openReference(page, pg);
            const reference = await snapshot(page, DISTILL);
            expect(reference.length).toBeGreaterThan(20);
            await openHost(page, host, { order, distill: true, page: pg, layers });
            await expect(page.locator("[data-distill-root]")).toHaveCount(1);
            const actual = await snapshot(page, DISTILL);
            expect(actual.length).toBeGreaterThan(20);
            const lines = diff(reference, actual);
            dump(`a-${host}-${order}-${pg}${layers ? "-adr" : ""}`, lines);
            // Only the diff assertion below is expected to fail for a known product defect.
            test.fail(defect !== undefined, defect);
            expect(
              lines,
              `Distill styles that differ from the isolated reference (${lines.length})`,
            ).toEqual([]);
          });
        }

        // The ways out of D3 and D4 written in packages/react/README.md, 既知の制約 26.
        if (host !== "tw4") {
          test(`(a) Distill unchanged (${order}, ${pg}, the host follows 既知の制約 26)`, async ({
            page,
          }) => {
            // The order of layers is fixed by the sheet that loads first, so the v3 way out needs the host's CSS first.
            test.fail(
              host === "tw3" && order === "before",
              "`@layer host, distill` comes too late",
            );
            await openReference(page, pg);
            const reference = await snapshot(page, DISTILL);
            expect(reference.length).toBeGreaterThan(20);
            await page.route("**/host.css", async (route) => {
              const css = await (await route.fetch()).text();
              await route.fulfill({ contentType: "text/css", body: fixedHostCss(host, css) });
            });
            await openHost(page, host, { order, distill: true, page: pg });
            const actual = await snapshot(page, DISTILL);
            expect(diff(reference, actual)).toEqual([]);
          });
        }

        test(`(b) host unchanged (${order}, ${pg})`, async ({ page }) => {
          await openHost(page, host, { distill: false, page: pg });
          await expect(page.locator("html")).toHaveAttribute("data-host-order", "none");
          expect((await sheetOrder(page)).distill).toBe(-1);
          expect((await sheetOrder(page)).distillLayers).toBe(0);
          const baseline = await snapshot(page, CHROME);
          expect(baseline.length).toBeGreaterThan(10);
          await openHost(page, host, { order, distill: true, page: pg });
          const actual = await snapshot(page, CHROME);
          const lines = diff(baseline, actual);
          dump(`b-${host}-${order}-${pg}`, lines);
          expect(
            lines,
            `host chrome styles that changed when Distill loads (${lines.length})`,
          ).toEqual([]);
        });
      }

      test(`(c) @property --tw-* registrations do not conflict (${order})`, async ({
        page,
      }, testInfo) => {
        await openHost(page, host, { order, distill: true });
        const all = await registeredProperties(page);
        const distill = all.filter((r) => r.source === "distill");
        const hostRules = all.filter((r) => r.source === "host");
        // The browser sees exactly what the built file declares (the `--tw-*` set of Distill is read from dist/styles.css).
        const built = builtProperties();
        expect(built.size).toBeGreaterThan(0);
        expect(new Set(distill.map((r) => r.name))).toEqual(new Set(built.keys()));
        for (const r of distill) {
          const b = built.get(r.name);
          expect(r.name.startsWith("--tw-")).toBe(true);
          expect(r.syntax).toBe(b?.syntax);
          expect(String(r.inherits)).toBe(b?.inherits);
        }
        const overlap = distill.filter((d) => hostRules.some((h) => h.name === d.name));
        const conflicts = overlap.filter((d) => {
          const h = hostRules.find((x) => x.name === d.name);
          return (
            !h ||
            h.syntax !== d.syntax ||
            h.inherits !== d.inherits ||
            h.initialValue !== d.initialValue
          );
        });
        const summary = {
          distill,
          host: hostRules,
          overlap: overlap.map((o) => o.name),
          conflicts,
        };
        dump(`c-${host}-${order}`, summary);
        await testInfo.attach("property-rules.json", {
          body: JSON.stringify(summary, null, 2),
          contentType: "application/json",
        });
        expect(
          conflicts,
          "same --tw-* name registered with a different syntax / inherits / initial-value",
        ).toEqual([]);
        // Make the check meaningful: Tailwind v4 hosts use border / leading / font-weight / outline utilities, so they share names.
        if (host === "tw4") expect(overlap.length).toBeGreaterThan(0);
        else expect(hostRules).toEqual([]);
      });
    }
  });
}
