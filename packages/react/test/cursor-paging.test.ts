// M3 D1 (m3.md 3.19): cursor paging in the data layer. A `paging: "cursor"` ref dataset is read with
// `cursorResolvers[sourceKey]`, one page after the other, each asked with the `nextCursor` of the one
// before. The store's pager keeps the cursor that fetched every response, so an evicted page can be
// asked again; the sizes of the responses are in cursor-chunking.test.ts.
// No DOM: the table on top of this is checked by e2e/tests/cursor-paging.spec.ts.
import { describe, expect, test } from "bun:test";
import type { DatasetEntry } from "@8sk-tty/distill-schema";
import { omittedUnknownOf } from "../src/data/columns.ts";
import { consumerKey } from "../src/data/keys.ts";
import { createDataStore } from "../src/data/store.ts";
import type { DataStoreOptions } from "../src/internal/contracts.ts";
import { detectMissingResolver } from "../src/renderer/request.ts";
import type {
  CursorResolver,
  CursorResolverQuery,
  CursorResolverResult,
  PrintDatasetState,
  RefDatasetState,
  RendererDiagnostic,
} from "../src/types.ts";
import {
  fakeResolver,
  makeRows,
  manualScheduler,
  ok,
  ORDER_COLUMNS,
  refEntry,
  request,
  tick,
} from "./data-helpers.ts";

const cursorEntry = (sourceKey = "audit"): DatasetEntry =>
  ok({ type: "ref", sourceKey, columns: ORDER_COLUMNS, paging: "cursor" });

interface CursorCall {
  query: CursorResolverQuery;
  readonly aborted: boolean;
  /** Resolve with `rows` rows (default: a full page) and the given cursor (default: the next page's). */
  resolve(result?: Partial<CursorResolverResult> & { count?: number }): void;
  resolveRaw(result: unknown): void;
  reject(error?: unknown): void;
}

/** Cursor "c<n>" asks for page n; a page is `pageSize` rows unless `count` says otherwise. */
function setup(init: { cursorResolvers?: Record<string, CursorResolver> | null } = {}) {
  const calls: CursorCall[] = [];
  const resolver: CursorResolver = (query) =>
    new Promise<CursorResolverResult>((resolve, reject) => {
      const page = query.cursor === undefined ? 0 : Number(query.cursor.slice(1));
      const call: CursorCall = {
        query,
        get aborted() {
          return query.signal.aborted;
        },
        resolve(result = {}) {
          const count = result.count ?? query.pageSize;
          resolve({
            rows: result.rows ?? makeRows(page * query.pageSize, page * query.pageSize + count),
            nextCursor:
              "nextCursor" in result ? (result.nextCursor as string | null) : `c${page + 1}`,
            ...(result.total !== undefined ? { total: result.total } : {}),
          });
        },
        resolveRaw: (result) => resolve(result as CursorResolverResult),
        reject: (error = new Error("boom")) => reject(error),
      };
      calls.push(call);
      query.signal.addEventListener("abort", () =>
        reject(new DOMException("aborted", "AbortError")),
      );
    });
  const scheduler = manualScheduler();
  const reports: RendererDiagnostic[] = [];
  const errors: unknown[] = [];
  const options: DataStoreOptions = {
    datasets: { audit: cursorEntry(), orders: refEntry("audit") },
    resolvers: {},
    ...(init.cursorResolvers === null
      ? {}
      : { cursorResolvers: init.cursorResolvers ?? { audit: resolver } }),
    onResolverError: (_b, _s, error) => void errors.push(error),
    report: (d) => void reports.push(d),
  };
  const store = createDataStore(options, { scheduler });
  const mount = (extra: Parameters<typeof request>[0] = {}) => {
    const consumer = store.createConsumer(request({ datasetKey: "audit", cursor: true, ...extra }));
    const off = consumer.subscribe(() => {});
    return {
      consumer,
      off,
      state: () => consumer.read() as RefDatasetState,
      print: (maxRows = 500) => consumer.read("print", maxRows) as PrintDatasetState,
      snapshot: (maxRows = 500) => consumer.read("snapshot", maxRows) as PrintDatasetState,
    };
  };
  return { store, calls, reports, errors, options, scheduler, mount };
}

