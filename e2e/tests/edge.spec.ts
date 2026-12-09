// T2.5 edge cases on the bare e2e page (/e2e.html?scenario=...; documents in apps/playground/src/e2e/docs.ts).
// No fixed sleeps: waits are conditions (readiness attribute, polls). Label text of controls that
// w-polish-fixes is changing is never asserted; blocks are found by data-distill-block / role / aria.
import { expect, test, type Page } from "@playwright/test";

type Probe = {
  ready: boolean;
  errors: number;
  events: {
    kind: string;
    diagnostics?: { code: string }[];
    blockId?: string;
    sourceKey?: string;
  }[];
  resolverCalls: { sourceKey: string; page: number; aborted: boolean }[];
  readyLog: string[];
  readyAt: number | null;
  readyCount: number;
  stateChanges: {
    switch: Record<string, string>;
    sort: Record<string, { field: string; dir: string }[]>;
  }[];
};

/** URL of a scenario on the bare page; extra parameters are plain strings. */
export const scenarioUrl = (scenario: string, extra: Record<string, string> = {}): string =>
  `/e2e.html?${new URLSearchParams({ scenario, ...extra })}`;

const probe = (page: Page): Promise<Probe> =>
  page.evaluate(
    () =>
      JSON.parse(JSON.stringify((window as unknown as { __distill: unknown }).__distill)) as never,
  );
const root = (page: Page) => page.locator("[data-distill-root]");
const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);
const frames = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );
/** Ready, then two frames: a wrongly repeated call or a late flip would already show. */
async function settle(page: Page): Promise<void> {
  await expect(root(page)).toHaveAttribute("data-distill-ready", "true");
  await frames(page);
}
const codes = (p: Probe): string[] =>
  p.events.flatMap((e) =>
    e.kind === "diagnostics" ? (e.diagnostics ?? []).map((d) => d.code) : [],
  );

test.describe("page harness: resolvers keyed by sourceKey", () => {
  test("(a) two ref datasets sharing one sourceKey both get their own columns", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(scenarioUrl("shared-source"));
    await settle(page);
    // Mock cells read `<label> <n>`: a table whose columns the resolver did not know would show "—".
    await expect(
      block(page, "table-a").locator("tbody td", { hasText: /^alphaId 1$/ }),
    ).toHaveCount(1);
    await expect(block(page, "table-b").locator("tbody td", { hasText: /^betaId 1$/ })).toHaveCount(
      1,
    );
    const p = await probe(page);
    expect(p.errors).toBe(0);
    expect(errors).toEqual([]);
    // one wrapper per sourceKey: every call is recorded under it, page 0 each, none aborted
    expect(p.resolverCalls.length).toBeGreaterThanOrEqual(1);
    expect(
      p.resolverCalls.every((c) => c.sourceKey === "shared" && c.page === 0 && !c.aborted),
    ).toBe(true);
  });

  for (const key of ["__proto__", "constructor", "toString"]) {
    test(`(b) a sourceKey named ${key} is an ordinary key`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(scenarioUrl("proto-key", { key }));
      await settle(page);
      await expect(block(page, "table-p").locator("tbody td", { hasText: /^pId 1$/ })).toHaveCount(
        1,
      );
      const p = await probe(page);
      expect(p.resolverCalls).toEqual([{ sourceKey: key, page: 0, aborted: false }]);
      expect(p.errors).toBe(0);
      expect(errors).toEqual([]);
    });
  }
});

/** True when the root left the ready state after it first became ready (any value but "true", including "absent"). */
const droppedAfterReady = (log: string[]): boolean => {
  const first = log.indexOf("true");
  return first >= 0 && log.slice(first).some((v) => v !== "true");
};

test.describe("R1: the parent re-renders with a new inline resolvers object (same document)", () => {
  test("no extra resolver calls, no flicker back to not-ready, no new events", async ({ page }) => {
    await page.goto(scenarioUrl("rerender"));
    await settle(page);
    const before = await probe(page);
    expect(before.resolverCalls.length).toBeGreaterThanOrEqual(1);
    expect(before.errors).toBe(0);
    for (let n = 1; n <= 3; n++) {
      await page.getByTestId("parent-rerender").click();
      await expect(page.getByTestId("parent-renders")).toHaveText(String(n));
      await frames(page);
    }
    await settle(page);
    const after = await probe(page);
    expect(after.resolverCalls).toEqual(before.resolverCalls);
    expect(after.events).toEqual(before.events);
    expect(after.errors).toBe(0);
    expect(droppedAfterReady(after.readyLog), `ready log ${JSON.stringify(after.readyLog)}`).toBe(
      false,
    );
    await expect(root(page)).toHaveAttribute("data-distill-ready", "true");
  });
});

