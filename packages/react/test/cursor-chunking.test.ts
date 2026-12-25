// m10-rc2.md 3.2 and 6: a `paging: "cursor"` resolver may return any number of rows per call. The
// data layer cuts the responses into pages of 100, so screen, print and the CSV export show the
// source's rows, in order, whatever the response sizes are.
import { describe, expect, test } from "bun:test";
import type { DatasetEntry } from "@8sk-tty/distill-schema";
import { omittedUnknownOf, retryOutcomeOf } from "../src/data/columns.ts";
import { createDataStore } from "../src/data/store.ts";
import type { DataStoreOptions } from "../src/internal/contracts.ts";
import type {
  CursorResolver,
  CursorResolverResult,
  PrintDatasetState,
  RefDatasetState,
  RendererDiagnostic,
} from "../src/types.ts";
import { makeRows, manualScheduler, ok, ORDER_COLUMNS, request, tick } from "./data-helpers.ts";

const entry = (): DatasetEntry =>
  ok({ type: "ref", sourceKey: "api", columns: ORDER_COLUMNS, paging: "cursor" });

interface Call {
  offset: number;
  seq: number;
  signal: AbortSignal;
  resolve(count?: number): void;
  reject(error?: unknown): void;
}

interface SetupInit {
  rows: number;
  /** The row count of the response to the `seq`-th response of the chain (0 = the first). */
  sizes: (seq: number) => number;
  total?: number;
  /** Answer at once (the default) or wait for `resolve`. */
  auto?: boolean;
  /** The budget of rows the pager holds (default 10,000). */
  held?: number;
}

/** A cursor API over `makeRows(0, rows)`; the cursor is "<offset>:<seq>". */
function setup(init: SetupInit) {
  const source = makeRows(0, init.rows);
  const calls: Call[] = [];
  // `trailing`: the response that holds the last row still has a cursor; the one after it says null.
  const control = { auto: init.auto ?? true, sizes: init.sizes, trailing: false };
  const resolver: CursorResolver = (query) =>
    new Promise<CursorResolverResult>((resolve, reject) => {
      const [offset, seq] = (query.cursor ?? "0:0").split(":").map(Number) as [number, number];
      const call: Call = {
        offset,
        seq,
        signal: query.signal,
        resolve(count = control.sizes(seq)) {
          const end = Math.min(offset + count, source.length);
          resolve({
            rows: source.slice(offset, end),
            nextCursor:
              end >= source.length && (!control.trailing || offset >= source.length)
                ? null
                : `${end}:${seq + 1}`,
            ...(init.total !== undefined ? { total: init.total } : {}),
          });
        },
        reject: (error = new Error("boom")) => reject(error),
      };
      calls.push(call);
      if (control.auto) call.resolve();
    });
  const scheduler = manualScheduler();
  const errors: unknown[] = [];
  const reports: RendererDiagnostic[] = [];
  const options: DataStoreOptions = {
    datasets: { t: entry() },
    resolvers: {},
    cursorResolvers: { api: resolver },
    onResolverError: (_blockId, _sourceKey, error) => errors.push(error),
    report: (d) => reports.push(d),
  };
  const store = createDataStore(options, {
    scheduler,
    ...(init.held !== undefined ? { cursorHeldRows: init.held } : {}),
  });

  const mount = (extra: Parameters<typeof request>[0] = {}) => {
    const consumer = store.createConsumer(request({ datasetKey: "t", ...extra }));
    const off = consumer.subscribe(() => {});
    return {
      off,
      state: () => consumer.read() as RefDatasetState,
      print: (maxRows: number) => consumer.read("print", maxRows) as PrintDatasetState,
    };
  };
  return { source, store, calls, control, scheduler, errors, reports, mount };
}

type Mounted = ReturnType<ReturnType<typeof setup>["mount"]>;

const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await tick();
};

/** Waits until the print state is no longer loading (one call per response takes many ticks). */
async function printed(m: Mounted, maxRows: number) {
  for (let turn = 0; turn < 500 && m.print(maxRows).status === "loading"; turn++) await settle();
  return m.print(maxRows);
}

