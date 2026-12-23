// CSV import of the Playground (m5.md 3.7 and the Playground bullet of section 6). Asserts Playground-owned DOM and
// the JSON written into the editor, not renderer output.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const SAMPLE = "clean/kpi-dashboard";

/** "商品,数量\nりんご,3\nみかん,5\n" in Shift_JIS */
const SHIFT_JIS = Buffer.from("8fa495692c909497ca0a82e882f182b22c330a82dd82a982f12c350a", "hex");

async function open(page: Page): Promise<void> {
  await page.goto(`/?sample=${SAMPLE}`);
  await expect(page.getByTestId("json-editor")).not.toHaveValue("");
}

const button = (page: Page) => page.getByRole("button", { name: "Import CSV" });
const panel = (page: Page) => page.getByRole("region", { name: "CSV import" });
const nameInput = (page: Page) => panel(page).getByLabel("Dataset name");
const typeOf = (page: Page, key: string) =>
  panel(page).getByLabel(`Type of ${key}`, { exact: true });
const addButton = (page: Page) => panel(page).getByRole("button", { name: "Add dataset" });

async function choose(page: Page, content: string | Buffer, name = "data.csv"): Promise<void> {
  await page.getByTestId("csv-file").setInputFiles({
    name,
    mimeType: "text/csv",
    buffer: Buffer.from(content),
  });
}

async function document_(page: Page) {
  return JSON.parse(await page.getByTestId("json-editor").inputValue()) as {
    datasets: Record<string, { type: string; columns: unknown[]; rows: unknown[] }>;
  };
}

async function drop(page: Page, content: string, name: string): Promise<void> {
  const data = await page.evaluateHandle(
    ([text, file]) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([text as string], file as string, { type: "text/csv" }));
      return transfer;
    },
    [content, name],
  );
  const editor = page.getByTestId("json-editor");
  await editor.dispatchEvent("dragover", { dataTransfer: data });
  await editor.dispatchEvent("drop", { dataTransfer: data });
}

test("a UTF-8 file with a BOM becomes an inline dataset with guessed column types", async ({
  page,
}) => {
  await open(page);
  const before = await document_(page);
  await choose(
    page,
    "\uFEFF名前,数量,価格,日付,時刻,在庫,空\n" +
      '"りんご,赤","1",1.5,2026-01-31,2026-01-31T09:00:00+09:00,true,\n' +
      '"二行\nの値",,"1,234",2026-02-28,2026-02-28T00:00:00Z,false,\n',
    "売上.csv",
  );

  await expect(panel(page)).toContainText("UTF-8");
  await expect(panel(page)).toContainText("2 rows");
  await expect(nameInput(page)).toHaveValue("売上");
  for (const [key, type] of [
    ["名前", "string"],
    ["数量", "number"],
    ["価格", "string"],
    ["日付", "date"],
    ["時刻", "datetime"],
    ["在庫", "boolean"],
    ["空", "string"],
  ] as const)
    await expect(typeOf(page, key)).toHaveValue(type);

  await addButton(page).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByTestId("csv-done")).toContainText("売上");
  const after = await document_(page);
  expect(Object.keys(after.datasets)).toEqual([...Object.keys(before.datasets), "売上"]);
  expect(after.datasets["売上"]).toEqual({
    type: "inline",
    columns: [
      { key: "名前", type: "string" },
      { key: "数量", type: "number" },
      { key: "価格", type: "string" },
      { key: "日付", type: "date" },
      { key: "時刻", type: "datetime" },
      { key: "在庫", type: "boolean" },
      { key: "空", type: "string" },
    ],
    rows: [
      {
        名前: "りんご,赤",
        数量: 1,
        価格: "1.5",
        日付: "2026-01-31",
        時刻: "2026-01-31T09:00:00+09:00",
        在庫: true,
        空: null,
      },
      {
        名前: "二行\nの値",
        数量: null,
        価格: "1,234",
        日付: "2026-02-28",
        時刻: "2026-02-28T00:00:00Z",
        在庫: false,
        空: null,
      },
    ],
  });
  await expect(page.getByTestId("parse-error")).toHaveCount(0);
  await expect(page.getByTestId("schema-diagnostic")).toHaveCount(0);
});