describe("screen: reads from the start, the next page when the last loaded row is asked for", () => {
  test("the first call has no cursor; it carries pageSize, sort, filters and purpose screen", async () => {
    const s = setup();
    const m = s.mount({
      sort: [{ field: "n", dir: "desc" }],
      filters: [
        { id: "f", type: "select", conditions: [{ field: "id", op: "eq", value: "x" }] },
      ] as never,
    });
    expect(s.calls.length).toBe(1);
    const q = s.calls[0]?.query;
    expect(q?.cursor).toBeUndefined();
    expect("cursor" in (q ?? {})).toBe(false);
    expect(q?.pageSize).toBe(100);
    expect(q?.purpose).toBe("screen");
    expect(q?.sourceKey).toBe("audit");
    expect(q?.sort).toEqual([{ field: "n", dir: "desc" }]);
    expect(q?.filters?.length).toBe(1);
    expect(m.state().status).toBe("loading");
    expect(m.state().total).toBeUndefined();
  });

  test("without a total: rows read + one loading row, and only ONE next page is asked for, only when needed", async () => {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolve();
    await tick();
    expect(m.state().status).toBe("ready");
    expect(m.state().total).toBe(101); // 100 read + 1 loading row
    expect(m.state().getRow(99)).toMatchObject({ state: "loaded" });
    expect(m.state().getRow(100)).toEqual({ state: "pending" });
    expect(s.calls.length).toBe(1); // the last row is not asked for yet
    m.state().ensureRange(90, 101); // the last loaded row and the loading row are visible
    expect(s.calls.length).toBe(2);
    expect(s.calls[1]?.query.cursor).toBe("c1");
    s.calls[1]?.resolve();
    await tick();
    expect(m.state().total).toBe(201);
    expect(m.state().getRow(150)).toMatchObject({ state: "loaded" });
    expect(s.calls.length).toBe(2); // the window is on page 1 now, the end of what is read is page 2
  });

  test("the loading is sequential: a jump far down gets one page at a time, as the virtual total grows", async () => {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolve();
    await tick();
    // The window is clamped to the virtual total (101 rows: page 1), so the table asks again after
    // every page, as its scroll position now sits beyond the end.
    for (let i = 1; i <= 10; i++) {
      m.state().ensureRange(1000, 1010);
      expect(s.calls.length).toBe(i + 1);
      expect(s.calls.filter((c) => !c.aborted).length).toBe(i + 1);
      expect(s.calls.at(-1)?.query.cursor).toBe(`c${i}`);
      s.calls.at(-1)?.resolve();
      await tick();
    }
    expect(m.state().total).toBe(1101);
    expect(s.calls.length).toBe(11);
  });

  test("a result total sets the row count", async () => {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolve({ total: 1234 });
    await tick();
    expect(m.state().total).toBe(1234);
    expect(m.state().status).toBe("ready");
  });

  test("nextCursor null ends the data: the total is exactly what was read", async () => {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolve({ total: 9999 });
    await tick();
    m.state().ensureRange(100, 110);
    s.calls[1]?.resolve({ count: 30, nextCursor: null });
    await tick();
    expect(m.state().total).toBe(130); // the end overrules an announced total
    expect(m.state().getRow(129)).toMatchObject({ state: "loaded" });
    expect(m.state().getRow(130)).toEqual({ state: "pending" });
    m.state().ensureRange(120, 140);
    expect(s.calls.length).toBe(2); // nothing is asked for after the end
  });

  test("an empty dataset: the first page has no rows and no next cursor", async () => {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolve({ count: 0, nextCursor: null });
    await tick();
    expect(m.state().status).toBe("empty");
    expect(m.state().total).toBe(0);
  });

  test("a page that is evicted is asked again with the cursor that fetched it", async () => {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolve();
    await tick();
    for (let page = 1; page <= 5; page++) {
      m.state().ensureRange(page * 100, page * 100 + 5);
      s.calls.at(-1)?.resolve();
      await tick();
    }
    expect(s.calls.length).toBe(6);
    m.state().ensureRange(500, 505); // pages 0..2 leave the kept margin
    expect(m.state().getRow(150)).toEqual({ state: "pending" });
    m.state().ensureRange(100, 110);
    expect(s.calls.length).toBe(7);
    expect(s.calls[6]?.query.cursor).toBe("c1");
    s.calls[6]?.resolve();
    await tick();
    expect(m.state().getRow(150)).toMatchObject({ state: "loaded" });
    // page 0 has no cursor, whatever happened to the pages after it
    m.state().ensureRange(0, 5);
    expect(s.calls[7]?.query.cursor).toBeUndefined();
    expect(s.calls.length).toBe(8);
  });

  test("a sort or filter change starts over and aborts the previous request", async () => {
    const s = setup();
    const a = s.mount();
    s.calls[0]?.resolve();
    await tick();
    a.state().ensureRange(100, 110);
    const inFlight = s.calls[1];
    expect(inFlight?.aborted).toBe(false);
    a.off(); // the block re-renders with the new sort: the old consumer goes ...
    const b = s.mount({ sort: [{ field: "n", dir: "asc" }] }); // ... and a new one comes
    s.scheduler.flush();
    expect(inFlight?.aborted).toBe(true);
    expect(s.calls.at(-1)?.query.cursor).toBeUndefined();
    expect(s.calls.at(-1)?.query.sort).toEqual([{ field: "n", dir: "asc" }]);
    expect(b.state().status).toBe("loading");
  });

  test("a late page of the old sort never reaches the new one", async () => {
    const s = setup();
    const a = s.mount();
    s.calls[0]?.resolve();
    await tick();
    a.state().ensureRange(100, 110);
    const late = s.calls[1];
    a.off();
    const b = s.mount({ sort: [{ field: "n", dir: "asc" }] });
    s.scheduler.flush();
    late?.resolve();
    await tick();
    s.calls.at(-1)?.resolve();
    await tick();
    expect(b.state().total).toBe(101);
    expect(b.state().getRow(0)).toMatchObject({ state: "loaded" });
  });
});

