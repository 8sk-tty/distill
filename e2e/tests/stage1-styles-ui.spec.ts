// T1.11: UI parts against the harness page /parts.html (apps/playground/src/e2e/parts.tsx).
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { MIN_TOUCH_TARGET_PX } from "../../packages/react/src/internal/constants.ts";

type Theme = "default" | "shadcn";
type Scheme = "light" | "dark";
const KINDS = ["invalid", "unsupported", "missing-resolver", "data-error", "render-error"] as const;

function partsUrl(opts: { theme?: Theme; scheme?: Scheme; width?: number } = {}): string {
  const p = new URLSearchParams({ theme: opts.theme ?? "default", scheme: opts.scheme ?? "light" });
  if (opts.width !== undefined) p.set("width", String(opts.width));
  return `/parts.html?${p}`;
}

async function openParts(page: Page, opts: Parameters<typeof partsUrl>[0] = {}) {
  await page.goto(partsUrl(opts));
  await expect(page.getByTestId("ds-root")).toBeVisible();
}

/** Resolved colour of a CSS expression evaluated inside `.ds-root` (normalised by the browser). */
async function resolveColor(page: Page, expr: string): Promise<string> {
  return page.getByTestId("ds-root").evaluate((root, value) => {
    const probe = document.createElement("span");
    probe.style.color = value;
    root.appendChild(probe);
    const out = getComputedStyle(probe).color;
    probe.remove();
    return out;
  }, expr);
}

const tabs = (page: Page) => page.getByTestId("part-tabs").getByRole("tab");
const selectedTab = (page: Page) =>
  page.getByTestId("part-tabs").locator('[role="tab"][aria-selected="true"]');

