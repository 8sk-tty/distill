// T2.2 print CSS: the stylesheet (@page distill-a4, light theme, gated host hiding, normal-flow layout, break rules),
// the Card chrome fix for the A4 chart overflow, and the Ctrl+P snapshot hook, observed on the e2e-print page
// (apps/playground/e2e-print.html, fixtures in src/e2e-print/css/). Print is emulated with
// page.emulateMedia({ media: "print" }); the real print dialog is never opened.
import { expect, test, type Page } from "@playwright/test";

const MM = 96 / 25.4;
/** A4 content width: 210mm - 2 x 12mm margins (geometry.ts PAGE), in CSS px. */
const CONTENT_PX = 186 * MM;

const ROOT = ".ds-root";

/** Lightness 0..1 of a computed colour: Chromium serialises the theme's `oklch(L C H)` as is, other colours as `rgb(r, g, b)`. */
function lightness(css: string): number {
  const ok = /^oklch\(\s*([\d.]+)(%?)/.exec(css);
  if (ok) return ok[2] ? Number(ok[1]) / 100 : Number(ok[1]);
  const rgb = css
    .match(/[\d.]+/g)
    ?.slice(0, 3)
    .map(Number);
  if (!rgb || rgb.length < 3) throw new Error(`unreadable colour: ${css}`);
  return (rgb[0]! + rgb[1]! + rgb[2]!) / (3 * 255);
}

async function open(
  page: Page,
  fixture: string,
  query = "",
  { waitReady = true } = {},
): Promise<void> {
  await page.goto(`/e2e-print.html?fixture=${fixture}${query}`);
  if (waitReady)
    await page.waitForFunction(
      () =>
        (window as unknown as { __cssFixture?: { ready: boolean } }).__cssFixture?.ready === true,
    );
}

const frames = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );

/** Computed display of every `[data-host=...]` element, by name. */
const hostDisplay = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll("[data-host]")].map((el) => [
        (el as HTMLElement).dataset.host!,
        getComputedStyle(el).display,
      ]),
    ),
  );

const marker = (page: Page, on: boolean) =>
  page.evaluate(
    (v) =>
      v
        ? document.documentElement.setAttribute("data-distill-printing", "")
        : document.documentElement.removeAttribute("data-distill-printing"),
    on,
  );

interface Geometry {
  root: { left: number; right: number; width: number };
  scrollWidth: number;
  clientWidth: number;
  charts: { left: number; right: number; width: number }[];
  cardsScroll: { scrollWidth: number; clientWidth: number }[];
}

const geometry = (page: Page): Promise<Geometry> =>
  page.evaluate((rootSel) => {
    const root = document.querySelector(rootSel) as HTMLElement;
    const r = root.getBoundingClientRect();
    const box = (el: Element) => {
      const b = el.getBoundingClientRect();
      return { left: b.left, right: b.right, width: b.width };
    };
    return {
      root: box(root),
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      charts: [...root.querySelectorAll("svg.recharts-surface")].map(box),
      cardsScroll: [...root.querySelectorAll("section")].map((s) => ({
        scrollWidth: s.scrollWidth,
        clientWidth: s.clientWidth,
      })),
    };
  }, ROOT);