describe("cursor_invalid and cursor_repeated stop the reading and offer a retry", () => {
  async function atSecondPage() {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolve();
    await tick();
    m.state().ensureRange(100, 110);
    return { s, m };
  }
  const codes = (s: ReturnType<typeof setup>) => s.reports.map((d) => d.code);

  test("a nextCursor that is a number", async () => {
    const { s, m } = await atSecondPage();
    s.calls[1]?.resolve({ nextCursor: 5 as never });
    await tick();
    expect(codes(s)).toEqual(["cursor_invalid"]);
    expect(m.state().getRow(100)).toMatchObject({ state: "failed" });
    expect(s.errors.length).toBe(0); // reported once, as the diagnostic
    // nothing more is asked for
    m.state().ensureRange(150, 200);
    expect(s.calls.length).toBe(2);
  });

  test("a missing nextCursor is not a string either", async () => {
    const { s, m } = await atSecondPage();
    s.calls[1]?.resolveRaw({ rows: makeRows(100, 200) });
    await tick();
    expect(codes(s)).toEqual(["cursor_invalid"]);
    expect(m.state().getRow(100)).toMatchObject({ state: "failed" });
  });

  test("a nextCursor of 4096 characters is fine, 4097 is not", async () => {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolve({ nextCursor: "c1".padEnd(4096, "x") });
    await tick();
    expect(codes(s)).toEqual([]);
    m.state().ensureRange(100, 110);
    s.calls[1]?.resolve({ nextCursor: "y".repeat(4097) });
    await tick();
    expect(codes(s)).toEqual(["cursor_invalid"]);
  });

  test("retry asks the SAME page again (same cursor, new signal); a good answer continues", async () => {
    const { s, m } = await atSecondPage();
    s.calls[1]?.resolve({ nextCursor: 7 as never });
    await tick();
    const failed = s.calls[1];
    m.state().retry();
    expect(s.calls.length).toBe(3);
    expect(s.calls[2]?.query.cursor).toBe("c1");
    expect(s.calls[2]?.query.signal).not.toBe(failed?.query.signal);
    s.calls[2]?.resolve();
    await tick();
    expect(m.state().getRow(150)).toMatchObject({ state: "loaded" });
    expect(m.state().total).toBe(201);
  });

  test("the same cursor again is cursor_repeated", async () => {
    const { s, m } = await atSecondPage();
    s.calls[1]?.resolve({ nextCursor: "c1" }); // page 1 was asked with c1 and answers c1
    await tick();
    expect(codes(s)).toEqual(["cursor_repeated"]);
    expect(m.state().getRow(100)).toMatchObject({ state: "failed" });
  });

  test("a loop through the whole chain (A, B, A) is cursor_repeated", async () => {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolve({ nextCursor: "A" });
    await tick();
    m.state().ensureRange(100, 110);
    s.calls[1]?.resolve({ nextCursor: "B" });
    await tick();
    m.state().ensureRange(200, 210);
    expect(s.calls[2]?.query.cursor).toBe("B");
    s.calls[2]?.resolve({ nextCursor: "A" });
    await tick();
    expect(codes(s)).toEqual(["cursor_repeated"]);
    m.state().ensureRange(300, 310);
    expect(s.calls.length).toBe(3);
  });

  test("a refetch of an evicted page is not a repeat of its own cursor", async () => {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolve();
    await tick();
    for (let page = 1; page <= 5; page++) {
      m.state().ensureRange(page * 100, page * 100 + 5);
      s.calls.at(-1)?.resolve();
      await tick();
    }
    m.state().ensureRange(500, 505);
    m.state().ensureRange(100, 110);
    s.calls.at(-1)?.resolve(); // answers c2 again, as it did the first time
    await tick();
    expect(codes(s)).toEqual([]);
    expect(m.state().getRow(150)).toMatchObject({ state: "loaded" });
  });

  test("a response that does not fill the page is followed by the next one, not an error", async () => {
    const { s, m } = await atSecondPage();
    s.calls[1]?.resolve({ count: 40 });
    await tick();
    expect(codes(s)).toEqual([]);
    expect(s.errors.length).toBe(0);
    expect(m.state().getRow(100)).toEqual({ state: "pending" });
    expect(s.calls.length).toBe(3);
    expect(s.calls[2]?.query.cursor).toBe("c2");
    s.calls[2]?.resolve({ count: 60 });
    await tick();
    expect(m.state().getRow(199)).toMatchObject({ state: "loaded" });
  });

  test("a rejected page is a failed page that retry() asks for again", async () => {
    const { s, m } = await atSecondPage();
    s.calls[1]?.reject(new Error("down"));
    await tick();
    expect(s.errors.length).toBe(1);
    expect(m.state().getRow(100)).toMatchObject({ state: "failed" });
    m.state().retry();
    expect(s.calls[2]?.query.cursor).toBe("c1");
  });

  test("a result that is not an object or has no rows fails the page", async () => {
    const { s, m } = await atSecondPage();
    s.calls[1]?.resolveRaw(null);
    await tick();
    expect(m.state().getRow(100)).toMatchObject({ state: "failed" });
    expect(s.errors.length).toBe(1);
  });

  test("a total that is not a number is ignored, not an error", async () => {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolveRaw({ rows: makeRows(0, 100), nextCursor: "c1", total: "many" });
    await tick();
    expect(m.state().total).toBe(101);
    expect(s.errors.length).toBe(0);
  });
});

