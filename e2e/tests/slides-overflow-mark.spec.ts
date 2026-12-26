// Rows that do not fit a slide are laid out again, and what is still cut is marked wherever the slide is shown: the
// edit screen, while presenting and in print (m10-rc2.md §4). The sample has one section for each line of §4.4.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";
import { e2eUrl, SAMPLES_DIR } from "../fixtures/samples.ts";

const SAMPLE = "edge/slides-overflow";
const DOC_PATH = "/e2e-fixtures/slides-overflow.json";
const SLIDE = "[data-distill-slide]";
const MARK = "[data-distill-slide-overflow]";
const READY = '[data-distill-ready="true"]';
const TEXT = "このスライドに入りきらない内容があります";
/** The sections with something no layout can fit, each on one slide. */
const CUT = ["1 行分も入らない repeat", "高い文章", "表紙の高い文章"];

interface Win {
  __distillParent: { setState(s: object): void; startPresenting(): void };
}

async function open(page: Page, options: Record<string, string>) {
  await page.goto(e2eUrl(SAMPLE, { mode: "slides", ...options }));
  await expect(page.locator(READY).first()).toBeAttached({ timeout: 30_000 });
}

/** What each slide of the print tree shows. Lengths are in the slide's own pixels. */
const slides = (page: Page) =>
  page.locator(SLIDE).evaluateAll((all) =>
    all.map((slide) => {
      const box = slide.getBoundingClientRect();
      const scale = box.height / 720;
      const y = (n: number) => (n - box.top) / scale;
      const mark = slide.querySelector("[data-distill-slide-overflow]");
      const item = slide.querySelector("[data-distill-slide-item]");
      const content = (item?.parentElement ?? slide).getBoundingClientRect();
      const lowest = [...slide.querySelectorAll("[data-distill-slide-item]")].map((i) =>
        y(i.getBoundingClientRect().bottom),
      );
      return {
        title: slide.getAttribute("data-distill-slide-title")!,
        marked: mark !== null,
        hidden: Boolean(mark?.closest("[aria-hidden]")),
        markTop: mark ? y(mark.getBoundingClientRect().top) : undefined,
        markBottom: mark ? y(mark.getBoundingClientRect().bottom) : undefined,
        contentBottom: y(content.bottom),
        lowest: Math.max(0, ...lowest),
        rows: [...slide.querySelectorAll("[data-distill-table] tbody tr")].map(
          (r) => r.querySelector("td, th")?.textContent ?? "",
        ),
        text: slide.textContent ?? "",
      };
    }),
  );

/** Whether a slide title (`1 name（続き 2/3）`) is that of the section. */
const of = (title: string, section: string) =>
  title.replace(/（.*）$/, "").replace(/^[0-9]+ /, "") === section;

test("every row is on some slide, and only what cannot fit is marked", async ({ page }) => {
  await open(page, { target: "print" });
  await expect(page.locator(MARK).first()).toBeVisible();
  const all = await slides(page);
  for (const section of ["横並びの表", "横並びの stack", "切り替えの中の表"]) {
    const rows = all.filter((s) => of(s.title, section)).flatMap((s) => s.rows);
    expect(
      rows.filter((r) => r.startsWith("品目")),
      section,
    ).toHaveLength(30);
  }
  expect(
    all.filter((s) => s.marked).map((s) => CUT.find((section) => of(s.title, section))),
  ).toEqual(CUT);
  // Nothing runs off an unmarked slide.
  for (const slide of all.filter((s) => !s.marked))
    expect(slide.lowest, slide.title).toBeLessThanOrEqual(slide.contentBottom + 0.5);
  // Under the long text, the second repeat goes to the next slide.
  const column = all.filter((s) => of(s.title, "1 列に積んだもの"));
  expect(column.length).toBeGreaterThan(1);
  for (const region of ["West", "North"])
    expect(column.map((s) => s.text).join()).toContain(region);
  const switched = all.filter((s) => of(s.title, "切り替えの中の表"));
  expect(switched.length).toBeGreaterThan(1);
  expect(switched.at(-1)!.text).toContain("切り替えの注記");
  const cover = all.find((s) => of(s.title, "表紙の高い文章"))!;
  for (const line of ["副題の行", "作成者の行"]) expect(cover.text).toContain(line);
});

test("the mark is in the footer band, under the content, and is read out", async ({ page }) => {
  await open(page, { target: "print" });
  await expect(page.locator(MARK).first()).toBeVisible();
  const marked = (await slides(page)).filter((s) => s.marked);
  expect(marked).toHaveLength(CUT.length);
  for (const slide of marked) {
    expect(slide.contentBottom, slide.title).toBeLessThanOrEqual(slide.markTop! + 0.5);
    expect(slide.markBottom!, slide.title).toBeLessThanOrEqual(720 - 40 + 0.5);
    expect(slide.hidden, slide.title).toBe(false);
  }
});