/** Brings rows [from, to) on screen, a page at a time, as a scrolling table does. */
async function scroll(m: Mounted, from: number, to: number, recover = false) {
  const rows = [];
  for (let i = from; i < to; i++) {
    let row = m.state().getRow(i);
    for (let turn = 0; row.state !== "loaded"; turn++) {
      if ((row.state === "failed" && !recover) || turn > 50)
        throw new Error(`row ${i} is ${row.state}`);
      m.state().ensureRange(i, i + 1);
      // A failed page already in the window does not enter it again: the retry button.
      if (recover && turn > 0) m.state().retry();
      await settle();
      row = m.state().getRow(i);
    }
    rows.push(row.row);
  }
  return rows;
}

const UNEVEN = [37, 0, 1, 250, 0, 0, 99, 100, 3];

const SIZES: [string, (seq: number) => number][] = [
  ["1", () => 1],
  ["37", () => 37],
  ["50", () => 50],
  ["100", () => 100],
  ["101", () => 101],
  ["1000", () => 1000],
  ["uneven, with empty responses", (seq) => UNEVEN[seq % UNEVEN.length] as number],
];

describe("responses of any size are cut into pages of 100", () => {
  for (const [name, sizes] of SIZES) {
    test(`screen: ${name} rows per response`, async () => {
      const s = setup({ rows: 1234, sizes });
      const m = s.mount();
      await settle();
      expect(await scroll(m, 0, 1234)).toEqual(s.source);
      expect(m.state()).toMatchObject({ status: "ready", total: 1234 });
      expect(s.errors).toEqual([]);
    });

    test(`print: ${name} rows per response`, async () => {
      const s = setup({ rows: 1234, sizes });
      const m = s.mount({ blockId: "p", purpose: "print", maxRows: 2000 });
      const state = await printed(m, 2000);
      expect(state.status).toBe("ready");
      if (state.status !== "ready") return;
      expect(state.rows).toEqual(s.source);
      expect(state.omitted).toBe(0);
    });

    test(`CSV: ${name} rows per response`, async () => {
      const s = setup({ rows: 1234, sizes });
      s.mount();
      const out = await s.store.collectRows("t", { cap: 10_000 });
      expect(out.rows).toEqual(s.source);
      expect(out).toMatchObject({ total: 1234, truncated: false });
    });
  }

  test("a total is used until the end is read", async () => {
    const s = setup({ rows: 1234, sizes: () => 37, total: 1234 });
    const m = s.mount();
    await settle();
    expect(m.state()).toMatchObject({ status: "ready", total: 1234 });
    expect(await scroll(m, 0, 1234)).toEqual(s.source);
  });
});