describe("print: reads until nextCursor is null or maxRows", () => {
  test("up to maxRows: pages one at a time with purpose print; the rest is omitted without a count", async () => {
    const s = setup();
    const m = s.mount({ purpose: "print", maxRows: 250 });
    expect(m.print(250).status).toBe("loading");
    for (let i = 0; i < 3; i++) {
      expect(s.calls.length).toBe(i + 1); // one request at a time: each needs the cursor of the one before
      expect(s.calls[i]?.query.purpose).toBe("print");
      expect(s.calls[i]?.query.cursor).toBe(i === 0 ? undefined : `c${i}`);
      s.calls[i]?.resolve();
      await tick();
    }
    const state = m.print(250);
    expect(state.status).toBe("ready");
    expect(state.rows.length).toBe(250);
    expect(state.omitted).toBeGreaterThan(0);
    expect(omittedUnknownOf(state)).toBe(true);
    expect(s.calls.length).toBe(3);
  });

  test("a total makes the omitted count exact", async () => {
    const s = setup();
    const m = s.mount({ purpose: "print", maxRows: 150 });
    s.calls[0]?.resolve({ total: 1000 });
    await tick();
    s.calls[1]?.resolve({ total: 1000 });
    await tick();
    const state = m.print(150);
    expect(state.rows.length).toBe(150);
    expect(state.total).toBe(1000);
    expect(state.omitted).toBe(850);
    expect(omittedUnknownOf(state)).toBe(false);
  });

  test("the data ends before maxRows: everything, nothing omitted", async () => {
    const s = setup();
    const m = s.mount({ purpose: "print", maxRows: 500 });
    s.calls[0]?.resolve();
    await tick();
    s.calls[1]?.resolve({ count: 20, nextCursor: null });
    await tick();
    const state = m.print(500);
    expect(state.status).toBe("ready");
    expect(state.rows.length).toBe(120);
    expect(state.total).toBe(120);
    expect(state.omitted).toBe(0);
    expect(omittedUnknownOf(state)).toBe(false);
    expect(state.complete).toBe(true);
  });

  test("maxRows 0 reads the first page only", async () => {
    const s = setup();
    const m = s.mount({ purpose: "print", maxRows: 0 });
    s.calls[0]?.resolve({ total: 700 });
    await tick();
    const state = m.print(0);
    expect(s.calls.length).toBe(1);
    expect(state.rows.length).toBe(0);
    expect(state.omitted).toBe(700);
  });

  test("a bad cursor, or a failing page, makes the print tree an error (no retry in print)", async () => {
    const s = setup();
    const m = s.mount({ purpose: "print", maxRows: 500 });
    s.calls[0]?.resolve({ nextCursor: "c1" });
    await tick();
    s.calls[1]?.resolve({ nextCursor: "c1" }); // repeated
    await tick();
    expect(s.reports.map((d) => d.code)).toEqual(["cursor_repeated"]);
    expect(m.print(500).status).toBe("error");
    s.scheduler.flush();
    expect(s.calls.length).toBe(2);
  });

  test("Ctrl+P (snapshot) shows the rows that are already loaded and asks for nothing", async () => {
    const s = setup();
    const screen = s.mount();
    s.calls[0]?.resolve();
    await tick();
    screen.state().ensureRange(100, 110);
    s.calls[1]?.resolve();
    await tick();
    const calls = s.calls.length;
    const snap = screen.snapshot(500);
    expect(snap.rows.length).toBe(200);
    expect(snap.complete).toBe(false);
    expect(snap.omitted).toBeGreaterThan(0);
    expect(omittedUnknownOf(snap)).toBe(true);
    expect(s.calls.length).toBe(calls);
  });
});

