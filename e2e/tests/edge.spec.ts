// T2.5 edge cases on the bare e2e page (/e2e.html?scenario=...; documents in apps/playground/src/e2e/docs.ts).
// No fixed sleeps: waits are conditions (readiness attribute, polls). Label text of controls that
// w-polish-fixes is changing is never asserted; blocks are found by data-distill-block / role / aria.
import { expect, test, type Page } from "@playwright/test";

type Probe = {
  ready: boolean;
  errors: number;
  events: { kind: string; diagnostics?: { code: string }[]; blockId?: string; sourceKey?: string }[];
  resolverCalls: { sourceKey: string; page: number; aborted: boolean }[];
  readyLog: string[];
  readyAt: number | null;
  readyCount: number;
  stateChanges: { switch: Record<string, string>; sort: Record<string, { field: string; dir: string }[]> }[];
};

/** URL of a scenario on the bare page; extra parameters are plain strings. */
export const scenarioUrl = (scenario: string, extra: Record<string, string> = {}): string => `/e2e.html?${new URLSearchParams({ scenario, ...extra })}`;

const probe = (page: Page): Promise<Probe> => page.evaluate(() => JSON.parse(JSON.stringify((window as unknown as { __distill: unknown }).__distill)) as never);
const root = (page: Page) => page.locator("[data-distill-root]");
const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);
const frames = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
/** Ready, then two frames: a wrongly repeated call or a late flip would already show. */
async function settle(page: Page): Promise<void> {
  await expect(root(page)).toHaveAttribute("data-distill-ready", "true");
  await frames(page);
}
const codes = (p: Probe): string[] => p.events.flatMap((e) => (e.kind === "diagnostics" ? (e.diagnostics ?? []).map((d) => d.code) : []));

test.describe("page harness: resolvers keyed by sourceKey", () => {
  test("(a) two ref datasets sharing one sourceKey both get their own columns", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(scenarioUrl("shared-source"));
    await settle(page);
    // Mock cells read `<label> <n>`: a table whose columns the resolver did not know would show "—".
    await expect(block(page, "table-a").locator("tbody td", { hasText: /^alphaId 1$/ })).toHaveCount(1);
    await expect(block(page, "table-b").locator("tbody td", { hasText: /^betaId 1$/ })).toHaveCount(1);
    const p = await probe(page);
    expect(p.errors).toBe(0);
    expect(errors).toEqual([]);
    // one wrapper per sourceKey: every call is recorded under it, page 0 each, none aborted
    expect(p.resolverCalls.length).toBeGreaterThanOrEqual(1);
    expect(p.resolverCalls.every((c) => c.sourceKey === "shared" && c.page === 0 && !c.aborted)).toBe(true);
  });

  for (const key of ["__proto__", "constructor", "toString"]) {
    test(`(b) a sourceKey named ${key} is an ordinary key`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(scenarioUrl("proto-key", { key }));
      await settle(page);
      await expect(block(page, "table-p").locator("tbody td", { hasText: /^pId 1$/ })).toHaveCount(1);
      const p = await probe(page);
      expect(p.resolverCalls).toEqual([{ sourceKey: key, page: 0, aborted: false }]);
      expect(p.errors).toBe(0);
      expect(errors).toEqual([]);
    });
  }
});