/** A grey PNG of that size. */
function png(width: number, height: number): string {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const edges = Buffer.alloc(8);
    edges.writeUInt32BE(data.length, 0);
    edges.writeUInt32BE(crc32(body), 4);
    return Buffer.concat([edges.subarray(0, 4), body, edges.subarray(4)]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth; colour type 0 (grey)
  const pixels = Buffer.alloc((width + 1) * height, 160);
  for (let row = 0; row < height; row++) pixels[row * (width + 1)] = 0;
  const file = Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${file.toString("base64")}`;
}

/**
 * An image drawn higher than planned (it states no size) above a table that ends at the bottom of the
 * content area. With `source`, the notes of the grid around them are what ends there.
 */
const tallImage = (title: string, confidentiality: string, rows: number, source?: string) => ({
  version: "1",
  meta: { title, confidentiality },
  datasets: {
    d: {
      type: "inline",
      columns: [{ key: "name", type: "string", label: "品目" }],
      rows: Array.from({ length: rows }, (_, i) => ({ name: `品目${i + 1}` })),
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "noted",
        type: "grid",
        ...(source === undefined ? {} : { source }),
        children: [
          { id: "picture", type: "image", props: { src: png(40, 400), alt: "図" } },
          {
            id: "table",
            type: "table",
            dataset: "d",
            props: {},
            // On its own, what a table states around its rows takes its card to the bottom.
            ...(source === undefined
              ? { title: "表", description: "説明", source: "出典" }
              : { description: "説明" }),
          },
        ],
      },
    ],
  },
});

for (const [name, rows, document] of [
  ["a table at the bottom", 3, tallImage("文書", "社外秘", 3)],
  [
    "notes at the bottom and long footer texts",
    4,
    tallImage("とても長い文書の題名".repeat(12), "取扱注意の区分".repeat(6), 4, "下の注記"),
  ],
] as const)
  test(`a mark takes nothing from the content, with ${name}`, async ({ page }) => {
    const body = JSON.stringify(document);
    await page.route(`**${DOC_PATH}`, (route) =>
      route.fulfill({ body, contentType: "application/json" }),
    );
    await page.goto(
      e2eUrl("clean/pie-chart", { mode: "slides" }) +
        `&scenario=controlled&docUrl=${encodeURIComponent(DOC_PATH)}`,
    );
    await expect(page.locator(MARK)).toBeVisible();
    const seen = await page
      .locator(SLIDE)
      .first()
      .evaluate((slide) => {
        const box = slide.getBoundingClientRect();
        const scale = box.height / 720;
        const rect = (e: Element) => {
          const r = e.getBoundingClientRect();
          return {
            left: (r.left - box.left) / scale,
            right: (r.right - box.left) / scale,
            top: (r.top - box.top) / scale,
            bottom: (r.bottom - box.top) / scale,
          };
        };
        const content = slide.querySelector("[data-distill-slide-item]")!.parentElement!;
        const rows = slide.querySelectorAll("[data-distill-table] tbody tr");
        const note = [...content.querySelectorAll("*")].find(
          (e) => e.children.length === 0 && e.textContent?.includes("下の注記"),
        );
        const mark = slide.querySelector<HTMLElement>("[data-distill-slide-overflow]")!;
        const number = slide.querySelector("[data-distill-slide-page]")!;
        const band = slide.lastElementChild!;
        return {
          rows: rows.length,
          content: rect(content),
          row: rect(rows[rows.length - 1]!),
          card: rect(slide.querySelector("[data-distill-table]")!.closest("[data-distill-block]")!),
          note: note && rect(note),
          mark: rect(mark),
          number: rect(number),
          texts: [...band.querySelectorAll(":scope > span")].slice(0, 2).map(rect),
          cut: mark.scrollWidth > mark.clientWidth,
        };
      });
    // The content box keeps its height, so the last row and the notes stay where planned.
    expect(seen.rows).toBe(rows);
    const lowest = seen.note ?? seen.card;
    // Near enough to the bottom that a shorter box would have cut or moved it.
    expect(lowest.bottom).toBeGreaterThan(720 - 72 - 24);
    expect(seen.card.bottom).toBeLessThanOrEqual(seen.content.bottom + 0.5);
    expect(seen.row.bottom).toBeLessThanOrEqual(seen.content.bottom + 0.5);
    expect(seen.content.bottom).toBeCloseTo(720 - 72, 0);
    if (seen.note) expect(seen.note.top).toBeGreaterThanOrEqual(seen.row.bottom - 0.5);
    // The mark is in the footer band (32px, 40px above the edge), before the page number.
    expect(seen.mark.top).toBeGreaterThanOrEqual(720 - 72 - 0.5);
    expect(seen.mark.bottom).toBeLessThanOrEqual(720 - 40 + 0.5);
    expect(seen.mark.right).toBeLessThanOrEqual(seen.number.left + 0.5);
    expect(seen.number.right).toBeLessThanOrEqual(1280 - 56 + 0.5);
    for (const text of seen.texts) expect(text.right).toBeLessThanOrEqual(seen.mark.left + 0.5);
    expect(seen.cut).toBe(false);
  });

test("the source of an opened switch is drawn once, under its last row", async ({ page }) => {
  const note = `切り替えの出典：${"長い出典の説明。".repeat(20)}`;
  const sample = JSON.parse(readFileSync(join(SAMPLES_DIR, `${SAMPLE}.json`), "utf8"));
  const half = (id: string) => ({
    id,
    type: "markdown",
    props: { content: id },
    layout: { colSpan: 6 },
  });
  const rows = {
    id: "rows",
    type: "grid",
    children: [
      { id: "long", type: "table", dataset: "orders", props: {} },
      half("left"),
      half("right"),
    ],
  };
  const other = { id: "other", type: "markdown", props: { content: "other" } };
  sample.root.children = [
    {
      id: "picked",
      type: "switch",
      source: note,
      props: { control: "tabs" },
      children: [rows, other],
    },
  ];
  await page.route(`**${DOC_PATH}`, (route) =>
    route.fulfill({ body: JSON.stringify(sample), contentType: "application/json" }),
  );
  await page.goto(
    e2eUrl("clean/pie-chart", { mode: "slides", target: "print" }) +
      `&scenario=controlled&docUrl=${encodeURIComponent(DOC_PATH)}`,
  );
  await expect(page.locator(SLIDE).last()).toContainText("right");
  const last = page.locator(SLIDE).last();
  await expect(last.getByText(note)).toHaveCount(1);
  await expect(page.locator(MARK)).toHaveCount(0);
  const boxes = await last.evaluate((slide, text) => {
    const items = [...slide.querySelectorAll("[data-distill-slide-item]")];
    const drawn = [...slide.querySelectorAll("p, div, span, footer")].filter(
      (e) => e.textContent?.includes(text) && !e.querySelector("p, div, span, footer"),
    );
    return {
      items: Math.max(...items.map((i) => i.getBoundingClientRect().bottom)),
      top: drawn[0]!.getBoundingClientRect().top,
      bottom: drawn[0]!.getBoundingClientRect().bottom,
      content: items[0]!.parentElement!.getBoundingClientRect().bottom,
    };
  }, note);
  expect(boxes.top).toBeGreaterThanOrEqual(boxes.items - 0.5);
  expect(boxes.bottom).toBeLessThanOrEqual(boxes.content + 0.5);
});

test("the edit screen and presenting mark the same slide", async ({ page }) => {
  await page.addInitScript(() => {
    let shown: Element | null = null;
    const enter = (element: Element | null) => {
      shown = element;
      document.dispatchEvent(new Event("fullscreenchange"));
    };
    Object.defineProperty(Document.prototype, "fullscreenElement", { get: () => shown });
    Element.prototype.requestFullscreen = async function () {
      enter(this);
    };
    document.exitFullscreen = async () => enter(null);
  });
  await open(page, { target: "print" });
  await expect(page.locator(MARK).first()).toBeVisible();
  const all = await slides(page);
  const index = all.findIndex((s) => of(s.title, "高い文章"));
  const body = readFileSync(join(SAMPLES_DIR, `${SAMPLE}.json`), "utf8");
  await page.route(`**${DOC_PATH}`, (route) =>
    route.fulfill({ body, contentType: "application/json" }),
  );
  await page.goto(
    e2eUrl("clean/pie-chart", { mode: "slides" }) +
      `&scenario=controlled&docUrl=${encodeURIComponent(DOC_PATH)}`,
  );
  await expect(page.locator(READY).first()).toBeAttached();
  await page.evaluate((slide) => {
    (window as unknown as Win).__distillParent.setState({ switch: {}, sort: {}, slide });
  }, index);
  const stage = page.locator(`[data-distill-slide="${index}"]`);
  await expect(stage.locator(MARK)).toHaveText(TEXT);
  await page.evaluate(() => (window as unknown as Win).__distillParent.startPresenting());
  await expect(page.locator("[data-distill-presenting]")).toBeAttached();
  await expect(stage.locator(MARK)).toHaveText(TEXT);
});

test("Ctrl+P and the print button print the mark", async ({ page }) => {
  await open(page, {});
  const pdf = parsePdf(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
  const found = pdf.filter((p) => p.text.replace(/\s/g, "").includes(TEXT));
  expect(found).toHaveLength(CUT.length);
});
