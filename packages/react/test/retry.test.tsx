// M3 D1 (m3.md 3.19): the retry of a ref table. The whole-table failure and the failure of one page both
// show a button that calls `RefDatasetState.retry()`, which asks the resolver again with a NEW
// AbortSignal. There is no automatic retry and no limit. After a press the focus stays in the table
// (the pressed button is gone once the rows load again) and a polite live region says what is going on.
// No DOM here: the focus and the announcement are run by e2e/tests/retry.spec.ts; this file checks the
// store half and the markup the e2e relies on.
import { describe, expect, test } from "bun:test";
import { messages as allMessages } from "../src/i18n/index.ts";
import type { RefDatasetState, RowState } from "../src/types.ts";
import { harness, request, tick, type Harness } from "./data-helpers.ts";
import { render } from "./table-harness.tsx";

const messages = allMessages.en;

function mount(h: Harness) {
  const consumer = h.store.createConsumer(request());
  const off = consumer.subscribe(() => {});
  return { off, state: () => consumer.read() as RefDatasetState };
}

describe("store: retry asks again with a new AbortSignal", () => {
  test("a failed first page: retry() calls the resolver again, the new signal is a different, live one", async () => {
    const h = harness();
    const m = mount(h);
    const first = h.fake.calls[0];
    first?.reject(new Error("down"));
    await tick();
    expect(m.state().status).toBe("error");
    m.state().retry();
    expect(h.fake.calls.length).toBe(2);
    const second = h.fake.calls[1];
    expect(second?.query.signal).not.toBe(first?.query.signal);
    expect(second?.aborted).toBe(false);
    expect(second?.query.page).toBe(0);
  });

  test("there is no automatic retry and no cap: only a press calls the resolver again, however often it failed", async () => {
    const h = harness();
    const m = mount(h);
    for (let attempt = 1; attempt <= 6; attempt++) {
      h.fake.calls.at(-1)?.reject(new Error(`down ${attempt}`));
      await tick();
      h.scheduler.flush();
      await tick();
      expect(m.state().status).toBe("error");
      expect(h.fake.calls.length).toBe(attempt);
      m.state().retry();
    }
    expect(h.fake.calls.length).toBe(7);
  });

  test("a failed later page: retry() fetches that page again and the row comes back", async () => {
    const h = harness({ total: 1000 });
    const m = mount(h);
    h.fake.calls[0]?.resolve();
    await tick();
    m.state().ensureRange(100, 140);
    h.fake.calls.at(-1)?.reject(new Error("page 1"));
    await tick();
    expect(m.state().getRow(120)).toMatchObject({ state: "failed" });
    const before = h.fake.calls.length;
    m.state().retry();
    expect(h.fake.calls.length).toBe(before + 1);
    expect(h.fake.calls.at(-1)?.query.page).toBe(1);
    h.fake.calls.at(-1)?.resolve();
    await tick();
    expect(m.state().getRow(120)).toMatchObject({ state: "loaded" });
  });
});

describe("markup: what the focus and the announcement hang on", () => {
  const ref = (over: Partial<RefDatasetState> = {}): RefDatasetState => ({
    kind: "ref",
    status: "ready",
    columns: [{ key: "id", label: "ID", type: "string" }],
    total: 100,
    sort: [],
    setSort() {},
    getRow: (i): RowState => ({ state: "loaded", row: { id: `r${i}` } }),
    ensureRange() {},
    retry() {},
    ...over,
  });
  const retryButtons = (html: string) =>
    [...html.matchAll(/<button[^>]*data-distill-retry[^>]*>/g)].length;

  test("whole-table failure: one retry button, and a polite live region that is always mounted", () => {
    const html = render(ref({ status: "error", total: undefined }), undefined, {
      datasetType: "ref",
    });
    expect(retryButtons(html)).toBe(1);
    expect(html).toContain('aria-live="polite"');
    // Not focusable by itself: a click on a cell would move the focus to the root (and hide it). The press of
    // a retry button makes the root focusable for the moment it keeps the focus (e2e/tests/retry.spec.ts).
    expect(html).not.toContain('tabindex="-1"');
  });

  test("a failed page: the failed row has its own retry button", () => {
    const html = render(
      ref({
        getRow: (i): RowState =>
          i === 1
            ? { state: "failed", error: new Error("x") }
            : { state: "loaded", row: { id: `r${i}` } },
        total: 3,
      }),
      undefined,
      { datasetType: "ref" },
    );
    expect(retryButtons(html)).toBe(1);
    expect(html).toContain(`>${messages.retry}</button>`);
    expect(html).toContain('aria-live="polite"');
  });

  test("cards: the failed card has a retry button too", () => {
    const html = render(
      ref({
        getRow: (): RowState => ({ state: "failed", error: new Error("x") }),
        total: 2,
      }),
      { mobile: "cards" },
      { datasetType: "ref", tier: "narrow" },
    );
    expect(retryButtons(html)).toBeGreaterThanOrEqual(1);
  });

  test("a table that cannot fail (inline data) mounts no live region", () => {
    const html = render(
      {
        kind: "inline",
        status: "ready",
        columns: [{ key: "id", label: "ID", type: "string" }],
        rows: [{ id: "a" }],
        total: 1,
        sort: [],
        setSort() {},
      },
      undefined,
      { datasetType: "inline" },
    );
    expect(html).not.toContain('aria-live="polite"');
    expect(html).not.toContain("data-distill-retry");
  });
});