test.describe("Tabs keyboard + ARIA", () => {
  test("arrow keys move focus and select (automatic activation), wrapping at both ends", async ({
    page,
  }) => {
    await openParts(page);
    const all = tabs(page);
    const n = await all.count();
    expect(n).toBeGreaterThan(3);
    await expect(all.first()).toHaveAttribute("aria-selected", "true");

    await all.first().focus();
    await page.keyboard.press("ArrowRight");
    await expect(all.nth(1)).toBeFocused();
    await expect(all.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(all.first()).toHaveAttribute("aria-selected", "false");
    await expect(page.getByTestId("tabs-value")).toHaveText("monthly");

    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft"); // wraps to the last
    await expect(all.nth(n - 1)).toBeFocused();
    await expect(all.nth(n - 1)).toHaveAttribute("aria-selected", "true");

    await page.keyboard.press("ArrowRight"); // wraps to the first
    await expect(all.first()).toBeFocused();
    await expect(all.first()).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("tabs-value")).toHaveText("overview");
  });

  test("modifier combinations are left to the browser (no selection change, no preventDefault)", async ({
    page,
  }) => {
    await openParts(page);
    const all = tabs(page);
    await all.first().focus();
    // Dispatch ArrowRight with each modifier on the focused tab (a real Alt+Arrow would navigate the page).
    const results = await all.first().evaluate((el) => {
      const out: Record<string, { prevented: boolean; selected: string | null }> = {};
      for (const [name, init] of Object.entries({
        alt: { altKey: true },
        ctrl: { ctrlKey: true },
        meta: { metaKey: true },
        plain: {},
      })) {
        const ev = new KeyboardEvent("keydown", {
          key: "ArrowRight",
          bubbles: true,
          cancelable: true,
          ...init,
        });
        el.dispatchEvent(ev);
        out[name] = {
          prevented: ev.defaultPrevented,
          selected:
            el.closest('[role="tablist"]')?.querySelector('[aria-selected="true"]')?.textContent ??
            null,
        };
      }
      return out;
    });
    expect(results.alt?.selected).toBe("概要");
    expect(results.ctrl?.selected).toBe("概要");
    expect(results.meta?.selected).toBe("概要");
    expect(results.alt?.prevented).toBe(false);
    expect(results.ctrl?.prevented).toBe(false);
    expect(results.meta?.prevented).toBe(false);
    // the plain press (last dispatched) is handled and moved the selection once; the modified ones did not
    expect(results.plain?.prevented).toBe(true);
    await expect(page.getByTestId("tabs-value")).toHaveText("monthly");
  });

  test("Home and End jump to the first and last tab", async ({ page }) => {
    await openParts(page);
    const all = tabs(page);
    const n = await all.count();
    await all.nth(2).click();
    await expect(all.nth(2)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("End");
    await expect(all.nth(n - 1)).toBeFocused();
    await expect(all.nth(n - 1)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Home");
    await expect(all.first()).toBeFocused();
    await expect(all.first()).toHaveAttribute("aria-selected", "true");
  });

  test("roving tabindex: exactly the selected tab is a tab stop and follows the selection", async ({
    page,
  }) => {
    await openParts(page);
    const all = tabs(page);
    const n = await all.count();
    for (const step of [0, 1, 3]) {
      await all.nth(step).click();
      for (let i = 0; i < n; i++)
        await expect(all.nth(i)).toHaveAttribute("tabindex", i === step ? "0" : "-1");
    }
  });

  test("Tab leaves the tablist: onto the panel, or onto the next control", async ({ page }) => {
    await openParts(page);
    await tabs(page).nth(1).focus();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("part-tabs-panel")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(selectedTab(page)).toBeFocused(); // back onto the selected tab only

    const few = page.getByTestId("part-tabs-few").getByRole("tab");
    await few.first().focus();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("after-tabs")).toBeFocused();
  });

  test("tablist is named, tabs control the panel and the panel is labelled by its tab", async ({
    page,
  }) => {
    await openParts(page);
    const list = page.getByTestId("part-tabs").getByRole("tablist");
    await expect(list).toHaveAttribute("aria-label", "表示の切り替え");
    const sel = selectedTab(page);
    const controls = await sel.getAttribute("aria-controls");
    expect(controls).toBeTruthy();
    const panel = page.getByTestId("part-tabs-panel");
    await expect(panel).toHaveAttribute("id", controls as string);
    await expect(panel).toHaveAttribute(
      "aria-labelledby",
      (await sel.getAttribute("id")) as string,
    );
    await expect(panel).toHaveAttribute("role", "tabpanel");
  });

  test("selecting a tab shifts nothing (every tab keeps its box)", async ({ page }) => {
    await openParts(page);
    const all = tabs(page);
    // Boxes relative to the tablist (clicking scrolls the page, which moves absolute positions).
    const boxes = async () =>
      Promise.all(
        (await all.all()).map(async (t) => {
          const b = (await t.boundingBox()) as {
            x: number;
            y: number;
            width: number;
            height: number;
          };
          const l = (await page.getByTestId("part-tabs").getByRole("tablist").boundingBox()) as {
            x: number;
            y: number;
          };
          return { x: b.x - l.x, y: b.y - l.y, width: b.width, height: b.height };
        }),
      );
    const before = await boxes();
    expect(before.length).toBe(6);
    await all.nth(2).click();
    await all.nth(4).click();
    expect(await boxes()).toEqual(before);
  });

  test("many tabs scroll inside the list on a narrow screen, the page does not overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await openParts(page, { width: 358 });
    const list = page.getByTestId("part-tabs").getByRole("tablist");
    expect(await list.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await tabs(page).last().focus();
    await expect(tabs(page).last()).toBeInViewport();
  });
});

test.describe("Select", () => {
  test("is a native select named by its label and controlled by `value`", async ({ page }) => {
    await openParts(page);
    const select = page.getByTestId("part-select").locator("select");
    await expect(select).toHaveAccessibleName("表示の切り替え");
    await expect(select).toHaveValue("overview");
    await select.selectOption("region");
    await expect(page.getByTestId("select-value")).toHaveText("region");
    await expect(select).toHaveValue("region");
    expect(await select.evaluate((el) => el.tagName)).toBe("SELECT");
  });

  test("keyboard: Tab reaches it and type-ahead changes the value (native behaviour)", async ({
    page,
  }) => {
    // Arrow keys / Home / End open the native popup on macOS Chromium, so type-ahead (Latin labels) is the portable probe.
    await openParts(page);
    const select = page.getByTestId("part-select-latin").locator("select");
    await page.getByTestId("part-select").locator("select").focus();
    await page.keyboard.press("Tab");
    await expect(select).toBeFocused();
    await expect(select).toHaveAccessibleName("Fruit");
    await page.keyboard.press("c");
    await expect(select).toHaveValue("cherry");
    await expect(page.getByTestId("fruit-value")).toHaveText("cherry");
  });

  test("the chevron does not take pointer events away from the select", async ({ page }) => {
    await openParts(page);
    const select = page.getByTestId("part-select").locator("select");
    await select.scrollIntoViewIfNeeded();
    const box = (await select.boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    const hit = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x as number, y as number)?.tagName,
      [box.x + box.width - 14, box.y + box.height / 2],
    );
    expect(hit).toBe("SELECT");
  });
});

