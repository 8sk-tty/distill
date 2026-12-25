// M9 3.5 (docs/design/v1/m9.md): markdown that is too long, too deeply nested or breaks the parser, in a
// real browser. The page becomes ready, each text is shown whole with its line breaks and no
// decoration, and each block is reported once as `markdown_too_complex`.
// The document is built here and served to the playground's e2e page (`docUrl`).
import { expect, test } from "@playwright/test";

const ROOT = "[data-distill-root]";
const DOC_PATH = "/e2e-fixtures/m9-markdown.json";

const fill = (unit: string, length: number) =>
  unit.repeat(Math.ceil(length / unit.length)).slice(0, length);

const PLAIN: Record<string, string> = {
  long: `**b** ${"a".repeat(19_995)}`,
  // 500 quotes once ended in a SyntaxError from RegExp.test while being drawn (Bun spike).
  quotes500: "> ".repeat(500),
  quotes10000: "> ".repeat(10_000),
  list: `${"- ".repeat(1_500)}deep`,
  emphasis: fill("*a_ ", 100_000),
  strong: fill("**a", 100_000),
  strike: fill("~~a", 100_000),
  links: fill("](", 100_000),
  references: fill("[a][", 100_000),
  lines: `first **line**\n${"> ".repeat(200)}\nlast line`,
};

test("hostile markdown is shown whole as plain text and reported once per block", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  const children = [...Object.entries(PLAIN), ["fine", "**fine**"]].map(([id, content]) => ({
    id,
    type: "markdown",
    props: { content },
  }));
  await page.route(`**${DOC_PATH}`, (route) =>
    route.fulfill({
      json: {
        version: "1",
        meta: { title: "Markdown", locale: "en-US" },
        datasets: {},
        root: { id: "root", type: "grid", children },
      },
    }),
  );
  await page.goto(`/e2e.html?${new URLSearchParams({ docUrl: DOC_PATH })}`);
  await expect(page.locator(`${ROOT}[data-distill-ready="true"]`)).toBeVisible();

  const block = (id: string) => page.locator(`[data-distill-block="${id}"]`);
  await expect(block("fine").locator("strong")).toHaveText("fine");
  for (const [id, source] of Object.entries(PLAIN)) {
    const shown = await block(id).evaluate((el, expected) => {
      const span = [...el.querySelectorAll("span")].find((s) => s.textContent === expected);
      return span ? getComputedStyle(span).whiteSpace : "missing";
    }, source);
    expect(shown, id).toBe("pre-wrap");
  }
  await expect(block("lines").locator("strong, blockquote")).toHaveCount(0);

  const reported = () =>
    page.evaluate(() =>
      (
        window as unknown as {
          __distill: { events: { diagnostics?: { code: string; blockId?: string }[] }[] };
        }
      ).__distill.events
        .flatMap((event) => event.diagnostics ?? [])
        .filter((d) => d.code === "markdown_too_complex")
        .map((d) => d.blockId)
        .sort(),
    );
  await expect.poll(reported).toEqual(Object.keys(PLAIN).sort());
  expect(errors).toEqual([]);
});