describe("released pages are read again", () => {
  test("a 10,000-row response is held: scrolling back and forth makes one call", async () => {
    const s = setup({ rows: 10_000, sizes: () => 10_000 });
    const m = s.mount();
    await settle();
    await scroll(m, 0, 10_000);
    await scroll(m, 0, 300);
    expect(s.calls).toHaveLength(1);
  });

  test("12,000 rows by 1,000: the oldest response is asked again, the latest are not", async () => {
    const s = setup({ rows: 12_000, sizes: () => 1000 });
    const m = s.mount();
    await settle();
    await scroll(m, 0, 12_000);
    expect(s.calls).toHaveLength(12);
    expect(await scroll(m, 0, 100)).toEqual(s.source.slice(0, 100));
    expect(s.calls).toHaveLength(13);
    expect(s.calls[12]?.offset).toBe(0);
    // Reading it back pushed out the oldest of the others (rows 1,000 to 1,999), not the rest.
    expect(await scroll(m, 3000, 3100)).toEqual(s.source.slice(3000, 3100));
    expect(s.calls).toHaveLength(13);
  });

  /** Reads rows 0 to `to`, then goes back a page at a time to the first row. */
  async function thereAndBack(rows: number, size: number, to: number) {
    const s = setup({ rows, sizes: () => size });
    const m = s.mount();
    await settle();
    await scroll(m, 0, to);
    const read = s.calls.length;
    for (let i = Math.floor((to - 1) / 100) * 100; i >= 0; i -= 100)
      expect(await scroll(m, i, i + 1)).toEqual(s.source.slice(i, i + 1));
    return s.calls.slice(read).map((c) => c.offset);
  }

  for (const [rows, size, to, again] of [
    [20_000, 10_000, 10_050, []],
    [30_000, 10_000, 20_050, [0]],
    [18_000, 6000, 6050, []],
    [18_000, 6000, 12_050, [0]],
  ] as const) {
    test(`${size}-row responses, read to row ${to} and back: a released one is asked once`, async () => {
      expect(await thereAndBack(rows, size, to)).toEqual([...again]);
    });
  }

  test("only the missing responses are asked, with their remembered cursors", async () => {
    const s = setup({ rows: 900, sizes: () => 60, held: 0 });
    const m = s.mount();
    await settle();
    await scroll(m, 0, 900);
    const before = s.calls.length;
    expect(await scroll(m, 100, 200)).toEqual(s.source.slice(100, 200));
    expect(s.calls.slice(before).map((c) => c.offset)).toEqual([60, 120, 180]);
  });

  /** 1,000 rows by 50 with nothing held, scrolled to the end. */
  async function scrolled(sizes: (seq: number) => number = () => 50) {
    const s = setup({ rows: 1100, sizes, held: 0 });
    const source = s.source.splice(1000); // the rows past 1,000 come later
    const m = s.mount();
    await settle();
    await scroll(m, 0, 1000);
    return { s, m, later: source };
  }

  test("a middle response with another row count fails the page; retry starts again from the first row", async () => {
    const { s, m } = await scrolled();
    s.control.sizes = () => 40;
    m.state().ensureRange(0, 1);
    await settle();
    expect(m.state().getRow(0).state).toBe("failed");
    expect(s.errors).toHaveLength(1);
    const before = s.calls.length;
    m.state().retry();
    await settle();
    expect(s.calls[before]?.offset).toBe(0);
    expect(await scroll(m, 0, 1000)).toEqual(s.source);
  });

  test("entering the failed page again also starts from the first row and drops every loaded page", async () => {
    const { s, m } = await scrolled();
    expect(m.state().getRow(900).state).toBe("loaded");
    s.control.sizes = () => 40;
    m.state().ensureRange(0, 1);
    await settle();
    expect(m.state().getRow(0).state).toBe("failed");
    m.state().ensureRange(500, 501);
    await settle();
    m.state().ensureRange(0, 1);
    await settle();
    expect(await scroll(m, 0, 1000)).toEqual(s.source);
  });

  test("a middle response that differs only in nextCursor is ignored", async () => {
    const source = makeRows(0, 1000);
    const asked: (string | undefined)[] = [];
    let round = 0;
    const resolver: CursorResolver = ({ cursor }) => {
      asked.push(cursor);
      const at = cursor === undefined ? 0 : Number(cursor.split(":")[0]);
      const end = at + 50;
      return Promise.resolve({
        rows: source.slice(at, end),
        nextCursor: end >= 1000 ? null : `${end}:${round++}`,
      });
    };
    const scheduler = manualScheduler();
    const store = createDataStore(
      {
        datasets: { t: entry() },
        resolvers: {},
        cursorResolvers: { api: resolver },
        onResolverError: () => {},
        report: () => {},
      },
      { scheduler, cursorHeldRows: 0 },
    );
    const consumer = store.createConsumer(request({ datasetKey: "t" }));
    consumer.subscribe(() => {});
    const m = { off: () => {}, state: () => consumer.read() as RefDatasetState } as Mounted;
    await settle();
    await scroll(m, 0, 1000);
    const first = [...asked];
    asked.length = 0;
    expect(await scroll(m, 0, 100)).toEqual(source.slice(0, 100));
    expect(asked).toEqual(first.slice(0, 2));
  });

  test("the last response grew: the new rows follow, none twice", async () => {
    const { s, m, later } = await scrolled(() => 100);
    await scroll(m, 0, 1); // the last page is evicted
    s.source.push(...later.slice(0, 70));
    expect(await scroll(m, 900, 1000)).toEqual(s.source.slice(900, 1000));
    await settle();
    expect(await scroll(m, 1000, 1070)).toEqual(s.source.slice(1000));
    expect(m.state()).toMatchObject({ total: 1070 });
  });

  test("the last response shrank: the total follows", async () => {
    const { s, m } = await scrolled(() => 100);
    await scroll(m, 0, 1); // the last page is evicted
    s.source.length = 970;
    m.state().ensureRange(900, 901);
    await settle();
    expect(await scroll(m, 900, 970)).toEqual(s.source.slice(900));
    expect(m.state()).toMatchObject({ total: 970 });
  });
});