test.describe("Touch targets", () => {
  for (const viewport of [390, 1280]) {
    test(`every button, tab and select is at least ${MIN_TOUCH_TARGET_PX}px (viewport ${viewport})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport, height: 900 });
      await openParts(page, { width: viewport - 32 });
      const targets = page.locator('[data-testid="ds-root"] :is(button, [role="tab"], select)');
      const count = await targets.count();
      expect(count).toBeGreaterThanOrEqual(5 + 6 + 3 + 1 + 1);
      for (let i = 0; i < count; i++) {
        const box = await targets.nth(i).boundingBox();
        expect(box, `target #${i}`).not.toBeNull();
        expect(box?.width, `target #${i} width`).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
        expect(box?.height, `target #${i} height`).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
      }
    });
  }

  test("the 44px floor holds when the host root font size is small", async ({ page }) => {
    await openParts(page); // waits for .ds-root to render
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "10px";
    });
    const targets = await page
      .locator('[data-testid="ds-root"] :is(button, [role="tab"], select)')
      .all();
    expect(targets.length).toBeGreaterThanOrEqual(5 + 6 + 3 + 1 + 1);
    for (const t of targets) {
      const box = (await t.boundingBox()) as { width: number; height: number };
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
    }
  });
});

test.describe("Fallback", () => {
  test("each kind shows its kind, title, message and block id", async ({ page }) => {
    await openParts(page);
    for (const kind of KINDS) {
      const fb = page.getByTestId(`part-fallback-${kind}`).locator("[data-fallback]");
      await expect(fb).toHaveAttribute("data-fallback", kind);
      await expect(fb).toHaveAttribute("data-block-id", `block-${kind}`);
      await expect(fb).toContainText("売上の推移");
      await expect(fb.locator("button")).toHaveCount(0);
      await expect(fb).toHaveAttribute(
        "role",
        kind === "data-error" || kind === "render-error" ? "alert" : "note",
      );
    }
  });

  test("retry fires once per click, only where onRetry was passed", async ({ page }) => {
    await openParts(page);
    for (const kind of KINDS) {
      const button = page.getByTestId(`part-fallback-${kind}-retry`).getByRole("button");
      await expect(button).toHaveCount(1);
      await button.click();
    }
    await page.getByTestId("part-fallback-data-error-retry").getByRole("button").click();
    const counts = JSON.parse((await page.getByTestId("retry-counts").textContent()) ?? "{}");
    expect(counts).toEqual({
      invalid: 1,
      unsupported: 1,
      "missing-resolver": 1,
      "data-error": 2,
      "render-error": 1,
    });
  });

  test("kinds are told apart by more than colour (glyph markup and border style differ)", async ({
    page,
  }) => {
    await openParts(page);
    const sig = await Promise.all(
      KINDS.map(async (kind) => {
        const fb = page.getByTestId(`part-fallback-${kind}`).locator("[data-fallback]");
        const glyph = await fb.locator("svg").first().innerHTML();
        const borderStyle = await fb.evaluate((el) => getComputedStyle(el).borderTopStyle);
        return { glyph, borderStyle };
      }),
    );
    expect(new Set(sig.map((s) => s.glyph)).size).toBe(KINDS.length);
    expect(new Set(sig.map((s) => s.borderStyle)).size).toBeGreaterThanOrEqual(4);
  });
});

test.describe("Skeleton", () => {
  test("hidden from assistive tech, pulses normally, is still under reduced motion", async ({
    page,
  }) => {
    await openParts(page);
    const bar = page.getByTestId("part-skeleton-block").locator('[aria-hidden="true"]').first();
    await expect(bar).toHaveCSS("animation-name", "ds-pulse");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(bar).toHaveCSS("animation-name", "none");
    const lines = page.getByTestId("part-skeleton-lines").locator('[aria-hidden="true"] > div');
    await expect(lines).toHaveCount(4);
    await expect(lines.first()).toHaveCSS("animation-name", "none");
  });
});

test.describe("Roles", () => {
  test("banners and cards", async ({ page }) => {
    await openParts(page);
    await expect(page.getByTestId("part-banner-info").getByRole("status")).toContainText(
      "Distill 0.1",
    );
    await expect(page.getByTestId("part-banner-warning").getByRole("alert")).toContainText(
      "Distill 0.2",
    );
    await expect(page.getByTestId("part-card").getByRole("region", { name: "売上" })).toBeVisible();
  });
});

const VARIANTS: { theme: Theme; scheme: Scheme }[] = [
  { theme: "default", scheme: "light" },
  { theme: "default", scheme: "dark" },
  { theme: "shadcn", scheme: "light" },
  { theme: "shadcn", scheme: "dark" },
];

