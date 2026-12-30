// Text cut with "…" (design v1/m8.md 3.10). A4 print wraps it (all three print routes); slides and the
// screen keep "…"; a touch or pen press on a cut text of a table or a table card opens a box with it.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";

const DOC_PATH = "/e2e-fixtures/m8-full-text.json";
const ROOT = "[data-distill-root]";
const READY = '[data-distill-root][data-distill-ready="true"]';
const BOX = "[data-distill-full-text]";
const SCROLLER = "[data-distill-table-scroller]";
const COPY = "[data-distill-print-copy]";
const PRINT_TREE = '[data-distill-root][data-distill-target="print"]';

const LONG_JA =
  "東京都千代田区の本社ビルで開催した四半期ごとの事業報告会に参加した全拠点の担当者による改善提案のまとめ";
const UNBROKEN = "SKU-" + "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".repeat(3);
const LONG_GROUP = `${LONG_JA}（東日本の拠点のグループ）`;
const LONG_TOTAL = `${LONG_JA}（全拠点の合計）`;
const LONG_HEADER = "担当者が自由に記入した備考と、その後の対応の状況をまとめて書く長い見出しの列";

const columns = [
  { key: "name", label: "名称", type: "string" },
  { key: "note", label: LONG_HEADER, type: "string" },
  { key: "code", label: "Code", type: "string" },
  { key: "team", label: "Team", type: "string" },
  { key: "sales", label: "Sales", type: "number" },
];
const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    name: `Item ${i + 1}`,
    note: i % 2 === 0 ? LONG_JA : "ok",
    code: i === 0 ? UNBROKEN : `c${i}`,
    team: LONG_GROUP,
    sales: 1000 + i,
  }));

function doc(count = 3, props: object = {}) {
  return {
    version: "1",
    minRenderer: "0.7.0",
    meta: { title: "Full text", locale: "ja-JP" },
    datasets: { d: { type: "inline", columns, rows: rows(count) } },
    root: {
      id: "root",
      type: "grid",
      children: [
        {
          id: "t",
          type: "table",
          title: "Orders",
          dataset: "d",
          props: {
            columns: ["name", "note", "code", "sales"],
            totalRow: { label: LONG_TOTAL, values: { sales: 3003 } },
            groupBy: {
              field: "team",
              subtotals: [{ group: LONG_GROUP, values: { note: LONG_JA, sales: 3003 } }],
            },
            ...props,
          },
        },
      ],
    },
  };
}

async function open(page: Page, document: object = doc(), query = "") {
  await page.route(
    (url) => url.pathname === DOC_PATH,
    (route) => route.fulfill({ json: document }),
  );
  await page.goto(`/e2e.html?docUrl=${DOC_PATH}${query}`);
  await expect(page.locator(READY).first()).toBeAttached();
}

// ---------------------------------------------------------------------------------------
// Print
// ---------------------------------------------------------------------------------------

/** What is cut, wider than its cell or card, and how a number cell looks, in the table under `root`. */
const measure = (root: Locator) =>
  root.evaluate((el) => {
    const table = el.querySelector("table[data-distill-table]")!;
    const card = table.closest("[data-ds-card]")!.getBoundingClientRect();
    const cells = [...el.querySelectorAll<HTMLElement>("table th, table td")];
    const parts = cells.flatMap((c) => [c, ...c.querySelectorAll<HTMLElement>("span, bdi")]);
    return {
      cut: parts
        .filter((p) => getComputedStyle(p).textOverflow === "ellipsis" && p.clientWidth > 0)
        .filter((p) => p.scrollWidth > p.clientWidth)
        .map((p) => p.textContent!.slice(0, 20)),
      spills: cells
        .filter((c) => c.scrollWidth > c.clientWidth + 1)
        .map((c) => c.textContent!.slice(0, 20)),
      wide: [...el.querySelectorAll("table")].filter(
        (t) => t.getBoundingClientRect().right > card.right + 1,
      ).length,
      numbers: cells
        .filter((c) => c.tagName === "TD" && c.textContent === "1,000")
        .map((c) => {
          const s = getComputedStyle(c);
          return [s.fontVariantNumeric, s.textAlign, s.whiteSpace];
        }),
    };
  });