describe("one call at a time", () => {
  test("pages that wait for one response share the call", async () => {
    const s = setup({ rows: 1200, sizes: () => 600, held: 0, auto: false });
    const m = s.mount();
    await settle();
    m.state().ensureRange(100, 300);
    await settle();
    expect(s.calls).toHaveLength(1);
    s.calls[0]?.resolve();
    await settle();
    expect(m.state().getRow(100).state).toBe("loaded");
    expect(m.state().getRow(299).state).toBe("loaded");
    expect(s.calls).toHaveLength(1);
  });

  test("a page that leaves does not abort a call another page waits for", async () => {
    const s = setup({ rows: 5000, sizes: () => 37, auto: false });
    const m = s.mount();
    await settle();
    m.state().ensureRange(0, 1);
    m.state().ensureRange(2000, 2001);
    await settle();
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]?.signal.aborted).toBe(false);
  });

  test("the call is aborted when no page waits for it", async () => {
    const s = setup({ rows: 1000, sizes: () => 100, auto: false });
    const m = s.mount();
    await settle();
    m.off();
    s.scheduler.flush();
    await settle();
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]?.signal.aborted).toBe(true);
    expect(s.errors).toEqual([]);
  });

  test("a failed call keeps the responses before it, and retry reads on", async () => {
    const s = setup({ rows: 1000, sizes: () => 40, auto: false });
    const m = s.mount();
    await settle();
    s.calls[0]?.resolve();
    await settle();
    s.calls[1]?.resolve();
    await settle();
    s.calls[2]?.reject();
    await settle();
    expect(m.state().status).toBe("error");
    s.control.auto = true;
    m.state().retry();
    await settle();
    expect(s.calls[3]?.offset).toBe(80);
    expect(await scroll(m, 0, 100)).toEqual(s.source.slice(0, 100));
  });
});

describe("limits", () => {
  for (const total of [200, 50, undefined]) {
    test(`at print.maxRows with total ${total}: the omitted rows are announced, without a count`, async () => {
      const s = setup({ rows: 350, sizes: () => 100, ...(total !== undefined ? { total } : {}) });
      const m = s.mount({ blockId: "p", purpose: "print", maxRows: 200 });
      await settle();
      const state = m.print(200);
      expect(state.status).toBe("ready");
      if (state.status !== "ready") return;
      expect(state.rows).toEqual(s.source.slice(0, 200));
      expect(omittedUnknownOf(state)).toBe(true);
      expect(s.calls).toHaveLength(3);
      expect(await s.store.collectRows("t", { cap: 200 })).toMatchObject({ truncated: true });
    });
  }

  test("print stays loading until it is known that nothing follows the cap", async () => {
    const s = setup({ rows: 201, sizes: () => 100, auto: false });
    const m = s.mount({ blockId: "p", purpose: "print", maxRows: 200 });
    await settle();
    s.calls[0]?.resolve();
    await settle();
    s.calls[1]?.resolve();
    await settle();
    expect(m.print(200).status).toBe("loading");
    s.calls[2]?.resolve(0);
    await settle();
    // Nothing came with that response and a cursor follows: the next one is read.
    expect(m.print(200).status).toBe("loading");
    s.calls[3]?.resolve();
    await settle();
    expect(m.print(200)).toMatchObject({ status: "ready", omitted: 1 });
  });

  test("a maxRows inside a response needs no further call", async () => {
    const s = setup({ rows: 1000, sizes: () => 300 });
    const m = s.mount({ blockId: "p", purpose: "print", maxRows: 150 });
    await settle();
    const state = m.print(150);
    expect(state.status).toBe("ready");
    if (state.status !== "ready") return;
    expect(state.rows).toEqual(s.source.slice(0, 150));
    expect(omittedUnknownOf(state)).toBe(true);
    expect(s.calls).toHaveLength(1);
  });

  const empties = (n: number) => (seq: number) => (seq < n ? 0 : 100);

  test("99 empty responses in a row are read through", async () => {
    const s = setup({ rows: 100, sizes: empties(99) });
    const m = s.mount();
    await settle();
    expect(await scroll(m, 0, 100)).toEqual(s.source);
    expect(s.calls).toHaveLength(100);
    expect(s.errors).toEqual([]);
  });

  test("100 empty responses in a row fail; retry reads on", async () => {
    const s = setup({ rows: 100, sizes: empties(150) });
    const m = s.mount();
    await settle();
    expect(s.calls).toHaveLength(100);
    expect(m.state().status).toBe("error");
    expect(s.errors).toHaveLength(1);
    await expect(s.store.collectRows("t", { cap: 10_000 })).rejects.toThrow("empty responses");
    m.state().retry();
    await settle();
    expect(await scroll(m, 0, 100)).toEqual(s.source);
  });

  test("a response of more than 10,000 rows fails and names paging none", async () => {
    const s = setup({ rows: 10_001, sizes: () => 10_001 });
    const m = s.mount();
    await settle();
    expect(m.state().status).toBe("error");
    expect((s.errors[0] as Error).message).toContain('paging: "none"');
  });

  test("a repeated cursor is reported and stops the reading", async () => {
    const resolver: CursorResolver = () =>
      Promise.resolve({ rows: makeRows(0, 10), nextCursor: "again" });
    const reports: RendererDiagnostic[] = [];
    const store = createDataStore(
      {
        datasets: { t: entry() },
        resolvers: {},
        onResolverError: () => {},
        cursorResolvers: { api: resolver },
        report: (d) => reports.push(d),
      },
      { scheduler: manualScheduler() },
    );
    const consumer = store.createConsumer(request({ datasetKey: "t" }));
    consumer.subscribe(() => {});
    await settle();
    expect(consumer.read()?.status).toBe("error");
    expect(reports.map((r) => r.code)).toEqual(["cursor_repeated"]);
  });
});

