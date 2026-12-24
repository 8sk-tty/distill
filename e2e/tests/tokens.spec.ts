// M7 spacing and type tokens (design m7.md 3.3): the computed sizes of every place that reads a token, on a
// comfortable and a compact screen, in a Ctrl+P print, with a host's --distill-* and on slides.
import { expect, type Page, test } from "@playwright/test";

const DOC_PATH = "/tokens-doc.json";
const md = (id: string, content: string, title?: string) => ({
  id,
  type: "markdown",
  ...(title && { title }),
  props: { content },
});
const stack = (gap: "sm" | "md" | "lg") => ({
  id: `stack-${gap}`,
  type: "stack",
  props: { gap },
  children: [md(`${gap}-a`, `${gap} a`), md(`${gap}-b`, `${gap} b`)],
});
const DOC = {
  version: "1",
  meta: { title: "Tokens", locale: "en-US" },
  datasets: {
    sales: {
      type: "inline",
      columns: [
        { key: "region", label: "Region", type: "string" },
        { key: "sales", label: "Sales", type: "number" },
      ],
      rows: [
        { region: "East", sales: 1 },
        { region: "West", sales: 2 },
      ],
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "two",
        type: "section",
        title: "Level two",
        children: [
          {
            id: "three",
            type: "section",
            title: "Level three",
            children: [
              {
                ...md("md", "# MD one\n\n## MD two\n\n### MD three\n\nBody text", "Card title"),
                description: "Card description",
              },
              {
                id: "kpi",
                type: "kpi_grid",
                props: {
                  items: [
                    { label: "Orders", value: 4242 },
                    { label: "Users", value: 17 },
                  ],
                },
              },
              { id: "call", type: "callout", props: { tone: "info", body: "Callout body" } },
            ],
          },
        ],
      },
      stack("sm"),
      stack("md"),
      stack("lg"),
      {
        id: "rep",
        type: "repeat",
        dataset: "sales",
        props: { by: "region", template: { id: "rows", type: "table", props: {} } },
      },
    ],
  },
};

const SCREEN = "[data-distill-root]";
const PRINT = '.ds-root[data-distill-target="print"]';
const MM = 96 / 25.4;

interface Open {
  mode?: "dashboard" | "report" | "slides";
  density?: "compact";
  css?: string;
  print?: boolean;
  target?: "print";
  preview?: boolean;
  className?: string;
}

async function open(
  page: Page,
  { mode = "dashboard", density, css, print, target, preview, className }: Open = {},
) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: DOC }));
  const query = new URLSearchParams({
    docUrl: DOC_PATH,
    mode,
    ...(density && { density }),
    ...(target && { target }),
    ...(preview && { pagePreview: "1" }),
    ...(className && { className }),
  });
  await page.goto(`/e2e.html?${query}`);
  await expect(page.locator(SCREEN).first()).toHaveAttribute("data-distill-ready", "true");
  if (css) await page.addStyleTag({ content: css });
  if (print) {
    await page.emulateMedia({ media: "print" });
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await expect(page.locator(PRINT).first()).toBeAttached();
  }
}