test.describe("R1 positive control", () => {
  test("the no-flicker helper does report a drop (attribute removed, or set to false, after ready)", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("rerender"));
    await settle(page);
    expect(droppedAfterReady((await probe(page)).readyLog)).toBe(false);
    await root(page).evaluate((el) => {
      el.removeAttribute("data-distill-ready");
    });
    await expect.poll(async () => (await probe(page)).readyLog.includes("absent")).toBe(true);
    await root(page).evaluate((el) => {
      el.setAttribute("data-distill-ready", "true");
    });
    await expect.poll(async () => (await probe(page)).readyLog.length).toBeGreaterThanOrEqual(3);
    expect(droppedAfterReady((await probe(page)).readyLog)).toBe(true);
  });
});

test.describe("custom block failures stay inside their block", () => {
  test("a block that throws while rendering: the rest renders, the error is counted, a fallback is shown", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("throwing-block"));
    await settle(page);
    await expect(block(page, "before")).toContainText("ブロックの前");
    await expect(block(page, "after")).toContainText("ブロックの後");
    await expect(page.locator('[data-fallback="render-error"][data-block-id="boom"]')).toHaveCount(
      1,
    );
    const p = await probe(page);
    expect(p.errors).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(p.events)).toContain("boom");
  });

  test("an async block that never settles: readiness times out at 10 s and the timeout is counted", async ({
    page,
  }) => {
    // A real wait (not page.clock): the clock would also fake requestAnimationFrame, which the readiness gate uses.
    test.slow();
    await page.goto(scenarioUrl("async-block"));
    await expect(block(page, "fine")).toContainText("すぐ完了する本文");
    await expect(page.getByTestId("never-settles-never")).toBeVisible();
    await expect(root(page)).not.toHaveAttribute("data-distill-ready", "true");
    await expect(root(page)).toHaveAttribute("data-distill-ready", "true", { timeout: 30_000 });
    const p = await probe(page);
    // readyTimeout defaults to 10 s from the render; readyAt is measured from navigation start
    expect(p.readyAt ?? 0).toBeGreaterThanOrEqual(10_000);
    expect(p.errors).toBeGreaterThanOrEqual(1);
    expect(codes(p)).toContain("ready_timeout");
  });

  test("a missing resolver is a block-level error, not a crash", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(scenarioUrl("missing-resolver"));
    await settle(page);
    await expect(
      page.locator('[data-fallback="missing-resolver"][data-block-id="orders-table"]'),
    ).toHaveCount(1);
    await expect(block(page, "intro")).toContainText("本文は表示される");
    await expect(block(page, "outro")).toContainText("おわり");
    const p = await probe(page);
    expect(p.errors).toBeGreaterThanOrEqual(1);
    expect(p.resolverCalls).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("a plain {} resolvers map has no resolver for a sourceKey named toString (not Object.prototype.toString)", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(scenarioUrl("missing-resolver-proto"));
    await settle(page);
    await expect(
      page.locator('[data-fallback="missing-resolver"][data-block-id="orders-table"]'),
    ).toHaveCount(1);
    expect((await probe(page)).errors).toBeGreaterThanOrEqual(1);
    expect(errors).toEqual([]);
  });
});

test.describe("hidden blocks do not hold readiness", () => {
  test("an unselected switch candidate that would never settle is not mounted, so the page is ready", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("hidden-blocks"));
    await expect(root(page)).toHaveAttribute("data-distill-ready", "true", { timeout: 8_000 });
    await expect(block(page, "shown")).toContainText("最初の候補");
    await expect(block(page, "hidden-never")).toHaveCount(0);
    await expect(page.getByTestId("never-settles-hidden-never")).toHaveCount(0);
    const p = await probe(page);
    expect(p.errors).toBe(0);
    expect(codes(p)).not.toContain("ready_timeout");
  });
});

/** The first-column text of every body row, in display order. */
const firstColumn = (page: Page, id: string): Promise<string[]> =>
  block(page, id).locator("tbody tr td:first-child").allTextContents();
const setParentState = (page: Page, state: unknown): Promise<void> =>
  page.evaluate(
    (s) =>
      (
        window as unknown as { __distillParent: { setState(x: unknown): void } }
      ).__distillParent.setState(s),
    state,
  );

