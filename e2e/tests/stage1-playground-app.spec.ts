// Playground app (T1.12). Asserts Playground-owned DOM only (test ids), not renderer output or readiness.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { manifest } from "../fixtures/samples.ts";

const sampleNames: { name: string; expected: string[] }[] = [
  ...Object.entries(manifest.clean).map(([n]) => ({ name: `clean/${n}`, expected: [] })),
  ...Object.entries(manifest.compat).map(([n, m]) => ({ name: `compat/${n}`, expected: m.parserWithVersion ?? m.parser })),
  ...Object.entries(manifest.reserved).map(([n]) => ({ name: `reserved/${n}`, expected: [] })),
];

const searchParam = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);

const diagnosticCodes = (items: Locator) =>
  items.evaluateAll((els) => [...new Set(els.map((el) => el.getAttribute("data-code") ?? ""))].sort());

test.describe("sample loading", () => {
  for (const { name, expected } of sampleNames) {
    test(`${name} loads and its tolerant diagnostics match the manifest`, async ({ page }, testInfo) => {
      await page.goto(`/?sample=${name}`);
      await expect(page.getByTestId("sample-picker")).toHaveValue(name);
      const editor = page.getByTestId("json-editor");
      await expect(editor).not.toHaveValue("");
      const text = await editor.inputValue();
      expect(() => JSON.parse(text)).not.toThrow();
      await expect(page.getByTestId("parse-error")).toHaveCount(0);
      await expect(page.getByTestId("preview")).toBeVisible();
      await expect.poll(() => diagnosticCodes(page.getByTestId("schema-diagnostic"))).toEqual([...expected].sort());
      if (name === "clean/monthly-report") await page.screenshot({ path: testInfo.outputPath("clean-sample.png") });
    });
  }
});

test.describe("malformed JSON", () => {
  test("a stray character reports line, column and reason; schema validation is skipped", async ({ page }, testInfo) => {
    await page.goto("/?sample=clean/kpi-dashboard");
    const editor = page.getByTestId("json-editor");
    const original = await editor.inputValue();
    // Put "@" at the start of the content of line 3 (1-based).
    const lines = original.split("\n");
    const indent = (lines[2] ?? "").length - (lines[2] ?? "").trimStart().length;
    lines[2] = `${(lines[2] ?? "").slice(0, indent)}@${(lines[2] ?? "").slice(indent)}`;
    await editor.fill(lines.join("\n"));

    const errors = page.getByTestId("parse-error");
    await expect(errors.filter({ hasText: `line 3, column ${indent + 1}` }).first()).toContainText(/InvalidSymbol/);
    await expect(page.getByTestId("schema-diagnostic")).toHaveCount(0);
    await expect(page.getByTestId("preview")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("malformed-json.png") });

    // Fixing the text clears the errors again.
    await editor.fill(original);
    await expect(errors).toHaveCount(0);
  });

  test("a trailing comma is rejected (no lenient parsing)", async ({ page }) => {
    await page.goto("/?sample=clean/kpi-dashboard");
    await page.getByTestId("json-editor").fill('{\n  "a": 1,\n}');
    // Offset 12 is the closing brace: line 3, column 1.
    await expect(page.getByTestId("parse-error").filter({ hasText: "line 3, column 1" }).first()).toContainText(/Expected/);
    await expect(page.getByTestId("schema-diagnostic")).toHaveCount(0);
  });

  test("an empty editor is a parse error, not a crash", async ({ page }) => {
    await page.goto("/?sample=clean/kpi-dashboard");
    await page.getByTestId("json-editor").fill("");
    await expect(page.getByTestId("parse-error").first()).toContainText("line 1, column 1");
    await expect(page.getByTestId("preview")).toBeVisible();
  });
});

test.describe("__proto__", () => {
  test("a top-level __proto__ key is kept by the parser and reported as an unknown key", async ({ page }) => {
    await page.goto("/?sample=clean/kpi-dashboard");
    const editor = page.getByTestId("json-editor");
    await editor.fill((await editor.inputValue()).replace("{", '{\n  "__proto__": { "x": 1 },'));
    const item = page.locator('[data-testid="schema-diagnostic"][data-code="unknown_key"][data-path=""]');
    await expect(item).toContainText("__proto__");
    await expect(page.getByTestId("parse-error")).toHaveCount(0);
  });
});