/** Computed sizes of every place under `root`, keyed by the role. */
async function sizes(page: Page, root: string) {
  return page.locator(root).evaluate((el) => {
    const q = (selector: string) => {
      const found = el.querySelector(selector);
      if (!found) throw new Error(`no ${selector}`);
      return getComputedStyle(found);
    };
    const block = (id: string) => `[data-distill-block="${id}"]`;
    const font = (s: CSSStyleDeclaration) => `${s.fontSize}/${s.lineHeight}`;
    const byText = (text: string) => {
      const found = [...el.querySelectorAll("*")].find((e) =>
        [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim() === text),
      );
      if (!found) throw new Error(`no text ${text}`);
      return font(getComputedStyle(found));
    };
    /** The gap of the nearest flex or grid container around a block. */
    const gapAround = (id: string) => {
      for (let e = el.querySelector(block(id))?.parentElement; e; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (/flex|grid/.test(s.display) && s.rowGap !== "normal") return s.rowGap;
      }
      throw new Error(`no gap around ${id}`);
    };
    const pad = (selector: string) => {
      const s = q(selector);
      return `${s.paddingTop} ${s.paddingLeft}`;
    };
    return {
      space: {
        card: pad(`${block("md")} [data-ds-card]`),
        kpiItem: pad(`${block("kpi")} [class*="ds:px-"]`),
        callout: pad(`${block("call")} aside`),
        kpiGrid: q(`${block("kpi")} ul`).rowGap,
        grid: gapAround("two"),
        section: gapAround("md"),
        stackSm: gapAround("sm-a"),
        stackMd: gapAround("md-a"),
        stackLg: gapAround("lg-a"),
        repeat: q(`${block("rep")} [style*="gap"]`).rowGap,
      },
      type: {
        h2: font(q(`${block("two")} h2`)),
        h3: font(q(`${block("three")} h3`)),
        cardTitle: byText("Card title"),
        md1: byText("MD one"),
        md2: byText("MD two"),
        md3: byText("MD three"),
        body: byText("Body text"),
        kpiValue: byText("4,242"),
      },
    };
  });
}

/** "11.3386px 0px" -> [11.34, 0]: mm sizes are not whole px. */
const px = (value: string) => value.split(" ").map((v) => Math.round(parseFloat(v) * 100) / 100);
const rounded = (space: Record<string, string>) =>
  Object.fromEntries(Object.entries(space).map(([k, v]) => [k, px(v)]));

/** The spacing of every role for a card padding and a grid gap. */
function spacing(padding: number, gap: number, cardInline = padding) {
  const r = (n: number) => Math.round(n * 100) / 100;
  return {
    card: [r(padding), r(cardInline)],
    kpiItem: [r(padding * 0.625), r(padding * 0.75)],
    callout: [r(padding * 0.75), r(padding)],
    kpiGrid: [r(gap / 2)],
    grid: [r(gap)],
    section: [r(gap)],
    stackSm: [r(gap / 2)],
    stackMd: [r(gap)],
    stackLg: [r(gap * 1.5)],
    repeat: [r(gap)],
  };
}
function near(actual: Record<string, string>, expected: ReturnType<typeof spacing>) {
  const got = rounded(actual);
  for (const [role, values] of Object.entries(expected))
    values.forEach((v, i) =>
      // Chromium snaps layout values to 1/64 px
      expect(Math.abs(got[role]![i]! - v), `${role}: ${actual[role]} ~ ${v}`).toBeLessThan(0.05),
    );
}

const TYPE = {
  h2: "20px/27.5px",
  h3: "18px/24.75px",
  cardTitle: "16px/22px",
  md1: "20px/28px",
  md2: "18px/28px",
  md3: "16px/24px",
  body: "16px/26px",
  kpiValue: "20px/25px",
};

test("comfortable screen: the sizes of v0.6", async ({ page }) => {
  await open(page);
  const s = await sizes(page, SCREEN);
  near(s.space, spacing(16, 16));
  expect(s.type).toEqual(TYPE);
});

test("compact screen: padding and gap narrow, type does not", async ({ page }) => {
  await open(page, { density: "compact" });
  const s = await sizes(page, SCREEN);
  near(s.space, spacing(12, 12));
  expect(s.type).toEqual(TYPE);
});

test("compact and Ctrl+P: 3mm and 4mm, type as on screen", async ({ page }) => {
  await open(page, { density: "compact", print: true });
  const s = await sizes(page, PRINT);
  near(s.space, spacing(3 * MM, 4 * MM, 0));
  expect(s.type).toEqual(TYPE);
});

const SPACE_40 = ":root { --distill-card-padding: 40px; --distill-grid-gap: 40px }";

for (const density of [undefined, "compact"] as const) {
  test(`a host's --distill-* wins on screen (${density ?? "comfortable"}) and not in print`, async ({
    page,
  }) => {
    await open(page, { density, css: SPACE_40 });
    near((await sizes(page, SCREEN)).space, spacing(40, 40));
    await page.emulateMedia({ media: "print" });
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await expect(page.locator(PRINT)).toBeAttached();
    near((await sizes(page, PRINT)).space, spacing(3 * MM, 4 * MM, 0));
  });
}