test.describe("controlled state (the parent owns `state`)", () => {
  test("the parent can drive the switch and the sort, and the UI reports every change through onStateChange", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("controlled"));
    await settle(page);
    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
    await expect(block(page, "first")).toBeVisible();
    expect(await firstColumn(page, "people-table")).toEqual(["Charlie", "Alice", "Bob"]);

    // parent -> UI
    await setParentState(page, {
      switch: { pick: "second" },
      sort: { "people-table": [{ field: "age", dir: "asc" }] },
    });
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "false");
    await expect(block(page, "second")).toBeVisible();
    await expect(block(page, "first")).toHaveCount(0);
    await expect(block(page, "people-table").locator("th[aria-sort]").nth(1)).toHaveAttribute(
      "aria-sort",
      "ascending",
    );
    expect(await firstColumn(page, "people-table")).toEqual(["Bob", "Charlie", "Alice"]);

    // UI -> parent
    const seen = (await probe(page)).stateChanges.length;
    await tabs.nth(0).click();
    await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
    await block(page, "people-table").locator("th[aria-sort] button").first().click();
    await expect(block(page, "people-table").locator("th[aria-sort]").nth(0)).not.toHaveAttribute(
      "aria-sort",
      "none",
    );
    const changes = (await probe(page)).stateChanges.slice(seen);
    expect(changes.length).toBeGreaterThanOrEqual(2);
    expect(changes.some((c) => c.switch.pick === "first")).toBe(true);
    expect(changes.at(-1)?.sort["people-table"]?.[0]?.field).toBe("name");
    expect(await firstColumn(page, "people-table")).toEqual(["Alice", "Bob", "Charlie"]);
    // the parent's state is the one the UI shows
    await expect(page.getByTestId("parent-state")).toContainText("first");
  });

  test("a parent that ignores onStateChange keeps the UI where it is (the props win)", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("controlled", { lock: "1" }));
    await settle(page);
    const tabs = page.getByRole("tab");
    await tabs.nth(1).click();
    await expect
      .poll(async () => (await probe(page)).stateChanges.length)
      .toBeGreaterThanOrEqual(1);
    await frames(page);
    await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "false");
    await expect(block(page, "first")).toBeVisible();
    await block(page, "people-table").locator("th[aria-sort] button").first().click();
    await expect
      .poll(async () => (await probe(page)).stateChanges.length)
      .toBeGreaterThanOrEqual(2);
    await frames(page);
    await expect(block(page, "people-table").locator("th[aria-sort]").nth(0)).toHaveAttribute(
      "aria-sort",
      "none",
    );
    expect(await firstColumn(page, "people-table")).toEqual(["Charlie", "Alice", "Bob"]);
    expect((await probe(page)).errors).toBe(0);
  });
});

// Date-only values are calendar days (no zone may shift them); datetimes are shown in meta.timezone (Asia/Tokyo).
// So the table reads the same in any browser zone. Pinned literals, shared by both describes below.
const EXPECTED_TIMEZONE_TABLE = {
  day: ["2026/03/08", "2026/03/09", "2026/01/01", "2026/12/31"],
  at: ["2026/03/08 0:30", "2026/03/08 23:30", "2026/01/01 9:00", "2027/01/01 16:59"], // 2026-12-31T23:59-08:00 is already 2027-01-01 in Tokyo
};
async function timezoneColumns(page: Page): Promise<{ day: string[]; at: string[] }> {
  await page.goto(scenarioUrl("timezone"));
  await settle(page);
  await expect(block(page, "events-table").locator("tbody tr")).toHaveCount(4);
  return {
    day: await block(page, "events-table").locator("tbody tr td:nth-child(2)").allTextContents(),
    at: await block(page, "events-table").locator("tbody tr td:nth-child(3)").allTextContents(),
  };
}

test.describe("time zone: Asia/Tokyo browser", () => {
  test.use({ timezoneId: "Asia/Tokyo", locale: "ja-JP" });
  test("date-only and offset datetime values render on their own calendar day", async ({
    page,
  }) => {
    expect(await timezoneColumns(page)).toEqual(EXPECTED_TIMEZONE_TABLE);
  });
});

test.describe("time zone: America/Los_Angeles browser (the same document, 17 hours behind)", () => {
  test.use({ timezoneId: "America/Los_Angeles", locale: "ja-JP" });
  test("the same calendar days as in Asia/Tokyo", async ({ page }) => {
    await page.goto(scenarioUrl("timezone"));
    expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe(
      "America/Los_Angeles",
    );
    expect(await timezoneColumns(page)).toEqual(EXPECTED_TIMEZONE_TABLE);
  });
});
