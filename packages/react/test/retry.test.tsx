// M3 D1 (m3.md 3.19): the retry of a ref table. The whole-table failure and the failure of one page both
// show a button that calls `RefDatasetState.retry()`, which asks the resolver again with a NEW
// AbortSignal. There is no automatic retry and no limit. After a press the focus stays in the table
// (the pressed button is gone once the rows load again) and a polite live region says what is going on.
// No DOM here: the focus and the announcement are run by e2e/tests/retry.spec.ts; this file checks the
// store half and the markup the e2e relies on.
import { describe, expect, test } from "bun:test";
import { retryOutcomeOf } from "../src/data/columns.ts";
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

describe("store: what the retry restarted, judged from the pages and not from the DOM", () => {
  async function failedSecondPage() {
    const h = harness({ total: 1000 });
    const m = mount(h);
    h.fake.calls[0]?.resolve();
    await tick();
    m.state().ensureRange(100, 140);
    h.fake.calls.at(-1)?.reject(new Error("page 1"));
    await tick();
    return { h, m };
  }

  test("no retry yet: nothing is waited for", async () => {
    const { m } = await failedSecondPage();
    expect(retryOutcomeOf(m.state())).toBe("done");
  });

  test("the page the retry restarted is waited for, also when its rows are no longer rendered", async () => {
    const { h, m } = await failedSecondPage();
    m.state().retry();
    m.state().ensureRange(250, 290); // scrolled on: page 1 is out of view but still inside the kept margin
    expect(retryOutcomeOf(m.state())).toBe("waiting");
    h.fake.calls.find((c) => c.query.page === 1 && !c.aborted && c !== h.fake.calls[1])?.resolve();
    await tick();
    expect(retryOutcomeOf(m.state())).toBe("done");
  });

  test("a restarted page that fails again is reported as failed", async () => {
    const { h, m } = await failedSecondPage();
    m.state().retry();
    h.fake.calls.at(-1)?.reject(new Error("again"));
    await tick();
    expect(retryOutcomeOf(m.state())).toBe("failed");
  });

  test("a restarted page nobody keeps any more (aborted) is not waited for", async () => {
    const { m } = await failedSecondPage();
    m.state().retry();
    m.state().ensureRange(900, 940); // far away: the restarted request is aborted
    expect(retryOutcomeOf(m.state())).toBe("done");
  });

  test("a state with no retry behind it (inline) has no outcome", () => {
    expect(retryOutcomeOf(undefined)).toBeUndefined();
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

  test("the root can hold the focus after a press, so it shows a keyboard focus ring (no outline-none)", () => {
    const html = render(ref({ status: "error", total: undefined }), undefined, {
      datasetType: "ref",
    });
    const root =
      /<div[^>]*class="([^"]*)"[^>]*>(?=[\s\S]*aria-live="polite")/.exec(html)?.[1] ?? "";
    expect(html).not.toContain("ds:outline-none");
    expect(root).toContain("ds:focus-visible:outline-2");
    expect(root).toContain("--ds-ring");
  });

  // `ds:sr-only` is `position: absolute`. With no positioned ancestor it sits at its static position, outside the
  // preview pane's own scroll box, and stretches the DOCUMENT (the playground's two-pane layout scrolled the page).
  // So whatever holds a table's sr-only text is the positioned parent of it.
  test("the sr-only live note sits in a positioned root, so it cannot stretch the page", () => {
    const html = render(ref({ status: "error", total: undefined }), undefined, {
      datasetType: "ref",
    });
    const parent =
      /<div[^>]*class="([^"]*)"[^>]*>(?:(?!<\/div>)[\s\S])*<span[^>]*aria-live="polite"/.exec(html);
    expect(parent?.[1] ?? "").toContain("ds:relative");
  });

  test("the loading skeleton's sr-only text sits in a positioned wrapper", () => {
    const html = render(ref({ status: "loading", total: undefined }), undefined, {
      datasetType: "ref",
    });
    const wrapper = /<div[^>]*role="status"[^>]*>/.exec(html)?.[0] ?? "";
    expect(wrapper).toContain("ds:relative");
    expect(html).toContain("ds:sr-only");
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