describe("CSV export: purpose export, to the end", () => {
  const collect = (s: ReturnType<typeof setup>, over: Record<string, unknown> = {}) =>
    s.store.collectRows("audit", { cap: 1000, ...over } as never);

  test("reads every page with purpose export and no total needed", async () => {
    const s = setup();
    const done = collect(s);
    for (let i = 0; i < 3; i++) {
      await tick();
      expect(s.calls[i]?.query.purpose).toBe("export");
      expect(s.calls[i]?.query.cursor).toBe(i === 0 ? undefined : `c${i}`);
      s.calls[i]?.resolve(i === 2 ? { count: 5, nextCursor: null } : {});
    }
    const result = await done;
    expect(result.rows.length).toBe(205);
    expect(result.total).toBe(205);
    expect(result.truncated).toBe(false);
  });

  test("the cap cuts the rows; a total that is not known counts the rows read and says truncated", async () => {
    const s = setup();
    const done = collect(s, { cap: 150 });
    await tick();
    s.calls[0]?.resolve();
    await tick();
    s.calls[1]?.resolve();
    const result = await done;
    expect(result.rows.length).toBe(150);
    expect(result.truncated).toBe(true);
    expect(s.calls.length).toBe(2);
  });

  test("a total makes truncated exact", async () => {
    const s = setup();
    const done = collect(s, { cap: 100 });
    await tick();
    s.calls[0]?.resolve({ total: 700 });
    const result = await done;
    expect(result.rows.length).toBe(100);
    expect(result.total).toBe(700);
    expect(result.truncated).toBe(true);
  });

  test("a repeated cursor stops the export with an error and reports cursor_repeated", async () => {
    const s = setup();
    const done = collect(s);
    await tick();
    s.calls[0]?.resolve({ nextCursor: "A" });
    await tick();
    s.calls[1]?.resolve({ nextCursor: "A" });
    await expect(done).rejects.toThrow();
    expect(s.reports.map((d) => d.code)).toEqual(["cursor_repeated"]);
  });

  test("an abort rejects at once, even if the resolver ignores its signal", async () => {
    const s = setup();
    const ac = new AbortController();
    const done = collect(s, { signal: ac.signal });
    await tick();
    ac.abort();
    await expect(done).rejects.toThrow();
  });

  test("the sort and the filters of the screen go to the export", async () => {
    const s = setup();
    const done = collect(s, {
      sort: [{ field: "n", dir: "desc" }],
      filters: [{ field: "id", op: "eq", value: "x" }],
    });
    await tick();
    expect(s.calls[0]?.query.sort).toEqual([{ field: "n", dir: "desc" }]);
    expect(s.calls[0]?.query.filters?.length).toBe(1);
    s.calls[0]?.resolve({ count: 1, nextCursor: null });
    await done;
  });

  test("an inline dataset exports every row (A-14: the transform is not applied)", async () => {
    const s = setup();
    const store = createDataStore(
      {
        ...s.options,
        datasets: { t: ok({ type: "inline", columns: ORDER_COLUMNS, rows: makeRows(0, 7) }) },
      },
      { scheduler: manualScheduler() },
    );
    const result = await store.collectRows("t", { cap: 1000 } as never);
    expect(result.rows.length).toBe(7);
  });
});