describe("the row count while a cursor follows", () => {
  test("an announced total that the rows read reach does not collapse to the pages handed out", async () => {
    const s = setup({ rows: 1234, sizes: () => 617, total: 1234 });
    s.control.trailing = true;
    const m = s.mount();
    await settle();
    expect(m.state().total).toBe(1234);
    await scroll(m, 0, 700);
    expect(m.state().total).toBe(1235);
    expect(await scroll(m, 0, 1234)).toEqual(s.source);
    await scroll(m, 1200, 1234);
    await settle();
    expect(m.state().total).toBe(1234);
  });

  test("rows read but not handed out are counted, shown as loading, then loaded", async () => {
    const s = setup({ rows: 500, sizes: () => 500, total: 500 });
    s.control.trailing = true;
    const m = s.mount();
    await settle();
    expect(m.state().total).toBe(501);
    expect(m.state().getRow(450).state).toBe("pending");
    m.state().ensureRange(450, 451);
    await settle();
    expect(m.state().getRow(450)).toMatchObject({ state: "loaded", row: s.source[450] });
    expect(s.calls).toHaveLength(1);
  });

  test("a changed last response counts its own rows, and a failure after it can be reached", async () => {
    const s = setup({ rows: 11_950, sizes: (seq) => (seq === 0 ? 6000 : 5950), held: 0 });
    const m = s.mount();
    await settle();
    await scroll(m, 0, 11_950);
    await scroll(m, 0, 100); // the second response is released
    s.control.auto = false;
    s.control.trailing = true;
    const before = s.calls.length;
    m.state().ensureRange(11_900, 11_901);
    await settle();
    s.calls[before]?.resolve();
    await settle();
    expect(m.state().total).toBe(11_951);
    expect(s.calls[before + 1]?.offset).toBe(11_950);
    s.calls[before + 1]?.reject();
    await settle();
    expect(m.state().total).toBe(11_951);
    expect(m.state().getRow(11_900).state).toBe("failed");
  });

  test("a page dropped by a changed last response and still in the window is asked again", async () => {
    const s = setup({ rows: 1250, sizes: (seq) => (seq === 0 ? 1000 : 250), held: 0 });
    const m = s.mount();
    await settle();
    await scroll(m, 0, 1250);
    await scroll(m, 0, 100);
    await scroll(m, 1100, 1101); // page 11, from the second response
    // Another table reads the first response again: the second is released, page 11 stays loaded.
    await scroll(s.mount({ blockId: "other" }), 0, 100);
    s.control.trailing = true;
    m.state().ensureRange(1100, 1250); // page 12 asks for the second response: it changed
    await settle();
    expect(m.state().getRow(1100).state).toBe("loaded");
    expect(m.state().getRow(1249).state).toBe("loaded");
    expect(m.state().total).toBe(1250);
  });
  test("a page dropped in a window is asked again even if the call after the change fails", async () => {
    const s = setup({ rows: 1250, sizes: (seq) => (seq === 0 ? 1000 : 250), held: 0 });
    const m = s.mount();
    await settle();
    await scroll(m, 0, 1250);
    await scroll(m, 0, 100);
    await scroll(m, 1100, 1101);
    await scroll(s.mount({ blockId: "other" }), 0, 100);
    s.control.auto = false;
    s.control.trailing = true;
    const before = s.calls.length;
    m.state().ensureRange(1100, 1250);
    await settle();
    s.calls[before]?.resolve();
    await settle();
    s.calls[before + 1]?.reject();
    await settle();
    expect(m.state().getRow(1100).state).toBe("loaded");
    expect(m.state().getRow(1200).state).toBe("failed");
  });
});