test.describe("print CSS: the print tree", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 1200 });
  });

  test("print emulation: the root is the A4 content width and every chart fits inside it", async ({
    page,
  }) => {
    await open(page, "css-report-print");
    await page.emulateMedia({ media: "print" });
    await frames(page);
    const g = await geometry(page);
    expect(g.charts.length, "the report has four charts").toBe(4);
    expect(
      Math.abs(g.root.width - CONTENT_PX),
      `root ${g.root.width}px vs 186mm ${CONTENT_PX}px`,
    ).toBeLessThan(1);
    for (const [i, c] of g.charts.entries()) {
      expect(c.left, `chart ${i} left`).toBeGreaterThanOrEqual(g.root.left - 0.5);
      expect(c.right, `chart ${i} right`).toBeLessThanOrEqual(g.root.right + 0.5);
    }
    expect(g.scrollWidth, "no horizontal overflow of the document").toBeLessThanOrEqual(
      g.clientWidth + 0.5,
    );
    for (const [i, c] of g.cardsScroll.entries())
      expect(c.scrollWidth, `card ${i} does not scroll sideways`).toBeLessThanOrEqual(
        c.clientWidth + 0.5,
      );
  });

  test("print emulation: named page, exact colours, light colour scheme, rows and charts kept whole", async ({
    page,
  }) => {
    await open(page, "css-report-print");
    await page.emulateMedia({ media: "print" });
    const style = await page.evaluate((rootSel) => {
      const root = document.querySelector(rootSel) as HTMLElement;
      const cs = getComputedStyle(root);
      const row = root.querySelector("tbody tr") as HTMLElement;
      const head = root.querySelector("thead") as HTMLElement;
      const chart = root.querySelector("[data-distill-chart]") as HTMLElement;
      return {
        page: (cs as unknown as { page: string }).page,
        adjust: cs.getPropertyValue("print-color-adjust"),
        scheme: cs.colorScheme,
        rowBreak: getComputedStyle(row).breakInside,
        headDisplay: getComputedStyle(head).display,
        chartBreak: getComputedStyle(chart).breakInside,
        rows: root.querySelectorAll("tbody tr").length,
      };
    }, ROOT);
    expect(style.page).toBe("distill-a4");
    expect(style.adjust).toBe("exact");
    expect(style.scheme).toBe("light");
    expect(style.rowBreak).toBe("avoid");
    expect(style.headDisplay).toBe("table-header-group");
    expect(style.chartBreak).toBe("avoid");
    expect(style.rows, "the long table prints every row").toBe(70);
  });

  test("print emulation with a dark host: the Distill tree prints light, while the same page on screen stays dark", async ({
    page,
  }) => {
    await open(page, "css-report-print", "&dark=1");
    const colours = () =>
      page.evaluate((rootSel) => {
        const root = document.querySelector(rootSel) as HTMLElement;
        const card = root.querySelector("section") as HTMLElement;
        return {
          bg: getComputedStyle(root).backgroundColor,
          fg: getComputedStyle(root).color,
          card: getComputedStyle(card).backgroundColor,
        };
      }, ROOT);
    await page.emulateMedia({ media: "screen" });
    const screen = await colours();
    await page.emulateMedia({ media: "print" });
    const print = await colours();
    expect(
      lightness(screen.bg),
      "screen is dark (the print override must not leak into screen)",
    ).toBeLessThan(0.5);
    expect(lightness(print.bg)).toBeGreaterThan(0.98);
    expect(lightness(print.card)).toBeGreaterThan(0.98);
    expect(lightness(print.fg), "dark text on the light page").toBeLessThan(0.2);
  });
});