describe("resolvers: a cursor dataset uses cursorResolvers only", () => {
  test("no cursor resolver: resolver_missing, no call to a page resolver of the same sourceKey", async () => {
    const page = fakeResolver();
    const s = setup({ cursorResolvers: null });
    const reports: RendererDiagnostic[] = [];
    const store = createDataStore(
      { ...s.options, resolvers: { audit: page.resolver }, report: (d) => void reports.push(d) },
      { scheduler: manualScheduler() },
    );
    const c = store.createConsumer(request({ datasetKey: "audit", cursor: true }));
    c.subscribe(() => {});
    await tick();
    expect(page.calls.length).toBe(0);
    expect(reports.map((d) => d.code)).toEqual(["resolver_missing"]);
    expect((c.read() as RefDatasetState).status).toBe("error");
  });

  test("a cursor resolver that arrives later restarts the failed first page", async () => {
    const s = setup({ cursorResolvers: null });
    const m = s.mount();
    await tick();
    expect(m.state().status).toBe("error");
    const late = setup();
    s.store.setOptions({
      ...s.options,
      cursorResolvers: { audit: late.options.cursorResolvers?.audit as CursorResolver },
    });
    await tick();
    expect(late.calls.length).toBe(1);
    late.calls[0]?.resolve();
    await tick();
    expect(m.state().status).toBe("ready");
  });

  test("a page dataset and a cursor dataset of one sourceKey do not share pages", async () => {
    const page = fakeResolver();
    const s = setup();
    const store = createDataStore(
      { ...s.options, resolvers: { audit: page.resolver } },
      { scheduler: manualScheduler() },
    );
    const a = store.createConsumer(request({ datasetKey: "audit", cursor: true }));
    const b = store.createConsumer(request({ blockId: "b2", datasetKey: "orders" }));
    a.subscribe(() => {});
    b.subscribe(() => {});
    await tick();
    expect(s.calls.length).toBe(1);
    expect(page.calls.length).toBe(1);
  });

  test("detectMissingResolver: a cursor dataset is judged by the cursor keys", () => {
    const document = {
      datasets: { audit: cursorEntry(), orders: refEntry("orders") },
    } as never;
    const block = (dataset: string) => ({ id: "b", type: "table", dataset }) as never;
    const none = new Set<string>();
    const audit = new Set(["audit"]);
    const orders = new Set(["orders"]);
    expect(detectMissingResolver(document, block("audit"), audit, none, audit)).toBeDefined();
    expect(detectMissingResolver(document, block("audit"), none, audit, none)).toBeUndefined();
    expect(detectMissingResolver(document, block("orders"), none, orders, orders)).toBeDefined();
    expect(detectMissingResolver(document, block("orders"), orders, none, none)).toBeUndefined();
  });

  test("consumerKey tells a cursor request from a page one", () => {
    expect(consumerKey(request({ cursor: true }))).not.toBe(consumerKey(request()));
  });
});

// Review round: what the chain and the page-size rule must say when the resolver is wrong or short.
describe("an announced total that is not above what the chain already proves", () => {
  test("the tail page is still reachable: the total is rows read + 1, not the announced number", async () => {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolve({ total: 50 }); // announces fewer rows than page 0 holds, yet a cursor follows
    await tick();
    expect(m.state().total).toBe(101);
    m.state().ensureRange(90, 101);
    expect(s.calls.length).toBe(2);
    expect(s.calls[1]?.query.cursor).toBe("c1");
  });

  test("an announced total equal to what was read does not end the data either", async () => {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolve({ total: 100 });
    await tick();
    expect(m.state().total).toBe(101);
  });

  test("print: the total is not exact, so the table says rows are omitted without a count", async () => {
    const s = setup();
    const m = s.mount({ purpose: "print", maxRows: 100 });
    s.calls[0]?.resolve({ total: 50 });
    await tick();
    expect(m.print(100).status).toBe("loading"); // whether rows follow is not known yet
    s.calls[1]?.resolve();
    await tick();
    const state = m.print(100);
    expect(state.rows.length).toBe(100);
    expect(state.omitted).toBeGreaterThan(0);
    expect(omittedUnknownOf(state)).toBe(true);
  });

  test("an announced total above what was read is still a count", async () => {
    const s = setup();
    const m = s.mount({ purpose: "print", maxRows: 100 });
    s.calls[0]?.resolve({ total: 250 });
    await tick();
    const state = m.print(100);
    expect(state.total).toBe(250);
    expect(state.omitted).toBe(150);
    expect(omittedUnknownOf(state)).toBe(false);
  });
});

describe("the end of the data is not final: the tail page read again may hold a cursor", () => {
  /** Pages 0..5 loaded, page 5 the last one (30 rows, no cursor), then evicted by a window at the top. */
  async function endedThenEvicted() {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolve();
    await tick();
    for (let page = 1; page <= 5; page++) {
      m.state().ensureRange(page * 100, page * 100 + 5);
      s.calls.at(-1)?.resolve(page === 5 ? { count: 30, nextCursor: null } : {});
      await tick();
    }
    expect(m.state().total).toBe(530);
    m.state().ensureRange(0, 5); // pages 3..5 leave the kept margin
    s.calls.at(-1)?.resolve(); // page 0 again: one call at a time, so it must not stay open
    await tick();
    return { s, m };
  }

  test("a re-read of the last page that returns a cursor: the total grows and the new tail is reachable", async () => {
    const { s, m } = await endedThenEvicted();
    const before = s.calls.length;
    m.state().ensureRange(500, 505);
    expect(s.calls.length).toBe(before + 1);
    expect(s.calls.at(-1)?.query.cursor).toBe("c5");
    s.calls.at(-1)?.resolve({ nextCursor: "c6" }); // the data grew: page 5 is full now
    await tick();
    expect(m.state().total).toBe(601); // 6 full pages + the loading row
    m.state().ensureRange(595, 601);
    expect(s.calls.at(-1)?.query.cursor).toBe("c6");
    s.calls.at(-1)?.resolve({ count: 10, nextCursor: null });
    await tick();
    expect(m.state().total).toBe(610);
  });

  test("a re-read that is still the end keeps the end (and a new row count)", async () => {
    const { s, m } = await endedThenEvicted();
    m.state().ensureRange(500, 505);
    s.calls.at(-1)?.resolve({ count: 20, nextCursor: null });
    await tick();
    expect(m.state().total).toBe(520);
  });
});