test.describe("strict mode", () => {
  test("unknown keys are warnings when tolerant and errors when strict, and the URL keeps the choice", async ({ page }, testInfo) => {
    await page.goto("/?sample=compat/unknown-keys");
    const items = page.getByTestId("schema-diagnostic");
    const severities = () => items.evaluateAll((els) => [...new Set(els.map((el) => el.getAttribute("data-severity")))]);
    await expect(items.first()).toBeVisible();
    expect(await diagnosticCodes(items)).toEqual(["unknown_key"]);
    await expect.poll(severities).toEqual(["warning"]);
    await expect(page.getByTestId("strict-toggle")).not.toBeChecked();

    await page.getByTestId("strict-toggle").check();
    await expect.poll(severities).toEqual(["error"]);
    expect(await diagnosticCodes(items)).toEqual(["unknown_key"]);
    await expect.poll(() => searchParam(page, "strict")).toBe("1");
    await page.screenshot({ path: testInfo.outputPath("strict-unknown-keys.png") });

    await page.reload();
    await expect(page.getByTestId("strict-toggle")).toBeChecked();
    await expect.poll(severities).toEqual(["error"]);

    await page.getByTestId("strict-toggle").uncheck();
    await expect.poll(() => searchParam(page, "strict")).toBeNull();
  });
});

test.describe("URL state", () => {
  test("sample, mode and width come from the controls and survive a reload", async ({ page }, testInfo) => {
    await page.goto("/?sample=clean/monthly-report");
    await page.getByTestId("sample-picker").selectOption("clean/kpi-dashboard");
    await page.getByTestId("mode-select").selectOption("report");
    await page.getByTestId("width-select").selectOption("390");

    await expect.poll(() => searchParam(page, "sample")).toBe("clean/kpi-dashboard");
    await expect.poll(() => searchParam(page, "mode")).toBe("report");
    await expect.poll(() => searchParam(page, "width")).toBe("390");
    await expect(page.getByTestId("preview")).toHaveCSS("width", "390px");
    await page.screenshot({ path: testInfo.outputPath("width-390.png") });

    await page.reload();
    await expect(page.getByTestId("sample-picker")).toHaveValue("clean/kpi-dashboard");
    await expect(page.getByTestId("mode-select")).toHaveValue("report");
    await expect(page.getByTestId("width-select")).toHaveValue("390");
    await expect(page.getByTestId("preview")).toHaveCSS("width", "390px");

    // "full" drops the width parameter.
    await page.getByTestId("width-select").selectOption("full");
    await expect.poll(() => searchParam(page, "width")).toBeNull();
  });

  test("editing the text keeps the sample as the starting point only", async ({ page }) => {
    await page.goto("/?sample=clean/monthly-report");
    await page.getByTestId("json-editor").fill("{}");
    await expect.poll(() => searchParam(page, "sample")).toBe("clean/monthly-report");
    await page.reload();
    expect(JSON.parse(await page.getByTestId("json-editor").inputValue())).toHaveProperty("root");
  });
});

test.describe("diagnostics navigation", () => {
  test("clicking a diagnostic focuses the editor and selects the node", async ({ page }) => {
    await page.goto("/?sample=compat/unknown-keys");
    const item = page.locator('[data-testid="schema-diagnostic"][data-path="root.children[0]"]');
    await item.click();
    const editor = page.getByTestId("json-editor");
    await expect(editor).toBeFocused();
    const selected = await editor.evaluate((el) => {
      const t = el as HTMLTextAreaElement;
      return { start: t.selectionStart, end: t.selectionEnd, text: t.value.slice(t.selectionStart, t.selectionEnd) };
    });
    expect(selected.start).toBeLessThan(selected.end);
    expect(JSON.parse(selected.text)).toMatchObject({ id: "c", colour: "red" });
  });

  test("with a duplicate key the diagnostic selects the LAST copy (the one JSON.parse keeps)", async ({ page }) => {
    await page.goto("/?sample=clean/kpi-dashboard");
    const editor = page.getByTestId("json-editor");
    // The first copy is satisfied by the renderer (0.0.0); the last one (9.0.0) is too new and is the kept value.
    const text = (await editor.inputValue()).replace("{", '{\n  "minRenderer": "0.0.0",\n  "minRenderer": "9.0.0",');
    await editor.fill(text);
    const item = page.locator('[data-testid="schema-diagnostic"][data-code="renderer_too_old"][data-path="minRenderer"]');
    await item.click();
    await expect(editor).toBeFocused();
    const selection = await editor.evaluate((el) => {
      const t = el as HTMLTextAreaElement;
      return { start: t.selectionStart, text: t.value.slice(t.selectionStart, t.selectionEnd) };
    });
    expect(selection.text).toBe('"9.0.0"');
    expect(selection.start).toBe(text.lastIndexOf('"9.0.0"'));
  });

  test("a document-level diagnostic (empty path) moves the caret to the start", async ({ page }) => {
    await page.goto("/?sample=compat/unknown-keys");
    await page.locator('[data-testid="schema-diagnostic"][data-path=""]').click();
    const editor = page.getByTestId("json-editor");
    await expect(editor).toBeFocused();
    expect(await editor.evaluate((el) => (el as HTMLTextAreaElement).selectionStart)).toBe(0);
  });
});
