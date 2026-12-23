// Playground app (T1.12). Asserts Playground-owned DOM only (test ids), not renderer output or readiness.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { manifest } from "../fixtures/samples.ts";

const sampleNames: { name: string; expected: string[] }[] = [
  ...Object.entries(manifest.clean).map(([n]) => ({ name: `clean/${n}`, expected: [] })),
  ...Object.entries(manifest.compat).map(([n, m]) => ({
    name: `compat/${n}`,
    expected: m.parserWithVersion ?? m.parser,
  })),
  ...Object.entries(manifest.reserved).map(([n, m]) => ({
    name: `reserved/${n}`,
    expected: m.parser ?? [],
  })),
];

const searchParam = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);

const diagnosticCodes = (items: Locator) =>
  items.evaluateAll((els) =>
    [...new Set(els.map((el) => el.getAttribute("data-code") ?? ""))].sort(),
  );

test.describe("sample loading", () => {
  for (const { name, expected } of sampleNames) {
    test(`${name} loads and its tolerant diagnostics match the manifest`, async ({
      page,
    }, testInfo) => {
      await page.goto(`/?sample=${name}`);
      await expect(page.getByTestId("sample-picker")).toHaveValue(name);
      const editor = page.getByTestId("json-editor");
      await expect(editor).not.toHaveValue("");
      const text = await editor.inputValue();
      expect(() => JSON.parse(text)).not.toThrow();
      await expect(page.getByTestId("parse-error")).toHaveCount(0);
      await expect(page.getByTestId("preview")).toBeVisible();
      await expect
        .poll(() => diagnosticCodes(page.getByTestId("schema-diagnostic")))
        .toEqual([...expected].sort());
      if (name === "clean/monthly-report")
        await page.screenshot({ path: testInfo.outputPath("clean-sample.png") });
    });
  }
});