// One rule for screen, print and CSV: a response of any size is cut into pages of pageSize rows
// (test/cursor-chunking.test.ts has the sizes).
describe("a response of any size is read the same on screen, in print and in the CSV export", () => {
  const collect = (s: ReturnType<typeof setup>, over: Record<string, unknown> = {}) =>
    s.store.collectRows("audit", { cap: 100000, ...over } as never);

  test("export: empty responses with fresh cursors do not loop; the 100th in a row fails it", async () => {
    const s = setup();
    const done = collect(s);
    const failed = done.then(
      () => "resolved",
      (e: unknown) => e,
    );
    await tick();
    for (let i = 0; i < 100; i++) {
      s.calls[i]?.resolve({ count: 0, nextCursor: `x${i}` });
      await tick();
    }
    expect(await failed).toBeInstanceOf(Error);
    expect(s.calls.length).toBe(100); // no further call
    expect(s.errors.length).toBe(1); // the developer gets the cause, as for a page on screen
  });

  test("export: a short response in the middle is read on", async () => {
    const s = setup();
    const done = collect(s);
    await tick();
    s.calls[0]?.resolve();
    await tick();
    s.calls[1]?.resolve({ count: 40 }); // 40 rows, and a cursor follows
    await tick();
    s.calls[2]?.resolve({ count: 10, nextCursor: null });
    const result = await done;
    expect(result.rows.length).toBe(150);
    expect(result.truncated).toBe(false);
    expect(s.errors.length).toBe(0);
  });

  test("export: a final page of 100 rows or fewer is fine, and the cap still ends the export", async () => {
    const s = setup();
    const done = collect(s, { cap: 150 });
    await tick();
    s.calls[0]?.resolve();
    await tick();
    s.calls[1]?.resolve();
    const result = await done;
    expect(result.rows.length).toBe(150);
    expect(result.truncated).toBe(true);
  });

  test("screen: a response of more than pageSize rows is cut into pages; no row is lost", async () => {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolve({ count: 150, nextCursor: null });
    await tick();
    expect(s.errors.length).toBe(0);
    expect(m.state().total).toBe(150);
    expect(m.state().getRow(99)).toMatchObject({ state: "loaded" });
  });

  test("print: a response of more than pageSize rows is shown whole", async () => {
    const s = setup();
    const m = s.mount({ purpose: "print", maxRows: 500 });
    s.calls[0]?.resolve({ count: 150, nextCursor: null });
    await tick();
    expect(s.errors.length).toBe(0);
    expect(m.print(500).rows.length).toBe(150);
    expect(m.print(500).omitted).toBe(0);
  });

  test("export: a response of more than pageSize rows is exported whole", async () => {
    const s = setup();
    const done = collect(s);
    await tick();
    s.calls[0]?.resolve({ count: 150, nextCursor: null });
    expect((await done).rows.length).toBe(150);
    expect(s.errors.length).toBe(0);
  });
});