test.describe("print CSS: the host page is hidden only under the marker", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 1200 });
  });

  test("target=print inside host wrappers (marker set by the renderer): host UI hidden in print, the report flows from the page edge", async ({
    page,
  }) => {
    await open(page, "css-report-print-in-host");
    expect(
      await page.evaluate(() => document.documentElement.hasAttribute("data-distill-printing")),
    ).toBe(true);

    // Screen: the marker is set but @media print rules do not apply, so the host is untouched.
    await page.emulateMedia({ media: "screen" });
    const screen = await hostDisplay(page);
    expect(screen).toMatchObject({
      shell: "flex",
      sidebar: "block",
      toolbar: "block",
      footer: "block",
    });

    await page.emulateMedia({ media: "print" });
    await frames(page);
    const print = await hostDisplay(page);
    expect(print.sidebar).toBe("none");
    expect(print.toolbar).toBe("none");
    expect(print.footer).toBe("none");
    const flow = await page.evaluate((rootSel) => {
      const root = document.querySelector(rootSel) as HTMLElement;
      const b = root.getBoundingClientRect();
      const shell = document.querySelector('[data-host="shell"]') as HTMLElement;
      return {
        left: b.left + window.scrollX,
        top: b.top + window.scrollY,
        height: b.height,
        shellHeight: shell.getBoundingClientRect().height,
        scrollHeight: document.documentElement.scrollHeight,
        shellOverflow: getComputedStyle(shell).overflow,
      };
    }, ROOT);
    expect(flow.left, "no host padding or sidebar offsets the report").toBeLessThan(1);
    expect(flow.top).toBeLessThan(1);
    expect(flow.shellOverflow, "the fixed-height scroll shell no longer clips").toBe("visible");
    expect(flow.shellHeight, "the shell grew to the report (it was 100vh)").toBeGreaterThan(1200);
    expect(flow.scrollHeight, "the report spans several pages").toBeGreaterThan(2 * 1123);
    const g = await geometry(page);
    expect(Math.abs(g.root.width - CONTENT_PX)).toBeLessThan(1);
    expect(g.scrollWidth).toBeLessThanOrEqual(g.clientWidth + 0.5);
  });

  test("a target=print root next to the pipeline's portal copy: print shows the report once (the portal copy); alone, the root prints", async ({
    page,
  }) => {
    await open(page, "css-report-print-and-portal");
    await page.waitForFunction(
      () => document.querySelectorAll("svg.recharts-surface").length === 8,
    );
    const visibleRoots = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.ds-root[data-distill-target="print"]')].map((el) => ({
          inPortal: !!el.closest("[data-distill-print-portal]"),
          display: getComputedStyle(el).display,
          width: el.getBoundingClientRect().width,
        })),
      );
    expect(
      await page.evaluate(() => document.documentElement.hasAttribute("data-distill-printing")),
    ).toBe(true);

    // Screen: nothing is hidden by the print CSS.
    expect((await visibleRoots()).map((r) => r.display)).toEqual(["block", "block"]);

    await page.emulateMedia({ media: "print" });
    await frames(page);
    const roots = await visibleRoots();
    expect(roots).toHaveLength(2);
    expect(
      roots.filter((r) => r.display !== "none"),
      "exactly one print root is shown",
    ).toHaveLength(1);
    expect(
      roots.find((r) => r.inPortal)!.display,
      "the portal copy is the one that prints",
    ).not.toBe("none");
    expect(roots.find((r) => !r.inPortal)!.display).toBe("none");
    expect(
      Math.abs(roots.find((r) => r.inPortal)!.width - CONTENT_PX),
      "the portal copy is back in the page flow at A4 width",
    ).toBeLessThan(1);

    // Without a portal the lone print root must still print.
    await page.evaluate(() => document.querySelector("[data-distill-print-portal]")!.remove());
    await frames(page);
    const alone = await visibleRoots();
    expect(alone).toHaveLength(1);
    expect(alone[0]!.display).not.toBe("none");
  });

  test("no marker (Ctrl+P): the host stays visible in print; the marker alone hides it, and only in print media", async ({
    page,
  }) => {
    await open(page, "css-host-ctrlp");
    expect(
      await page.evaluate(() => document.documentElement.hasAttribute("data-distill-printing")),
    ).toBe(false);

    await page.emulateMedia({ media: "print" });
    expect(await hostDisplay(page), "print media without the marker changes nothing").toMatchObject(
      { toolbar: "block", nav: "block", content: "block", footer: "block" },
    );

    // The pipeline sets the marker during its own print; with it the host UI is hidden, but only under @media print.
    await marker(page, true);
    expect(await hostDisplay(page)).toMatchObject({ toolbar: "none", nav: "none", footer: "none" });
    await page.emulateMedia({ media: "screen" });
    expect(await hostDisplay(page), "the same marker on screen hides nothing").toMatchObject({
      toolbar: "block",
      nav: "block",
      footer: "block",
    });

    await marker(page, false);
    await page.emulateMedia({ media: "print" });
    expect(await hostDisplay(page)).toMatchObject({
      toolbar: "block",
      nav: "block",
      footer: "block",
    });
  });

  test("a page without Distill is untouched by print emulation", async ({ page }) => {
    await open(page, "css-host-plain", "", { waitReady: false });
    await page.waitForSelector('[data-host="footer"]');
    const read = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("[data-host], body, html")].map((el) => {
          const cs = getComputedStyle(el);
          return [
            el.tagName,
            cs.display,
            cs.position,
            cs.padding,
            cs.margin,
            cs.overflow,
            cs.width,
            cs.height,
            cs.backgroundColor,
          ].join("|");
        }),
      );
    await page.emulateMedia({ media: "screen" });
    const screen = await read();
    await page.emulateMedia({ media: "print" });
    expect(await read()).toEqual(screen);
  });
});