const TYPE_HOST = `:root {
  --distill-font-size: 20px; --distill-line-height: 2; --distill-heading-line-height: 3;
  --distill-h2-size: 30px; --distill-h3-size: 26px; --distill-h4-size: 22px; --distill-kpi-value-size: 40px;
}`;

test("a host's type tokens reach the screen and not print", async ({ page }) => {
  await open(page, { css: TYPE_HOST });
  expect((await sizes(page, SCREEN)).type).toEqual({
    h2: "30px/90px",
    h3: "26px/78px",
    cardTitle: "22px/66px",
    md1: "30px/90px",
    md2: "26px/78px",
    md3: "22px/66px",
    body: "20px/40px",
    kpiValue: "40px/50px",
  });
  await page.emulateMedia({ media: "print" });
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.locator(PRINT)).toBeAttached();
  expect((await sizes(page, PRINT)).type).toEqual(TYPE);
});

/** Spacing and type of everything on the first slide drawn under `scope`. */
const slide = (page: Page, scope: string) =>
  page
    .locator(`${scope} [data-distill-slide="0"]`)
    .first()
    .evaluate((el) =>
      [el, ...el.querySelectorAll("*")]
        .filter((e) => !e.closest("svg"))
        .map((e) => {
          const s = getComputedStyle(e);
          return `${e.localName} ${s.padding} | ${s.gap} | ${s.fontSize}/${s.lineHeight}`;
        }),
    );

const HOST = `${SPACE_40} ${TYPE_HOST} body { font-size: 20px }`;

test("slides keep fixed sizes: compact, a host's tokens and a 20px host change nothing", async ({
  page,
}) => {
  await open(page, { mode: "slides" });
  const plain = await slide(page, SCREEN);
  expect(plain[0]).toContain("16px/24px");
  await open(page, { mode: "slides", density: "compact" });
  expect(await slide(page, SCREEN)).toEqual(plain);
  await open(page, { mode: "slides", css: HOST });
  expect(await slide(page, SCREEN)).toEqual(plain);
});

test("slides keep fixed sizes in print too", async ({ page }) => {
  await open(page, { mode: "slides", print: true });
  const plain = await slide(page, PRINT);
  expect(plain[0]).toContain("16px/24px");
  await open(page, { mode: "slides", density: "compact", css: HOST, print: true });
  expect(await slide(page, PRINT)).toEqual(plain);
});

test("a nested .ds-root on a slide keeps the slide's sizes", async ({ page }) => {
  await open(page, { mode: "slides", css: SPACE_40 });
  const inner = await page
    .locator('[data-distill-slide="0"]')
    .first()
    .evaluate((el) => {
      const root = el.appendChild(document.createElement("div"));
      root.className = "ds-root";
      root.dataset.dsDensity = "compact";
      const s = getComputedStyle(root);
      return [s.getPropertyValue("--ds-card-padding"), s.getPropertyValue("--ds-grid-gap")];
    });
  expect(inner).toEqual(["1rem", "16px"]);
});

const PREVIEW = "[data-distill-preview-content]";
const PREVIEW_ROOT = `${PREVIEW} ${PRINT}`;

/** Font size of the print root, and font of its body text. */
const rootAndBody = (page: Page, root: string) =>
  page
    .locator(root)
    .first()
    .evaluate((el) => {
      const body = [...el.querySelectorAll("p")].find((p) => p.textContent === "Body text");
      if (!body) throw new Error("no body text");
      const s = getComputedStyle(body);
      return [getComputedStyle(el).fontSize, `${s.fontSize}/${s.lineHeight}`];
    });