// Round 3: an announced total lets the table scroll far past what was read, and a cursor can only be
// followed one page at a time. The store walks to such a window one page per page that lands, evicting
// what it leaves behind; and it says what the failed page at the end of the chain is.
describe("a window far past the end of the chain (an announced total)", () => {
  async function announced(total = 1_000_000) {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolve({ total });
    await tick();
    return { s, m };
  }

  test("the walk goes one page at a time, in order, and stops at the asked window", async () => {
    const { s, m } = await announced(600);
    m.state().ensureRange(500, 510); // the scrollbar was dragged to the last page
    for (let page = 1; page <= 5; page++) {
      expect(s.calls.length).toBe(page + 1); // one page in flight, never two
      expect(s.calls[page]?.query.cursor).toBe(`c${page}`);
      s.calls[page]?.resolve();
      await tick();
    }
    expect(s.calls.length).toBe(6); // the asked window is loaded: nothing more is read
    expect(m.state().getRow(505)).toMatchObject({ state: "loaded" });
  });

  test("the pages the walk leaves behind are evicted as it goes: few pages are kept at any step", async () => {
    const { s, m } = await announced(2000);
    const kept = () => {
      let n = 0;
      for (let page = 0; page < 20; page++)
        if (m.state().getRow(page * 100)?.state === "loaded") n++;
      return n;
    };
    m.state().ensureRange(1900, 1910);
    let most = 0;
    for (let page = 1; page <= 19; page++) {
      s.calls[page]?.resolve();
      await tick();
      most = Math.max(most, kept());
    }
    expect(s.calls.length).toBe(20); // pages 0..19, each once
    expect(most).toBeLessThanOrEqual(4); // the window page and the pages kept around it, not 20
    expect(m.state().getRow(50)).toEqual({ state: "pending" }); // page 0 is gone
    expect(m.state().getRow(1905)).toMatchObject({ state: "loaded" });
  });

  test("a new range replaces the old walk: the table is not pulled to where it was", async () => {
    const { s, m } = await announced(2000);
    m.state().ensureRange(1900, 1910);
    s.calls[1]?.resolve();
    await tick();
    expect(s.calls.length).toBe(3); // the walk goes on
    m.state().ensureRange(0, 10); // the user scrolled back to the top
    s.calls[2]?.resolve();
    await tick();
    expect(s.calls.length).toBe(3); // nothing more is read for the abandoned range
  });

  test("a window set before the chain was read is walked to once the first page lands", async () => {
    const s = setup();
    const m = s.mount();
    m.state().ensureRange(500, 510); // the total is not known yet: nothing to clamp to
    s.calls[0]?.resolve({ total: 600 });
    await tick();
    for (let page = 1; page <= 5; page++) {
      s.calls[page]?.resolve();
      await tick();
    }
    expect(s.calls.length).toBe(6);
    expect(m.state().getRow(505)).toMatchObject({ state: "loaded" });
  });
});

describe("the page at the end of the chain fails while the window is far past it", () => {
  async function failedTail() {
    const s = setup();
    const m = s.mount();
    s.calls[0]?.resolve({ total: 1_000_000 });
    await tick();
    m.state().ensureRange(999_000, 999_010);
    s.calls[1]?.reject(new Error("page 1 down"));
    await tick();
    return { s, m };
  }

  test("the rows past the failed page are failed (so the table shows a retry button), not pending", async () => {
    const { m } = await failedTail();
    const row = m.state().getRow(999_005);
    expect(row).toMatchObject({ state: "failed" });
    expect((row as { error: unknown }).error).toBeInstanceOf(Error);
    expect(m.state().getRow(50)).toMatchObject({ state: "loaded" }); // what was read stays
  });

  test("retry() asks the failed page again, with the cursor that leads to it", async () => {
    const { s, m } = await failedTail();
    const before = s.calls.length;
    m.state().retry();
    expect(s.calls.length).toBe(before + 1);
    expect(s.calls.at(-1)?.query.cursor).toBe("c1");
    s.calls.at(-1)?.resolve();
    await tick();
    expect(m.state().getRow(150)).toMatchObject({ state: "loaded" });
  });
});

describe("CSV export: cap and truncated", () => {
  const collect = (s: ReturnType<typeof setup>, over: Record<string, unknown> = {}) =>
    s.store.collectRows("audit", { cap: 1000, ...over } as never);

  test("the cap is reached at the end of a full page that has a cursor, and the next page is empty: not truncated", async () => {
    const s = setup();
    const done = collect(s, { cap: 100 });
    await tick();
    s.calls[0]?.resolve(); // 100 rows and a cursor
    await tick();
    expect(s.calls.length).toBe(2); // the export looks one page on before it says rows were cut
    s.calls[1]?.resolve({ count: 0, nextCursor: null });
    const result = await done;
    expect(result.rows.length).toBe(100);
    expect(result.total).toBe(100);
    expect(result.truncated).toBe(false);
  });

  test("the cap is reached at the end of a full page and the next page has rows: truncated, with the rows seen", async () => {
    const s = setup();
    const done = collect(s, { cap: 100 });
    await tick();
    s.calls[0]?.resolve();
    await tick();
    s.calls[1]?.resolve({ count: 5, nextCursor: null });
    const result = await done;
    expect(result.rows.length).toBe(100);
    expect(result.total).toBe(105);
    expect(result.truncated).toBe(true);
  });

  test("a cap reached in the middle of a page is truncated at once (no page is read for nothing)", async () => {
    const s = setup();
    const done = collect(s, { cap: 60 });
    await tick();
    s.calls[0]?.resolve();
    const result = await done;
    expect(result.rows.length).toBe(60);
    expect(result.truncated).toBe(true);
    expect(s.calls.length).toBe(1);
  });
});