describe("only a page that failed as changed restarts the group", () => {
  async function failedChanged() {
    const s = setup({ rows: 1000, sizes: () => 50, held: 0 });
    const m = s.mount();
    await settle();
    await scroll(m, 0, 1000);
    s.control.sizes = () => 40;
    m.state().ensureRange(0, 1);
    await settle();
    expect(m.state().getRow(0).state).toBe("failed");
    s.control.sizes = () => 50;
    return { s, m };
  }

  test("entering a page that never failed reads it, without starting over", async () => {
    const { s, m } = await failedChanged();
    const before = s.calls.length;
    m.state().ensureRange(500, 501);
    await settle();
    expect(m.state().getRow(500)).toMatchObject({ state: "loaded", row: s.source[500] });
    expect(s.calls.slice(before).map((c) => c.offset)).not.toContain(0);
  });

  test("the failed page, evicted meanwhile and entered again, starts over", async () => {
    const { s, m } = await failedChanged();
    m.state().ensureRange(500, 501);
    await settle();
    const before = s.calls.length;
    m.state().ensureRange(0, 1);
    await settle();
    expect(s.calls[before]?.offset).toBe(0);
    expect(m.state().getRow(0).state).toBe("loaded");
  });
});

describe("the retry that starts over is waited for", () => {
  /** Row 500 failed because its response, read again, has another row count. */
  async function changed() {
    const s = setup({ rows: 1000, sizes: () => 50, held: 0 });
    const m = s.mount();
    await settle();
    await scroll(m, 0, 1000);
    s.control.sizes = () => 40;
    m.state().ensureRange(500, 501);
    await settle();
    expect(m.state().getRow(500).state).toBe("failed");
    s.control.sizes = () => 50;
    s.control.auto = false;
    return { s, m };
  }

  for (const [name, settleCall, outcome] of [
    ["arrives", (call: Call) => call.resolve(100), "done"],
    ["fails", (call: Call) => call.reject(), "failed"],
  ] as const) {
    test(`waiting until the first page of the new read ${name}`, async () => {
      const { s, m } = await changed();
      const before = s.calls.length;
      m.state().retry();
      expect(retryOutcomeOf(m.state())).toBe("waiting");
      await settle();
      expect(s.calls[before]?.offset).toBe(0);
      expect(retryOutcomeOf(m.state())).toBe("waiting");
      settleCall(s.calls[before] as Call);
      await settle();
      expect(retryOutcomeOf(m.state())).toBe(outcome);
    });
  }
});

describe("one report per failed call", () => {
  for (const [name, reason] of [
    ["the same Error object", new Error("same")],
    ["a string", "same"],
  ] as const) {
    test(`two failed calls rejecting with ${name} are reported twice`, async () => {
      const s = setup({ rows: 1000, sizes: () => 100, auto: false });
      const m = s.mount();
      await settle();
      s.calls[0]?.reject(reason);
      await settle();
      expect(s.errors).toHaveLength(1);
      m.state().retry();
      await settle();
      s.calls[1]?.reject(reason);
      await settle();
      expect(s.errors).toHaveLength(2);
      for (const call of [2, 3]) {
        const rejected = s.store.collectRows("t", { cap: 100 }).catch((error: unknown) => error);
        await settle();
        s.calls[call]?.reject(reason);
        expect(await rejected).toBe(reason);
      }
      expect(s.errors).toHaveLength(4);
    });

    test(`pages that wait for one call report ${name} once`, async () => {
      const s = setup({ rows: 1000, sizes: () => 200, held: 0 });
      const m = s.mount();
      await settle();
      await scroll(m, 0, 1000);
      s.control.auto = false;
      const before = s.calls.length;
      m.state().ensureRange(0, 200);
      await settle();
      s.calls[before]?.reject(reason);
      await settle();
      expect(m.state().getRow(0).state).toBe("failed");
      expect(m.state().getRow(100).state).toBe("failed");
      expect(s.errors).toHaveLength(1);
    });
  }
});