async function expectWhole(root: Locator) {
  await expect(root).toContainText(UNBROKEN);
  const result = await measure(root);
  expect(result.cut).toEqual([]);
  expect(result.spills).toEqual([]);
  expect(result.wide).toBe(0);
  expect(result.numbers).toEqual([["tabular-nums", "end", "nowrap"]]);
  // whole text has no title of its own
  for (const text of [LONG_HEADER, LONG_GROUP, LONG_TOTAL])
    await expect(root.locator(`table [title="${text}"]`)).toHaveCount(0);
}

for (const mode of ["dashboard", "report"]) {
  test.describe(`print, ${mode}: the whole text`, () => {
    test('direct target="print"', async ({ page }) => {
      await open(page, doc(), `&mode=${mode}&target=print`);
      await page.emulateMedia({ media: "print" });
      await expectWhole(page.locator(ROOT));
    });

    test("the print button's copy", async ({ page }) => {
      await page.addInitScript(() => {
        window.print = () => document.documentElement.setAttribute("data-e2e-printed", "");
      });
      await open(page, doc(), `&mode=${mode}`);
      await page.evaluate(
        () =>
          void (
            window as unknown as { __distillParent: { print(): unknown } }
          ).__distillParent.print(),
      );
      await expect(page.locator("html[data-e2e-printed]")).toBeAttached();
      await page.emulateMedia({ media: "print" });
      await expectWhole(page.locator(COPY));
    });

    test("Ctrl+P", async ({ page }) => {
      await open(page, doc(), `&mode=${mode}`);
      await page.emulateMedia({ media: "print" });
      await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
      await expectWhole(page.locator(PRINT_TREE));
    });
  });
}

test("print: the header repeats and every row is on some page when rows grow", async ({ page }) => {
  await open(page, doc(60), "&mode=report&target=print");
  const pages = parsePdf(await page.pdf({ preferCSSPageSize: true }));
  expect(pages.length).toBeGreaterThanOrEqual(3);
  const text = pages.map((p) => p.lines.map((l) => l.text).join(""));
  for (const t of text.slice(0, -1)) expect(t).toContain("Code");
  for (let i = 1; i <= 60; i++) expect(text.join("")).toContain(`Item ${i}`);
});

test("print: columns too narrow to wrap stay on one line", async ({ page }) => {
  const many = Array.from({ length: 20 }, (_, i) => ({
    key: `c${i}`,
    label: LONG_HEADER,
    type: "string",
  }));
  const document = {
    ...doc(),
    datasets: {
      d: {
        type: "inline",
        columns: many,
        rows: [Object.fromEntries(many.map((c) => [c.key, LONG_JA]))],
      },
    },
    root: {
      id: "root",
      type: "grid",
      children: [{ id: "t", type: "table", title: "Orders", dataset: "d" }],
    },
  };
  await open(page, document, "&mode=report&target=print");
  await page.emulateMedia({ media: "print" });
  const heights = await page
    .locator(`${ROOT} table[data-distill-table] tr`)
    .evaluateAll((all) => all.map((tr) => tr.getBoundingClientRect().height));
  expect(heights).toHaveLength(2);
  for (const height of heights) expect(height).toBeLessThan(60);
});