test("a Shift_JIS file is read when it is not UTF-8", async ({ page }) => {
  await open(page);
  await choose(page, SHIFT_JIS, "fruit.csv");
  await expect(panel(page)).toContainText("Shift_JIS");
  await addButton(page).click();
  expect((await document_(page)).datasets.fruit?.rows).toEqual([
    { 商品: "りんご", 数量: 3 },
    { 商品: "みかん", 数量: 5 },
  ]);
});

test("an unclosed quote reports its line and imports nothing", async ({ page }) => {
  await open(page);
  const text = await page.getByTestId("json-editor").inputValue();
  await choose(page, 'a,b\n1,2\n3,"open\n4,5\n');
  await expect(page.getByTestId("csv-error")).toContainText("line 3");
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByTestId("json-editor")).toHaveValue(text);
});

for (const [title, content, message] of [
  ["a file over 5 MB", Buffer.alloc(5 * 1024 * 1024 + 1, "a"), "5 MB"],
  ["more than 50,000 rows", `h\n${"1\n".repeat(50_001)}`, "50,000 rows"],
  ["more than 500 columns", ",".repeat(500), "500 columns"],
  ["more than 500,000 cells", `${",".repeat(499)}\n${"1\n".repeat(1_001)}`, "500,000 cells"],
  ["an empty file", "", "no header row"],
] as const) {
  test(`${title} is refused`, async ({ page }) => {
    await open(page);
    const text = await page.getByTestId("json-editor").inputValue();
    await choose(page, content);
    await expect(page.getByTestId("csv-error")).toContainText(message);
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByTestId("json-editor")).toHaveValue(text);
  });
}

test("a dataset whose JSON would be too long is refused", async ({ page }) => {
  await open(page);
  const text = await page.getByTestId("json-editor").inputValue();
  // Within the size, row, column and cell limits, but every row repeats ten 100-character keys.
  const header = Array.from({ length: 10 }, (_, i) => `${i}`.padEnd(100, "k")).join(",");
  await choose(page, `${header}\n${"1\n".repeat(50_000)}`);
  await addButton(page).click();
  await expect(page.getByTestId("csv-error")).toContainText("10,000,000 characters");
  await expect(page.getByTestId("json-editor")).toHaveValue(text);
  await expect(panel(page)).toBeVisible();
});

test("a column type can be changed before the import", async ({ page }) => {
  await open(page);
  await choose(page, "code\n001\n10\n", "codes.csv");
  await expect(typeOf(page, "code")).toHaveValue("string");
  await typeOf(page, "code").selectOption("number");
  await addButton(page).click();
  expect((await document_(page)).datasets.codes).toEqual({
    type: "inline",
    columns: [{ key: "code", type: "number" }],
    rows: [{ code: null }, { code: 10 }],
  });
});

test("replacing a dataset of the same name asks first", async ({ page }) => {
  await open(page);
  const original = (await document_(page)).datasets.monthly;
  await choose(page, "a\n1\n", "monthly.csv");

  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.dismiss();
  });
  await addButton(page).click();
  expect(question).toContain('"monthly"');
  await expect(panel(page)).toBeVisible();
  expect((await document_(page)).datasets.monthly).toEqual(original);

  page.once("dialog", (dialog) => void dialog.accept());
  await addButton(page).click();
  await expect(panel(page)).toHaveCount(0);
  expect((await document_(page)).datasets.monthly?.rows).toEqual([{ a: 1 }]);
});

test("malformed editor JSON is left alone", async ({ page }) => {
  await open(page);
  await page.getByTestId("json-editor").fill("{");
  await choose(page, "a\n1\n");
  await addButton(page).click();
  await expect(page.getByTestId("csv-error")).toContainText("JSON");
  await expect(page.getByTestId("json-editor")).toHaveValue("{");
  await expect(panel(page)).toBeVisible();
});