describe("only the question whether a row follows the cap fails", () => {
  const CONSUMERS = [
    ["print", { blockId: "p", purpose: "print" as const, maxRows: 500 }],
    ["full", { blockId: "f", complete: true, maxRows: 500 }],
  ] as const;

  for (const [name, extra] of CONSUMERS) {
    test(`${name}: the rows stay, with the note that more follow`, async () => {
      const s = setup({ rows: 600, sizes: () => 100, auto: false });
      const m = s.mount(extra);
      await settle();
      for (let i = 0; i < 5; i++) {
        s.calls[i]?.resolve();
        await settle();
      }
      expect(m.print(500).status).toBe("loading");
      s.calls[5]?.reject();
      await settle();
      const state = m.print(500);
      expect(state.status).toBe("ready");
      if (state.status !== "ready") return;
      expect(state.rows).toEqual(s.source.slice(0, 500));
      expect(omittedUnknownOf(state)).toBe(true);
      expect(s.errors).toHaveLength(1);
      s.mount(extra);
      await settle();
      expect(s.calls).toHaveLength(6);
    });
  }

  for (const extra of [
    { blockId: "p", purpose: "print" as const },
    { blockId: "f", complete: true },
  ])
    for (const [maxRows, size] of [
      [50, 50],
      [1, 1],
      [150, 50],
      [101, 101],
    ] as const)
      test(`${extra.blockId}: a maxRows of ${maxRows} read by ${size} is not a full page`, async () => {
        const s = setup({ rows: 600, sizes: () => size, auto: false });
        const m = s.mount({ ...extra, maxRows });
        await settle();
        const needed = Math.ceil(maxRows / size);
        for (let i = 0; i < needed; i++) {
          s.calls[i]?.resolve();
          await settle();
        }
        expect(m.print(maxRows).status).toBe("loading");
        s.calls[needed]?.reject();
        await settle();
        const state = m.print(maxRows);
        expect(state.status).toBe("ready");
        if (state.status !== "ready") return;
        expect(state.rows).toEqual(s.source.slice(0, maxRows));
        expect(omittedUnknownOf(state)).toBe(true);
        expect(s.errors).toHaveLength(1);
        expect(s.calls).toHaveLength(needed + 1);
      });

  test("no call is made past the cap once a row after it is read", async () => {
    const s = setup({ rows: 600, sizes: () => 10 });
    const m = s.mount({ blockId: "p", purpose: "print", maxRows: 15 });
    await settle();
    expect(m.print(15)).toMatchObject({ status: "ready", rows: s.source.slice(0, 15) });
    expect(s.calls).toHaveLength(2);
  });

  test("tables of one source with other caps: only the one that lacks rows fails, and a retry reads on", async () => {
    const s = setup({ rows: 600, sizes: () => 50, auto: false });
    const small = s.mount({ blockId: "a", complete: true, maxRows: 50 });
    const large = s.mount({ blockId: "b", complete: true, maxRows: 80 });
    await settle();
    s.calls[0]?.resolve();
    await settle();
    s.calls[1]?.reject();
    await settle();
    expect(small.print(50)).toMatchObject({ status: "ready", rows: s.source.slice(0, 50) });
    expect(large.print(80).status).toBe("error");
    expect(s.errors).toHaveLength(1);
    // A table that joins drops the failed read; the rows the small one shows stay.
    const late = s.mount({ blockId: "c", complete: true, maxRows: 120 });
    await settle();
    expect(small.print(50).status).toBe("ready");
    for (let i = 2; i < 4; i++) {
      s.calls[i]?.resolve();
      await settle();
    }
    expect(large.print(80)).toMatchObject({ status: "ready", rows: s.source.slice(0, 80) });
    expect(late.print(120)).toMatchObject({ status: "ready", rows: s.source.slice(0, 120) });
    expect(s.calls.map((c) => c.offset)).toEqual([0, 50, 50, 100]);
  });

  test("CSV: a cap inside a page is not a full page either", async () => {
    const s = setup({ rows: 600, sizes: () => 50, auto: false });
    const out = s.store.collectRows("t", { cap: 150 });
    for (let i = 0; i < 3; i++) {
      await settle();
      s.calls[i]?.resolve();
    }
    await settle();
    s.calls[3]?.reject();
    expect(await out).toMatchObject({ rows: s.source.slice(0, 150), truncated: true });
    expect(s.errors).toHaveLength(1);
    expect(s.calls).toHaveLength(4);
  });

  test("a failure while reading rows up to the cap stays an error", async () => {
    const s = setup({ rows: 600, sizes: () => 100, auto: false });
    const m = s.mount({ blockId: "p", purpose: "print", maxRows: 500 });
    await settle();
    for (let i = 0; i < 4; i++) {
      s.calls[i]?.resolve();
      await settle();
    }
    s.calls[4]?.reject();
    await settle();
    expect(m.print(500).status).toBe("error");
  });

  test("a repeated cursor on that call keeps the rows and reports cursor_repeated", async () => {
    let calls = 0;
    const reports: RendererDiagnostic[] = [];
    const store = createDataStore(
      {
        datasets: { t: entry() },
        resolvers: {},
        cursorResolvers: {
          api: () => {
            const n = calls++;
            return Promise.resolve({
              rows: makeRows(n * 100, (n + 1) * 100),
              nextCursor: n === 5 ? "c0" : `c${n}`,
            });
          },
        },
        onResolverError: () => {},
        report: (d) => reports.push(d),
      },
      { scheduler: manualScheduler() },
    );
    const consumer = store.createConsumer(
      request({ datasetKey: "t", blockId: "p", purpose: "print", maxRows: 500 }),
    );
    consumer.subscribe(() => {});
    for (let i = 0; i < 20; i++) await settle();
    expect(consumer.read("print", 500)).toMatchObject({ status: "ready", omitted: 1 });
    expect(reports.map((r) => r.code)).toEqual(["cursor_repeated"]);
    expect(calls).toBe(6);
  });

  test("CSV: the rows are exported, marked as truncated", async () => {
    const s = setup({ rows: 600, sizes: () => 100, auto: false });
    const out = s.store.collectRows("t", { cap: 500 });
    out.catch(() => {});
    await settle();
    for (let i = 0; i < 5; i++) {
      s.calls[i]?.resolve();
      await settle();
    }
    s.calls[5]?.reject();
    await expect(out).resolves.toMatchObject({ rows: s.source.slice(0, 500), truncated: true });
    expect(s.errors).toHaveLength(1);
  });
});