// Chromium repeats a header only while it is short against the page: 6 lines repeat on A4 portrait and
// landscape, the 14 lines of this label did not.
for (const paper of ["portrait", "landscape"]) {
  test(`print, ${paper}: a header label over 6 lines is cut and the header repeats`, async ({
    page,
  }) => {
    const label = "担当者が自由に記入した備考と対応の状況".repeat(3).slice(0, 55);
    const many = Array.from({ length: 8 }, (_, i) => ({
      key: `c${i}`,
      label: i === 1 ? label : `Col${i}`,
      type: "string",
    }));
    const body = Array.from({ length: 90 }, (_, r) =>
      Object.fromEntries(many.map((c, i) => [c.key, `v${r}-${i}`])),
    );
    const document = {
      ...doc(),
      datasets: { d: { type: "inline", columns: many, rows: body } },
      root: {
        id: "root",
        type: "grid",
        children: [{ id: "t", type: "table", title: "Orders", dataset: "d" }],
      },
    };
    await open(page, document, "&mode=report&target=print");
    if (paper === "landscape")
      await page.addStyleTag({ content: "@page distill-a4 { size: 297mm 210mm; margin: 12mm }" });
    await page.emulateMedia({ media: "print" });
    const head = page.locator(`${ROOT} thead`);
    // 6 lines of 20 px and the cell's padding
    expect((await head.boundingBox())!.height).toBeLessThan(140);
    await expect(head.locator(`th[title="${label}"]`)).toHaveCount(1);
    await expect(head.locator("th[title]")).toHaveCount(1);
    const pages = parsePdf(await page.pdf({ preferCSSPageSize: true }));
    expect(pages.length).toBeGreaterThanOrEqual(3);
    for (const p of pages) expect(p.lines.map((l) => l.text).join("")).toContain("Col0");
  });
}

for (const target of ["screen", "print"]) {
  test(`slides, ${target}: still one line with "…"`, async ({ page }) => {
    await open(page, doc(), `&mode=slides&target=${target}`);
    if (target === "print") await page.emulateMedia({ media: "print" });
    const cell = page.locator(`${ROOT} td[title="${LONG_JA}"]`).first();
    await expect(cell).toHaveCSS("text-overflow", "ellipsis");
    await expect(cell).toHaveCSS("white-space", "nowrap");
  });
}

test('the screen keeps "…" and the title, and a mouse click opens no box', async ({ page }) => {
  await open(page);
  const cell = page.locator(`td[title="${LONG_JA}"]`).first();
  await expect(cell).toHaveCSS("white-space", "nowrap");
  await cell.click();
  await expect(page.locator(BOX)).toHaveCount(0);
});

// ---------------------------------------------------------------------------------------
// Touch
// ---------------------------------------------------------------------------------------