test("a failure while adding the dataset is shown", async ({ page }) => {
  await open(page);
  const text = await page.getByTestId("json-editor").inputValue();
  await choose(page, "a\n1\n");
  await expect(panel(page)).toBeVisible();
  // Fails only the indented write of the dataset, as a string over the engine's limit would.
  await page.evaluate(() => {
    const stringify = JSON.stringify;
    JSON.stringify = ((value: unknown, replacer?: undefined, space?: string) => {
      if (space === "  ") throw new RangeError("Invalid string length");
      return stringify(value, replacer, space);
    }) as typeof JSON.stringify;
  });
  await addButton(page).click();
  await expect(page.getByTestId("csv-error")).toContainText("Invalid string length");
  await expect(page.getByTestId("json-editor")).toHaveValue(text);
  await expect(panel(page)).toBeVisible();
});

test("markup in the file is shown as text, and names like __proto__ stay keys", async ({
  page,
}) => {
  await open(page);
  const markup = "<img src=x onerror=alert(1)>";
  let alerted = false;
  page.on("dialog", (dialog) => {
    alerted = true;
    void dialog.dismiss();
  });
  await choose(page, `__proto__,${markup}\n${markup},constructor\n`, "x.csv");
  await expect(panel(page)).toContainText(markup);
  await expect(panel(page).locator("img")).toHaveCount(0);
  await nameInput(page).fill("__proto__");
  await addButton(page).click();
  const text = await page.getByTestId("json-editor").inputValue();
  expect(text).toContain('"__proto__": {\n      "type": "inline"');
  expect(text).toContain(`"__proto__": "${markup}"`);
  await expect(page.getByTestId("parse-error")).toHaveCount(0);
  await expect(page.getByTestId("preview")).toBeVisible();
  expect(alerted).toBe(false);
});

test("a dropped file opens the import", async ({ page }) => {
  await open(page);
  await drop(page, "a,b\n1,2\n", "dropped.csv");
  await expect(nameInput(page)).toHaveValue("dropped");
  await expect(panel(page)).toContainText("1 row");
});

test("the whole import works with the keyboard", async ({ page }) => {
  await open(page);
  await page.getByTestId("strict-toggle").focus();
  await page.keyboard.press("Tab");
  await expect(button(page)).toBeFocused();
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (
    await chooser
  ).setFiles({ name: "k.csv", mimeType: "text/csv", buffer: Buffer.from("n\n1\n") });

  await expect(nameInput(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(typeOf(page, "n")).toBeFocused();
  await page.keyboard.press("s");
  await expect(typeOf(page, "n")).toHaveValue("string");
  await page.keyboard.press("Tab");
  await expect(addButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
  expect((await document_(page)).datasets.k?.rows).toEqual([{ n: "1" }]);
});

test("Cancel closes the import and returns focus to the button", async ({ page }) => {
  await open(page);
  const text = await page.getByTestId("json-editor").inputValue();
  await choose(page, "a\n1\n");
  await panel(page).getByRole("button", { name: "Cancel" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
  await expect(page.getByTestId("json-editor")).toHaveValue(text);
});

for (const [label, width] of [
  ["desktop", 1280],
  ["375", 375],
] as const) {
  test(`the import UI fits and passes axe at ${label} width`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await open(page);
    await choose(
      page,
      "a_rather_long_column_name_without_any_spaces_at_all,date,flag\n" +
        "an_equally_long_value_without_any_spaces_that_must_not_widen_the_page,2026-01-01,true\n",
      "layout.csv",
    );
    await expect(panel(page)).toBeVisible();
    const fits = () =>
      page.evaluate(() => {
        const left = document.querySelector('[data-testid="pane-left"]') as Element;
        const csv = document.querySelector(".pg-csv") as Element;
        return csv.getBoundingClientRect().right <= left.getBoundingClientRect().right + 0.5;
      });
    expect(await fits()).toBe(true);
    await panel(page).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../.devflow/evidence/csv-import-${label}.png` });

    const results = await new AxeBuilder({ page })
      .include(".pg-csv")
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);

    await choose(page, 'a\n"');
    await expect(page.getByTestId("csv-error")).toBeVisible();
    const error = await new AxeBuilder({ page })
      .include(".pg-csv")
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(error.violations).toEqual([]);
  });
}