test("the print root's text is 1rem in the preview, under Ctrl+P and as target=print", async ({
  page,
}) => {
  const css =
    ":root { --distill-font-size: 20px; --distill-line-height: 2 } body { font-size: 20px }";
  const expected = ["16px", "16px/26px"];
  await open(page, { mode: "report", preview: true, css });
  await expect(page.locator(PREVIEW_ROOT)).toBeAttached();
  expect(await rootAndBody(page, PREVIEW_ROOT)).toEqual(expected);
  await open(page, { mode: "report", css, print: true });
  expect(await rootAndBody(page, PRINT)).toEqual(expected);
  await page.emulateMedia({ media: "screen" });
  await open(page, { mode: "report", css, target: "print" });
  expect(await rootAndBody(page, PRINT)).toEqual(expected);
});

test("the preview's cover is 1rem too", async ({ page }) => {
  await page.goto("/e2e.html?sample=clean/m4-page-cover&mode=report&pagePreview=1");
  await expect(page.locator(SCREEN).first()).toHaveAttribute("data-distill-ready", "true");
  await page.addStyleTag({ content: ":root { --distill-font-size: 20px }" });
  const roots = page.locator(`${PREVIEW} .ds-root`);
  await expect(roots).toHaveCount(2);
  expect(await roots.evaluateAll((all) => all.map((e) => getComputedStyle(e).fontSize))).toEqual([
    "16px",
    "16px",
  ]);
});

/** Card title and description sizes, and the side padding, of the titled card on a slide under `scope`. */
const slideCard = (page: Page, scope: string) =>
  page
    .locator(`${scope} [data-distill-slide] [data-distill-block="md"] [data-ds-card]`)
    .first()
    .evaluate((el) => {
      const size = (text: string) => {
        const found = [...el.querySelectorAll("*")].find(
          (e) => e.children.length === 0 && e.textContent === text,
        );
        if (!found) throw new Error(`no ${text}`);
        return parseFloat(getComputedStyle(found).fontSize);
      };
      return {
        title: size("Card title"),
        description: size("Card description"),
        padding: getComputedStyle(el).paddingLeft,
      };
    });

test("slides scale as a whole with the root font size, on screen and in print", async ({
  page,
}) => {
  await open(page, { mode: "slides" });
  const at16 = await slideCard(page, SCREEN);
  const css = "html { font-size: 20px }";
  await open(page, { mode: "slides", css });
  const at20 = await slideCard(page, SCREEN);
  expect(at20.title / at20.description).toBeCloseTo(at16.title / at16.description, 5);
  expect(at20.padding).toBe("20px");
  await open(page, { mode: "slides", css, print: true });
  expect(await slideCard(page, PRINT)).toEqual(at20);
});

test("target=print on screen has the print spacing, whatever the host sets", async ({ page }) => {
  await open(page, { target: "print", css: ":root { --distill-grid-gap: 40px }" });
  near((await sizes(page, PRINT)).space, spacing(3 * MM, 4 * MM, 0));
});

test("target=print on screen: a half-width chart stays inside its column", async ({ page }) => {
  await page.setViewportSize({ width: 719, height: 900 });
  await page.goto("/e2e.html?sample=clean/m4-page-half-width&mode=report&target=print");
  await expect(page.locator(SCREEN).first()).toHaveAttribute("data-distill-ready", "true");
  await page.addStyleTag({ content: ":root { --distill-grid-gap: 40px }" });
  await expect(page.locator(`${PRINT} svg.recharts-surface`).first()).toBeVisible();
  const charts = await page.locator(PRINT).evaluate((root) =>
    [...root.querySelectorAll("svg.recharts-surface")]
      .filter((svg) => svg.getBoundingClientRect().width > 100)
      .map((svg) => {
        let cell: Element = svg;
        while (cell.parentElement && getComputedStyle(cell.parentElement).display !== "grid")
          cell = cell.parentElement;
        const c = cell.getBoundingClientRect();
        return {
          over: svg.getBoundingClientRect().right - c.right,
          half: c.width < root.getBoundingClientRect().width * 0.6,
          gap: getComputedStyle(cell.parentElement!).columnGap,
        };
      }),
  );
  const half = charts.filter((c) => c.half);
  expect(half.length).toBeGreaterThan(0);
  for (const c of half) {
    expect(c.over).toBeLessThanOrEqual(0.5);
    expect(Math.abs(parseFloat(c.gap) - 4 * MM)).toBeLessThan(0.05);
  }
});