test.describe("malformed JSON", () => {
  test("a stray character reports line, column and reason; schema validation is skipped", async ({
    page,
  }, testInfo) => {
    await page.goto("/?sample=clean/kpi-dashboard");
    const editor = page.getByTestId("json-editor");
    const original = await editor.inputValue();
    // Put "@" at the start of the content of line 3 (1-based).
    const lines = original.split("\n");
    const indent = (lines[2] ?? "").length - (lines[2] ?? "").trimStart().length;
    lines[2] = `${(lines[2] ?? "").slice(0, indent)}@${(lines[2] ?? "").slice(indent)}`;
    await editor.fill(lines.join("\n"));

    const errors = page.getByTestId("parse-error");
    await expect(errors.filter({ hasText: `line 3, column ${indent + 1}` }).first()).toContainText(
      /InvalidSymbol/,
    );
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
    await expect(
      page.getByTestId("parse-error").filter({ hasText: "line 3, column 1" }).first(),
    ).toContainText(/Expected/);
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
  test("a top-level __proto__ key is kept by the parser and reported as an unknown key", async ({
    page,
  }) => {
    await page.goto("/?sample=clean/kpi-dashboard");
    const editor = page.getByTestId("json-editor");
    await editor.fill((await editor.inputValue()).replace("{", '{\n  "__proto__": { "x": 1 },'));
    const item = page.locator(
      '[data-testid="schema-diagnostic"][data-code="unknown_key"][data-path=""]',
    );
    await expect(item).toContainText("__proto__");
    await expect(page.getByTestId("parse-error")).toHaveCount(0);
  });
});

test.describe("strict mode", () => {
  test("unknown keys are warnings when tolerant and errors when strict, and the URL keeps the choice", async ({
    page,
  }, testInfo) => {
    await page.goto("/?sample=compat/unknown-keys");
    const items = page.getByTestId("schema-diagnostic");
    const severities = () =>
      items.evaluateAll((els) => [...new Set(els.map((el) => el.getAttribute("data-severity")))]);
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
  test("sample, mode and width come from the controls and survive a reload", async ({
    page,
  }, testInfo) => {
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
      return {
        start: t.selectionStart,
        end: t.selectionEnd,
        text: t.value.slice(t.selectionStart, t.selectionEnd),
      };
    });
    expect(selected.start).toBeLessThan(selected.end);
    expect(JSON.parse(selected.text)).toMatchObject({ id: "c", colour: "red" });
  });

  test("with a duplicate key the diagnostic selects the LAST copy (the one JSON.parse keeps)", async ({
    page,
  }) => {
    await page.goto("/?sample=clean/kpi-dashboard");
    const editor = page.getByTestId("json-editor");
    // The first copy is satisfied by any renderer version (minRenderer 0.0.0); the last one (9.0.0) is too new and is the kept value.
    const text = (await editor.inputValue()).replace(
      "{",
      '{\n  "minRenderer": "0.0.0",\n  "minRenderer": "9.0.0",',
    );
    await editor.fill(text);
    const item = page.locator(
      '[data-testid="schema-diagnostic"][data-code="renderer_too_old"][data-path="minRenderer"]',
    );
    await item.click();
    await expect(editor).toBeFocused();
    const selection = await editor.evaluate((el) => {
      const t = el as HTMLTextAreaElement;
      return { start: t.selectionStart, text: t.value.slice(t.selectionStart, t.selectionEnd) };
    });
    expect(selection.text).toBe('"9.0.0"');
    expect(selection.start).toBe(text.lastIndexOf('"9.0.0"'));
  });

  test("a document-level diagnostic (empty path) moves the caret to the start", async ({
    page,
  }) => {
    await page.goto("/?sample=compat/unknown-keys");
    await page.locator('[data-testid="schema-diagnostic"][data-path=""]').click();
    const editor = page.getByTestId("json-editor");
    await expect(editor).toBeFocused();
    expect(await editor.evaluate((el) => (el as HTMLTextAreaElement).selectionStart)).toBe(0);
  });
});

// Fix round 2: desktop two-pane layout. From 1000px up the page fills the viewport, the header stays, and the editor
// pane and the preview pane scroll on their own; Ctrl+P (print media) puts everything back into normal flow.
test.describe("desktop two-pane layout", () => {
  const box = (loc: Locator) =>
    loc.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });

  test("≥1000px: the document does not scroll; the preview pane scrolls while the header and the editor stay", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/?sample=clean/monthly-report&mode=report");
    const right = page.getByTestId("pane-right");
    const left = page.getByTestId("pane-left");
    await expect(page.getByTestId("preview").locator("[data-distill-block]").first()).toBeVisible();

    const metrics = await page.evaluate(() => ({
      doc: document.documentElement.scrollHeight,
      inner: window.innerHeight,
    }));
    expect(metrics.doc, "the document itself does not scroll").toBeLessThanOrEqual(metrics.inner);
    for (const pane of [left, right]) {
      expect(await pane.evaluate((el) => getComputedStyle(el).overflowY)).toBe("auto");
      expect(await pane.evaluate((el) => getComputedStyle(el).minHeight)).toBe("0px");
    }
    // the report is taller than the pane, so the pane scrolls
    await expect
      .poll(() => right.evaluate((el) => el.scrollHeight - el.clientHeight))
      .toBeGreaterThan(100);

    const header = page.locator("header.pg-header");
    const editor = page.getByTestId("json-editor");
    const before = { header: await box(header), editor: await box(editor) };
    await right.evaluate((el) => el.scrollTo(0, 400));
    await expect.poll(() => right.evaluate((el) => el.scrollTop)).toBeGreaterThan(100);
    expect(await page.evaluate(() => window.scrollY), "the window did not scroll").toBe(0);
    expect(await box(header)).toEqual(before.header);
    expect(await box(editor), "the editor stays where it was").toEqual(before.editor);
    await expect(editor).toBeInViewport();
    await expect(header).toBeInViewport();

    // the editor pane scrolls on its own too: the preview does not move
    const scrolled = await right.evaluate((el) => el.scrollTop);
    await left.evaluate((el) => el.scrollTo(0, 99999));
    expect(await right.evaluate((el) => el.scrollTop)).toBe(scrolled);
  });

  test("the scroll box has 16px of padding and .pg-preview's CSS width is still the chosen width", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/?sample=clean/monthly-report&width=390");
    const preview = page.getByTestId("preview");
    await expect(preview).toHaveCSS("width", "390px");
    const scrollBox = page.locator(".pg-scroll");
    for (const side of ["top", "right", "bottom", "left"])
      await expect(scrollBox).toHaveCSS(`padding-${side}`, "16px");
    await expect(preview).toHaveCSS("padding-left", "0px");
  });

  test("<1000px: stacked and usable, the document scrolls and no pane clips", async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 700 });
    await page.goto("/?sample=clean/monthly-report&mode=report");
    await expect(page.getByTestId("preview").locator("[data-distill-block]").first()).toBeVisible();
    for (const id of ["pane-left", "pane-right"])
      expect(await page.getByTestId(id).evaluate((el) => getComputedStyle(el).overflowY)).toBe(
        "visible",
      );
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(700);
  });

  test("Ctrl+P: under print media nothing clips the preview; the print tree is whole and its charts stay inside it", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/?sample=clean/monthly-report&mode=report");
    await expect(page.getByTestId("preview").locator("[data-distill-block]").first()).toBeVisible();
    // The width picker narrows the preview box (inline style): Ctrl+P must not lay the report out in it.
    await page.getByTestId("width-select").selectOption("390");
    await expect(page.getByTestId("preview")).toHaveCSS("width", "390px");
    await page.emulateMedia({ media: "print" });
    // What the browser does for Ctrl+P: beforeprint swaps in the print tree (committed synchronously).
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await page.waitForFunction(() => document.querySelectorAll("svg.recharts-surface").length >= 3);
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );

    // Only the report prints: the header and the editor pane (editor, status, diagnostics) are not rendered.
    await expect(page.locator("header.pg-header")).toHaveCSS("display", "none");
    await expect(page.getByTestId("pane-left")).toHaveCSS("display", "none");
    await expect(page.getByTestId("json-editor")).toBeHidden();
    await expect(page.getByTestId("pane-right")).toBeVisible();

    // The screen gray (body, wrappers) must not print: the canvas takes the body background, so a gray body would fill the space below the report on the last page.
    const backgrounds = await page.evaluate(() => {
      const found: string[] = [];
      const clear = (bg: string) =>
        bg === "rgba(0, 0, 0, 0)" || bg === "transparent" || bg === "rgb(255, 255, 255)";
      for (
        let el: HTMLElement | null = (document.querySelector("[data-distill-root]") as HTMLElement)
          .parentElement;
        el;
        el = el.parentElement
      ) {
        const bg = getComputedStyle(el).backgroundColor;
        if (!clear(bg)) found.push(`${el.className || el.tagName}: ${bg}`);
      }
      return found;
    });
    expect(
      backgrounds,
      "every wrapper around the print tree, up to <html>, is white or transparent in print",
    ).toEqual([]);

    const m = await page.evaluate(() => {
      const root = document.querySelector("[data-distill-root]") as HTMLElement;
      const r = root.getBoundingClientRect();
      const clipping: string[] = [];
      for (
        let el: HTMLElement | null = root;
        el && el !== document.documentElement;
        el = el.parentElement
      ) {
        const cs = getComputedStyle(el);
        if (cs.overflowX !== "visible" || cs.overflowY !== "visible")
          clipping.push(`${el.className || el.tagName}: ${cs.overflowX}/${cs.overflowY}`);
        if (el !== root && cs.height === `${window.innerHeight}px`)
          clipping.push(`${el.className || el.tagName}: height ${cs.height}`);
      }
      const charts = [...root.querySelectorAll("svg.recharts-surface")].map((svg) =>
        svg.getBoundingClientRect(),
      );
      return {
        clipping,
        bottom: r.bottom + window.scrollY,
        doc: document.documentElement.scrollHeight,
        root: { left: r.left, right: r.right, width: r.width },
        preview: (
          document.querySelector('[data-testid="preview"]') as HTMLElement
        ).getBoundingClientRect().width,
        overflow: Math.max(
          0,
          ...charts.map((c) => c.right - r.right),
          ...charts.map((c) => r.left - c.left),
        ),
        charts: charts.length,
        docScrollWidth: document.documentElement.scrollWidth,
        docClientWidth: document.documentElement.clientWidth,
      };
    });
    console.log(
      `PLAYGROUND-CTRLP width 390 picked: preview ${m.preview}px, print tree ${m.root.width}px at a 1280px viewport`,
    );
    expect(m.preview, "the 390px width picker does not narrow the print layout").toBeGreaterThan(
      390,
    );
    expect(
      Math.abs(m.root.width - 703),
      "the print tree is about the A4 content width (703px) at a wide viewport, not the picked 390px",
    ).toBeLessThanOrEqual(2);
    expect(m.clipping, "no ancestor of the print tree clips or is viewport-high").toEqual([]);
    expect(m.doc, "the document is as tall as the whole print tree").toBeGreaterThanOrEqual(
      m.bottom - 1,
    );
    expect(
      m.bottom,
      "the print tree is taller than the screen, so it really had to flow",
    ).toBeGreaterThan(720);
    expect(m.charts).toBeGreaterThanOrEqual(3);
    console.log(
      `PLAYGROUND-CTRLP chart overflow beyond the print tree: ${m.overflow}px (root ${m.root.width}px)`,
    );
    expect(m.overflow, "charts stay inside the print tree").toBeLessThanOrEqual(0.5);
    expect(m.docScrollWidth, "no horizontal overflow").toBeLessThanOrEqual(m.docClientWidth + 0.5);

    // A real print lays out at the A4 content width (186mm = 703px), where the <1000px layout applies: charts still inside the tree.
    await page.setViewportSize({ width: 703, height: 1000 });
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
    const a4 = await page.evaluate(() => {
      const root = document.querySelector("[data-distill-root]") as HTMLElement;
      const r = root.getBoundingClientRect();
      const charts = [...root.querySelectorAll("svg.recharts-surface")].map((svg) =>
        svg.getBoundingClientRect(),
      );
      return {
        rootWidth: r.width,
        preview: (
          document.querySelector('[data-testid="preview"]') as HTMLElement
        ).getBoundingClientRect().width,
        overflow: Math.max(
          0,
          ...charts.map((c) => c.right - r.right),
          ...charts.map((c) => r.left - c.left),
        ),
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      };
    });
    expect(
      a4.preview,
      "the preview box fills the A4 content width, not the picked 390px",
    ).toBeGreaterThan(390);
    expect(
      Math.abs(a4.rootWidth - 703),
      "the print tree is about the A4 content width (703px)",
    ).toBeLessThanOrEqual(2);
    console.log(
      `PLAYGROUND-CTRLP at 703px: chart overflow beyond the print tree ${a4.overflow}px, root ${a4.rootWidth}px, page scrollWidth ${a4.scrollWidth} vs ${a4.clientWidth}`,
    );
    expect(
      a4.overflow,
      "charts stay inside the print tree at the A4 content width",
    ).toBeLessThanOrEqual(0.5);
    expect(a4.scrollWidth, "no horizontal overflow at the A4 content width").toBeLessThanOrEqual(
      a4.clientWidth + 0.5,
    );
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await page.emulateMedia({ media: null });
  });

  test("Ctrl+P registers no print-media listener, and the print tree stays until afterprint", async ({
    page,
  }) => {
    // Chrome fires matchMedia('print') change(matches:false) ~50ms after beforeprint while the dialog is still open, so the app must not listen to it at all: capture every print listener (addEventListener and legacy addListener).
    await page.addInitScript(() => {
      const captured = new Set<(event: unknown) => void>();
      (window as unknown as { __printMediaListeners: typeof captured }).__printMediaListeners =
        captured;
      const original = window.matchMedia.bind(window);
      window.matchMedia = (query: string) => {
        const mql = original(query);
        if (query.trim() === "print") {
          const add = mql.addEventListener.bind(mql) as (
            type: string,
            listener: EventListenerOrEventListenerObject,
            options?: unknown,
          ) => void;
          (mql as { addEventListener: unknown }).addEventListener = (
            type: string,
            listener: EventListenerOrEventListenerObject,
            options?: unknown,
          ) => {
            if (type === "change" && typeof listener === "function")
              captured.add(listener as (event: unknown) => void);
            add(type, listener, options);
          };
          // Legacy MediaQueryList.addListener (Safari < 14 style) counts as a print listener too.
          const addLegacy = (
            mql as unknown as { addListener(listener: (event: unknown) => void): void }
          ).addListener.bind(mql);
          (mql as unknown as { addListener: unknown }).addListener = (
            listener: (event: unknown) => void,
          ) => {
            if (typeof listener === "function") captured.add(listener);
            addLegacy(listener);
          };
        }
        return mql;
      };
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/?sample=clean/monthly-report&mode=dashboard");
    const root = page.locator("[data-distill-root]");
    await expect(root).toHaveAttribute("data-distill-target", "screen");
    await expect(root.getByRole("tablist").first()).toBeVisible();
    await page.emulateMedia({ media: "print" });

    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await expect(root).toHaveAttribute("data-distill-target", "print");
    const registered = await page.evaluate(
      () =>
        (window as unknown as { __printMediaListeners: Set<unknown> }).__printMediaListeners.size,
    );
    // The contract: the app registers no listener on matchMedia('print') (restoring on its change would put the screen tree back while the dialog is open).
    expect(
      registered,
      "number of distinct listeners the app registered on matchMedia('print') (addEventListener or addListener)",
    ).toBe(0);
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
    await expect(root, "still the print tree after beforeprint").toHaveAttribute(
      "data-distill-target",
      "print",
    );
    await expect(root.getByRole("tablist"), "no tabs in the print tree").toHaveCount(0);
    await page.waitForFunction(() => document.querySelectorAll("svg.recharts-surface").length >= 3);

    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await expect(root, "afterprint restores the screen tree").toHaveAttribute(
      "data-distill-target",
      "screen",
    );
    await expect(root.getByRole("tablist").first()).toBeVisible();
    await page.emulateMedia({ media: null });
  });
});