test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 900, height: 600 } });

  const cellOf = (page: Page, text: string) => page.locator(`td[title="${text}"]`).first();
  const box = (page: Page) => page.locator(BOX);

  /** The box's text, that it is the only one, and that it is on top and inside the viewport. */
  async function expectBox(page: Page, text: string) {
    await expect(box(page)).toHaveCount(1);
    await expect(box(page)).toHaveText(text);
    await expect(box(page)).toHaveAttribute("aria-hidden", "true");
    const placed = await box(page).evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = (el.getRootNode() as Document).elementFromPoint(
        r.x + r.width / 2,
        r.y + r.height / 2,
      );
      return {
        inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
        onTop: el.contains(top),
        cut: el.scrollWidth > el.clientWidth,
      };
    });
    expect(placed).toEqual({ inside: true, onTop: true, cut: false });
  }

  test("a press on a cut cell opens the box, a second press closes it", async ({ page }) => {
    await open(page);
    const table = page.locator("table[data-distill-table]");
    const before = await table.boundingBox();
    await cellOf(page, LONG_JA).tap();
    await expectBox(page, LONG_JA);
    expect(await table.boundingBox()).toEqual(before);
    expect(await page.evaluate(() => document.activeElement?.closest("[popover]") ?? null)).toBe(
      null,
    );
    await cellOf(page, LONG_JA).tap();
    await expect(box(page)).toHaveCount(0);
  });

  test("header, group row and total row open too; one box at a time", async ({ page }) => {
    // cursor-less inline tables sort from the header button; a heading row and the total row have none
    await open(page, doc(3, { columns: ["note", "code", "sales"] }));
    // from the bottom up: an open box covers what is under its text
    await page.locator("tr[data-distill-total-row] th").tap();
    await expectBox(page, LONG_TOTAL);
    await cellOf(page, UNBROKEN).tap();
    await expectBox(page, UNBROKEN);
    // the group's row: its label, and the subtotal of the label column after it
    await page.locator("tr[data-distill-group-heading] th").first().tap();
    await expectBox(page, `${LONG_GROUP} ${LONG_JA}`);
  });

  test("a text that is not cut opens nothing, and a press on it closes the open box", async ({
    page,
  }) => {
    await open(page);
    await cellOf(page, "c1").tap();
    await expect(box(page)).toHaveCount(0);
    await cellOf(page, LONG_JA).tap();
    await expect(box(page)).toHaveCount(1);
    await cellOf(page, "c1").tap();
    await expect(box(page)).toHaveCount(0);
  });

  test("a press outside closes it; one inside does not", async ({ page }) => {
    await open(page);
    await cellOf(page, LONG_JA).tap();
    await box(page).tap();
    await expect(box(page)).toHaveCount(1);
    await page.locator("h3").first().tap();
    await expect(box(page)).toHaveCount(0);
  });

  test("Esc closes it and reaches nothing of the host", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      (window as { __escapes?: number }).__escapes = 0;
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") (window as { __escapes?: number }).__escapes! += 1;
      });
    });
    const escapes = () => page.evaluate(() => (window as { __escapes?: number }).__escapes);
    await cellOf(page, LONG_JA).tap();
    await expect(box(page)).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(box(page)).toHaveCount(0);
    expect(await escapes()).toBe(0);
    await page.keyboard.press("Escape");
    expect(await escapes()).toBe(1);
  });

  // Safari ends the composition before it sends the key that cancelled it: only keyCode 229 marks that key.
  test("the Esc of a conversion in the host's field leaves it open", async ({ page }) => {
    await open(page);
    await cellOf(page, LONG_JA).tap();
    await expect(box(page)).toHaveCount(1);
    const prevented = await page.evaluate(() => {
      const init = { key: "Escape", keyCode: 229, bubbles: true, cancelable: true };
      return !document.body.dispatchEvent(new KeyboardEvent("keydown", init));
    });
    expect(prevented).toBe(false);
    await expect(box(page)).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(box(page)).toHaveCount(0);
  });

  test("scrolling the table or the page closes it", async ({ page }) => {
    await open(page, doc(500));
    await cellOf(page, LONG_JA).tap();
    await expect(box(page)).toHaveCount(1);
    await page.locator(SCROLLER).evaluate((el) => el.scrollBy(0, 40));
    await expect(box(page)).toHaveCount(0);
    await page.addStyleTag({ content: "body { min-height: 300vh }" });
    await cellOf(page, LONG_JA).tap();
    await expect(box(page)).toHaveCount(1);
    await page.evaluate(() => window.scrollBy(0, 40));
    await expect(box(page)).toHaveCount(0);
  });

  test("scrolling a host's scroll element closes it", async ({ page }) => {
    await open(page);
    await page.addStyleTag({ content: "#root { height: 200px; overflow: auto }" });
    await cellOf(page, LONG_JA).tap();
    await expect(box(page)).toHaveCount(1);
    await page.locator("#root").evaluate((el) => el.scrollBy(0, 30));
    await expect(box(page)).toHaveCount(0);
  });

  test("it closes when its cell is no longer drawn", async ({ page }) => {
    await open(page);
    await cellOf(page, LONG_JA).tap();
    await expect(box(page)).toHaveCount(1);
    await cellOf(page, LONG_JA).evaluate((el) => (el.parentElement!.style.display = "none"));
    await expect(box(page)).toHaveCount(0);
  });

  test("it closes when something outside the renderer moves its text", async ({ page }) => {
    await open(page);
    await cellOf(page, LONG_JA).tap();
    await expect(box(page)).toHaveCount(1);
    await page.locator(ROOT).evaluate((el) => {
      const banner = document.createElement("div");
      banner.style.height = "40px";
      el.parentElement!.before(banner);
    });
    await expect(box(page)).toHaveCount(0);
  });

  test("a swipe that starts on a cut text opens nothing", async ({ page }) => {
    await open(page, doc(500));
    const r = (await cellOf(page, LONG_JA).boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    // Point by point: on Linux, `Input.synthesizeScrollGesture` sends no move between touch and lift.
    const swipe = async (distance: number) => {
      const at = (dy: number) => [{ x: r.x + 20, y: r.y + r.height / 2 - dy }];
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
      for (let dy = 10; dy <= distance; dy += 10)
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(dy) });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    // The same touch without a move is a tap and opens the box, so the swipe could have opened it too.
    // First, because a tap while the list still glides after a swipe only stops it.
    await swipe(0);
    await expect(box(page)).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(box(page)).toHaveCount(0);
    await swipe(80);
    await expect
      .poll(() => page.locator(SCROLLER).evaluate((el) => el.scrollTop))
      .toBeGreaterThan(0);
    await expect(box(page)).toHaveCount(0);
  });

  test("sort buttons and the detail toggle keep their own action", async ({ page }) => {
    await open(page, doc(3, { rowDetail: { columns: ["code"] }, groupBy: undefined }));
    await page.getByRole("button", { name: new RegExp(LONG_HEADER) }).tap();
    await expect(page.locator("th[aria-sort=ascending]")).toHaveCount(1);
    await expect(box(page)).toHaveCount(0);
    const toggle = page.locator("button[aria-expanded]").first();
    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(box(page)).toHaveCount(0);
  });

  test("a row that answers a press (onBlockClick) opens no box", async ({ page }) => {
    await open(page, doc(), "&blockClick=1");
    await page.locator(`tbody tr[tabindex] td[title="${LONG_JA}"]`).first().tap();
    await expect(box(page)).toHaveCount(0);
  });

  test("slides open nothing", async ({ page }) => {
    await open(page, doc(), "&mode=slides");
    await page.locator(`td[title="${LONG_JA}"]`).first().tap();
    await expect(box(page)).toHaveCount(0);
  });

  test("Ctrl+P leaves no box behind", async ({ page }) => {
    await open(page);
    await cellOf(page, LONG_JA).tap();
    await expect(box(page)).toHaveCount(1);
    await page.emulateMedia({ media: "print" });
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await expect(box(page)).toHaveCount(0);
  });

  for (const [name, query] of [
    ["right to left", "&dir=rtl"],
    ["shadcn theme, dark", "&theme=shadcn"],
    ["inside a shadow root", "&shadow=styled"],
  ] as const) {
    test(`${name}: the box is placed, styled and closes`, async ({ page }) => {
      if (name.includes("dark")) await page.emulateMedia({ colorScheme: "dark" });
      await open(page, doc(3), query);
      await cellOf(page, UNBROKEN).tap();
      await expect(box(page)).toHaveText(UNBROKEN);
      const look = await box(page).evaluate((el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return {
          inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight,
          wraps: el.scrollWidth <= el.clientWidth,
          borderStyle: s.borderTopStyle,
          direction: s.direction,
        };
      });
      expect(look).toEqual({
        inside: true,
        wraps: true,
        borderStyle: "solid",
        direction: name === "right to left" ? "rtl" : "ltr",
      });
      await cellOf(page, UNBROKEN).tap();
      await expect(box(page)).toHaveCount(0);
      await cellOf(page, UNBROKEN).tap();
      await expect(box(page)).toHaveCount(1);
      await page.locator("h3").first().tap();
      await expect(box(page)).toHaveCount(0);
    });
  }

  for (const colorScheme of ["light", "dark"] as const) {
    test(`axe with an open box, ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await open(page);
      await cellOf(page, LONG_JA).tap();
      await expectBox(page, LONG_JA);
      const results = await new AxeBuilder({ page })
        .include(ROOT)
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(results.violations.map((v) => v.id)).toEqual([]);
    });
  }

  test("in a browser without popovers, a containing block does not move the box", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      delete (HTMLElement.prototype as { showPopover?: unknown }).showPopover;
    });
    await open(page, doc(40));
    // without popovers there is no UA rule that hides the box; the screen root contains it (Safari < 17)
    await page.addStyleTag({
      content: `${BOX} { display: block !important } ${ROOT} { transform: translateZ(0); margin: 100px 0 0 40px }`,
    });
    const cell = cellOf(page, LONG_JA);
    await cell.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 100));
    await cell.tap();
    await expect(box(page)).toHaveCount(1);
    const at = (await box(page).boundingBox())!;
    const from = (await cell.boundingBox())!;
    expect(Math.abs(at.x - from.x)).toBeLessThan(2);
    expect(Math.abs(at.y - (from.y + from.height + 4))).toBeLessThan(2);
  });

  test("the box is no larger than the visual viewport", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      for (const [key, value] of [
        ["width", 200],
        ["height", 60],
      ] as const)
        Object.defineProperty(VisualViewport.prototype, key, { get: () => value });
    });
    await cellOf(page, LONG_JA).tap();
    const at = (await box(page).boundingBox())!;
    expect(at.width).toBeLessThanOrEqual(200 - 16);
    expect(at.height).toBeLessThanOrEqual(60 - 16);
    expect(at.x + at.width).toBeLessThanOrEqual(200 - 8);
    expect(at.y + at.height).toBeLessThanOrEqual(60 - 8);
  });

  test.describe("cards", () => {
    test.use({ viewport: { width: 390, height: 700 } });

    test("card title, item name and value open the box", async ({ page }) => {
      await open(
        page,
        doc(1, { columns: ["code", "note", "sales"], groupBy: undefined, mobile: "cards" }),
      );
      const card = page.locator("[data-distill-card]").first();
      // from the bottom up: an open box covers what is under its text
      const value = card.locator("dd").first();
      await value.tap();
      await expectBox(page, LONG_JA);
      await value.tap();
      await expect(box(page)).toHaveCount(0);
      await card.locator("dt").first().tap();
      await expectBox(page, LONG_HEADER);
      await card.getByText(UNBROKEN).tap();
      await expectBox(page, UNBROKEN);
    });

    test("a press still opens the box after a retry", async ({ page }) => {
      const failing = {
        version: "1",
        meta: { title: "retry" },
        datasets: {
          orders: {
            type: "ref",
            sourceKey: "orders",
            columns: [
              { key: "orderId", label: "Order", type: "string" },
              { key: "sales", label: LONG_HEADER, type: "number" },
            ],
          },
        },
        root: {
          id: "root",
          type: "grid",
          children: [{ id: "o", type: "table", dataset: "orders", props: { mobile: "cards" } }],
        },
      };
      await open(page, failing, "&failResolvers=1&rows=20");
      const retry = page.getByRole("button", { name: "Retry" });
      await expect(retry).toBeVisible();
      await page.evaluate(
        () => void ((window as { __distillHeal?: boolean }).__distillHeal = true),
      );
      await retry.tap();
      const label = page.locator("[data-distill-card] dt").first();
      await expect(label).toBeVisible();
      // what took the focus from the button: not a tab stop, and not something that answers a press
      const container = page.locator(`${ROOT} [tabindex="-1"]:has([data-distill-card])`);
      await expect(container).toBeFocused();
      // Chromium moves the focus to the card list (a tab stop) on the tap, which ends the tabindex. Hold
      // it where it is, as where a tap moves no focus.
      await page.evaluate(() =>
        window.addEventListener("mousedown", (e) => e.preventDefault(), true),
      );
      await label.tap();
      await expect(container).toHaveCount(1);
      await expectBox(page, LONG_HEADER);
    });
  });
});