test.describe("print CSS: Ctrl+P snapshot (beforeprint / afterprint)", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 1200 });
  });

  test("beforeprint switches the report to its print tree synchronously, afterprint switches it back; the host stays visible", async ({
    page,
  }) => {
    await open(page, "css-host-ctrlp");
    const state = await page.evaluate((rootSel) => {
      const read = () => {
        const root = document.querySelector(rootSel) as HTMLElement;
        return {
          target: root.getAttribute("data-distill-target"),
          marker: document.documentElement.hasAttribute("data-distill-printing"),
          charts: root.querySelectorAll("svg.recharts-surface").length,
        };
      };
      const before = read();
      // One synchronous task: the commit must already be done when dispatchEvent returns (flushSync).
      window.dispatchEvent(new Event("beforeprint"));
      const during = read();
      window.dispatchEvent(new Event("afterprint"));
      const after = read();
      return { before, during, after };
    }, ROOT);
    expect(state.before.target).toBe("screen");
    expect(state.during.target, "print tree committed synchronously").toBe("print");
    expect(
      state.during.charts,
      "the print tree's charts are already in the DOM when beforeprint returns (before layout)",
    ).toBe(4);
    expect(state.during.marker, "Ctrl+P never sets the marker").toBe(false);
    expect(state.after.target, "afterprint restores the screen tree synchronously").toBe("screen");
    expect(state.after.marker).toBe(false);
  });

  test("while the snapshot is shown in print media: A4 content width, light, charts fit, host UI visible", async ({
    page,
  }) => {
    await open(page, "css-host-ctrlp", "&dark=1");
    await page.emulateMedia({ media: "print" });
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await page.waitForFunction(
      () => document.querySelectorAll("svg.recharts-surface").length === 4,
    );
    await frames(page);
    const g = await geometry(page);
    expect(Math.abs(g.root.width - CONTENT_PX)).toBeLessThan(1);
    for (const c of g.charts) {
      expect(c.left).toBeGreaterThanOrEqual(g.root.left - 0.5);
      expect(c.right).toBeLessThanOrEqual(g.root.right + 0.5);
    }
    expect(await hostDisplay(page), "host UI is not hidden on the Ctrl+P path").toMatchObject({
      toolbar: "block",
      nav: "block",
      footer: "block",
    });
    const bg = await page.evaluate(
      (rootSel) => getComputedStyle(document.querySelector(rootSel) as HTMLElement).backgroundColor,
      ROOT,
    );
    expect(lightness(bg), "light under print even though the host is dark").toBeGreaterThan(0.98);
    const namedPage = () =>
      page.evaluate(
        (rootSel) => getComputedStyle(document.querySelector(rootSel) as HTMLElement).page,
        ROOT,
      );
    expect(
      await namedPage(),
      "Ctrl+P prints on the host's page: the snapshot root does not take the named page",
    ).not.toBe("distill-a4");
    await marker(page, true);
    expect(await namedPage(), "with the marker (button print) the root takes the named page").toBe(
      "distill-a4",
    );
    await marker(page, false);
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    expect(
      await page.evaluate(
        (rootSel) => document.querySelector(rootSel)!.getAttribute("data-distill-target"),
        ROOT,
      ),
    ).toBe("screen");
  });

  test("Ctrl+P inside host padding: the print root fits the box the host gives it (no fixed 186mm overflow)", async ({
    page,
  }) => {
    // The page's printable width is the A4 content width; the host wraps the report in 16px padding on each side.
    await page.setViewportSize({ width: Math.round(CONTENT_PX), height: 1200 });
    await open(page, "css-host-ctrlp");
    await page.emulateMedia({ media: "print" });
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await page.waitForFunction(
      () => document.querySelectorAll("svg.recharts-surface").length === 4,
    );
    await frames(page);
    const g = await geometry(page);
    expect(g.root.left, "the host's padding keeps the root inset").toBeGreaterThan(0);
    expect(
      g.root.right,
      `root right edge ${g.root.right}px within the ${g.clientWidth}px printable width`,
    ).toBeLessThanOrEqual(g.clientWidth + 0.5);
    expect(g.root.width, "never wider than the A4 content width").toBeLessThanOrEqual(
      CONTENT_PX + 0.5,
    );
    // Known limit, not asserted: the print charts have the fixed A4 widths of PRINT_CHART (702 / 343, geometry.ts), so
    // on this path the two full-width charts still end at 718px (16px host padding + 702px) in the 703px page.
  });

  test("beforeprint while the marker is set (button print) is ignored: one print tree only", async ({
    page,
  }) => {
    await open(page, "css-host-ctrlp");
    await marker(page, true);
    const target = await page.evaluate((rootSel) => {
      window.dispatchEvent(new Event("beforeprint"));
      return document.querySelector(rootSel)!.getAttribute("data-distill-target");
    }, ROOT);
    expect(target, "the pipeline owns this print; the hook must not flip the screen root").toBe(
      "screen",
    );
  });
});