/** The tokens and font size of a `.ds-root` that a custom block renders inside 13px text under `selector`. */
const nestedRoot = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const wrapper = el.appendChild(document.createElement("div"));
      wrapper.style.fontSize = "13px";
      const root = wrapper.appendChild(document.createElement("div"));
      root.className = "ds-root";
      const s = getComputedStyle(root);
      return [
        s.getPropertyValue("--ds-card-padding"),
        s.getPropertyValue("--ds-h2-size"),
        s.fontSize,
      ];
    });

const NESTED_HOST = ":root { --distill-card-padding: 40px; --distill-h2-size: 30px }";

test("a nested .ds-root keeps the print values in the print tree and the preview", async ({
  page,
}) => {
  const expected = ["3mm", "1.25rem", "13px"];
  await open(page, { mode: "report", css: NESTED_HOST, print: true });
  expect(await nestedRoot(page, `${PRINT} [data-ds-card]`)).toEqual(expected);
  await page.emulateMedia({ media: "screen" });
  await open(page, { mode: "report", css: NESTED_HOST, preview: true });
  expect(await nestedRoot(page, `${PREVIEW_ROOT} [data-ds-card]`)).toEqual(expected);
});

test("a nested .ds-root on a printed slide keeps the slide's sizes", async ({ page }) => {
  await open(page, { mode: "slides", css: NESTED_HOST, print: true });
  const [padding, h2] = await nestedRoot(page, `${PRINT} [data-distill-slide="0"]`);
  expect([padding, h2]).toEqual(["1rem", "1.25rem"]);
});

/** Padding of the card, the KPI card and the gaps that a root font size scales (the block grid gap is in px). */
async function scaled(page: Page) {
  const s = (await sizes(page, SCREEN)).space;
  const cardGap = await page
    .locator(`${SCREEN} [data-distill-block="md"] [data-ds-card]`)
    .evaluate((el) => getComputedStyle(el).rowGap);
  return [s.card, s.kpiItem, cardGap, s.kpiGrid, s.grid];
}

test("screen spacing follows the root font size, as in v0.6", async ({ page }) => {
  const css = "html { font-size: 20px }";
  await open(page, { css });
  expect(await scaled(page)).toEqual(["20px 20px", "12.5px 15px", "15px", "10px", "16px"]);
  await open(page, { css, density: "compact" });
  expect(await scaled(page)).toEqual(["15px 15px", "9.375px 11.25px", "15px", "7.5px", "12px"]);
});

test("a nested .ds-root on a slide inherits its font size", async ({ page }) => {
  await open(page, { mode: "slides", css: NESTED_HOST });
  const screen = await nestedRoot(page, `${SCREEN} [data-distill-slide="0"]`);
  expect(screen).toEqual(["1rem", "1.25rem", "13px"]);
  await open(page, { mode: "slides", css: NESTED_HOST, print: true });
  const print = await nestedRoot(page, `${PRINT} [data-distill-slide="0"]`);
  expect(print).toEqual(["1rem", "1.25rem", "13px"]);
});

test("a host class that sizes the root wins until --distill-font-size is set", async ({ page }) => {
  // The host's layer order must come before the library's stylesheet, so it goes into the page's own <head>.
  const host =
    "@layer theme, base, components, distill, utilities; @layer components { .report { font-size: 14px } }";
  await page.route(/\/e2e\.html/, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace("<head>", `<head><style>${host}</style>`);
    await route.fulfill({ response, body });
  });
  const fontSize = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).fontSize);
  await open(page, { className: "report" });
  expect(await fontSize(SCREEN)).toBe("14px");
  expect((await nestedRoot(page, `${SCREEN} [data-ds-card]`))[2]).toBe("13px");
  await page.addStyleTag({ content: ":root { --distill-font-size: 18px }" });
  expect(await fontSize(SCREEN)).toBe("18px");
  await open(page, { mode: "report", className: "report", print: true });
  expect(await fontSize(PRINT)).toBe("16px");
});