/** Deterministic random numbers in [0, 1). */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("random response sizes, released pages, aborts and failures give the source rows in order", async () => {
  for (let seed = 1; seed <= 60; seed++) {
    const random = mulberry32(seed);
    const int = (n: number) => Math.floor(random() * n);
    const count = 200 + int(1500);
    const sizes: number[] = [];
    // The size of a response stays the same when it is asked again.
    const sizeOf = (seq: number) => (sizes[seq] ??= int(8) === 0 ? 0 : 1 + int(400));
    const held = [0, 150, 10_000][int(3)] as number;
    const s = setup({ rows: count, sizes: sizeOf, auto: false, held });
    let m = s.mount();
    let answered = 0;
    // The rows of the responses the current group took, and the last total it showed.
    let read = 0;
    let shown = 0;

    const answer = (call: Call, fails: boolean) => {
      if (fails) return call.reject();
      if (!call.signal.aborted)
        read = Math.max(read, Math.min(call.offset + sizeOf(call.seq), count));
      call.resolve();
    };

    const check = () => {
      const total = m.state().total;
      if (total !== undefined) {
        const least = read < count ? read + 1 : count;
        if (total < least || total < shown)
          throw new Error(`seed ${seed}: total ${total} after ${shown}, ${read} rows read`);
        shown = total;
      }
      for (let i = 0; i < count; i += 7) {
        if (i >= (m.state().total ?? 0)) break;
        const row = m.state().getRow(i);
        if (row.state === "loaded" && row.row.n !== i)
          throw new Error(`seed ${seed}: row ${i} shows ${String(row.row.n)}`);
      }
    };

    for (let step = 0; step < 120; step++) {
      const what = int(10);
      if (what < 4) {
        const from = int(Math.max(1, Math.min(m.state().total ?? 0, count)));
        m.state().ensureRange(from, from + 1 + int(150));
      } else if (what === 4) {
        m.state().retry();
      } else if (what === 5) {
        m.off();
        s.scheduler.flush();
        read = shown = 0;
        m = s.mount();
      } else {
        const call = s.calls[answered];
        if (call) {
          answered++;
          answer(call, int(8) === 0);
        }
      }
      await settle();
      check();
    }

    s.control.auto = true;
    for (const call of s.calls.slice(answered)) answer(call, false);
    await settle();
    m.state().retry();
    await settle();
    expect(await scroll(m, 0, count, true)).toEqual(s.source);
    expect(m.state().total ?? 0).toBe(count);
  }
}, 20_000);