test.describe("Theme variables resolve through the documented chain", () => {
  test("default theme: --distill-* wins over the default; dark changes the resolved background", async ({
    page,
  }) => {
    await openParts(page, { theme: "default", scheme: "light" });
    const lightBg = await resolveColor(page, "var(--ds-bg)");
    expect(lightBg).not.toBe("");
    await page
      .getByTestId("ds-root")
      .evaluate((el) => el.style.setProperty("--distill-primary", "rgb(1, 2, 3)"));
    expect(await resolveColor(page, "var(--ds-primary)")).toBe("rgb(1, 2, 3)");

    await openParts(page, { theme: "default", scheme: "dark" });
    expect(await resolveColor(page, "var(--ds-bg)")).not.toBe(lightBg);
  });

  test("shadcn theme: --ds-primary comes from the host's --primary; --distill-primary wins over it", async ({
    page,
  }) => {
    await openParts(page, { theme: "shadcn", scheme: "light" });
    const hostPrimary = await resolveColor(page, "var(--primary)");
    expect(await resolveColor(page, "var(--ds-primary)")).toBe(hostPrimary);
    expect(await resolveColor(page, "var(--ds-bg)")).toBe(
      await resolveColor(page, "var(--background)"),
    );
    await page
      .getByTestId("ds-root")
      .evaluate((el) => el.style.setProperty("--distill-primary", "rgb(1, 2, 3)"));
    expect(await resolveColor(page, "var(--ds-primary)")).toBe("rgb(1, 2, 3)");

    // the default theme on the same host variables does NOT read them
    await openParts(page, { theme: "default", scheme: "light" });
    expect(await resolveColor(page, "var(--ds-primary)")).not.toBe(hostPrimary);
  });

  test("shadcn dark: the host's dark values flow through", async ({ page }) => {
    await openParts(page, { theme: "shadcn", scheme: "dark" });
    expect(await resolveColor(page, "var(--ds-bg)")).toBe(
      await resolveColor(page, "var(--background)"),
    );
    expect(await resolveColor(page, "var(--ds-primary)")).toBe(
      await resolveColor(page, "var(--primary)"),
    );
    await openParts(page, { theme: "shadcn", scheme: "light" });
    const lightBg = await resolveColor(page, "var(--ds-bg)");
    await openParts(page, { theme: "shadcn", scheme: "dark" });
    expect(await resolveColor(page, "var(--ds-bg)")).not.toBe(lightBg);
  });

  test("variables are defined on .ds-root, never on :root", async ({ page }) => {
    await openParts(page);
    const onHtml = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--ds-bg").trim(),
    );
    expect(onHtml).toBe("");
    const onRoot = await page
      .getByTestId("ds-root")
      .evaluate((el) => getComputedStyle(el).getPropertyValue("--ds-bg").trim());
    expect(onRoot).not.toBe("");
  });
});

test.describe("Screenshots (evidence for review)", () => {
  const dir = join(import.meta.dirname, "../../.devflow/evidence");
  const PARTS = [
    "part-card",
    "part-badge",
    "part-skeleton",
    "part-fallbacks",
    "part-banners",
    "part-tabs-group",
    "part-select-group",
  ];
  mkdirSync(dir, { recursive: true });

  for (const { theme, scheme } of VARIANTS) {
    test(`${theme} / ${scheme}`, async ({ page }) => {
      await page.setViewportSize({ width: 900, height: 1200 });
      await openParts(page, { theme, scheme, width: 860 });
      await page.emulateMedia({ reducedMotion: "reduce" }); // still skeletons
      await page.getByTestId("tabs-value").evaluate((el) => el.blur?.());
      // focus ring of a tab and of the select, in the same pass
      await tabs(page).nth(1).focus();
      await page.keyboard.press("ArrowLeft");
      const variant = `${theme}-${scheme}`;
      await page
        .getByTestId("ds-root")
        .screenshot({ path: join(dir, `styles-page-${variant}.png`) });
      for (const part of PARTS) {
        const target: Locator = page.getByTestId(part);
        await target.screenshot({
          path: join(dir, `styles-${part.replace(/^part-/, "")}-${variant}.png`),
        });
      }
      await page.getByTestId("part-select").locator("select").focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
      await page
        .getByTestId("part-select-group")
        .screenshot({ path: join(dir, `styles-select-focus-${variant}.png`) });
      await page.setViewportSize({ width: 390, height: 900 });
      await page.goto(partsUrl({ theme, scheme, width: 358 }));
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page
        .getByTestId("ds-root")
        .screenshot({ path: join(dir, `styles-page-narrow-${variant}.png`) });
    });
  }
});
