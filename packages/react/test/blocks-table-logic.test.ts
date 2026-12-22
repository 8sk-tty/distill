import { describe, expect, test } from "bun:test";
import { defaultRangeExtractor } from "@tanstack/react-virtual";
import {
  ariaSortFor,
  awaitsScrollElement,
  cardListFits,
  decideSettle,
  displayedColumns,
  displayState,
  effectiveScrollElement,
  runsScrollElementGrace,
  extractRowIndexes,
  nextLatch,
  nextSort,
  requestRangeFor,
  initialRange,
  knownRowCount,
  rowsToJudge,
  settleResetKey,
  shouldVirtualize,
  visibleRowCount,
  windowRows,
} from "../src/blocks/table/logic.ts";
import { sparklineOf } from "../src/blocks/table/sparkline/column.ts";
import {
  DOM_ROW_MARGIN,
  OVERSCAN_ROWS,
  ROW_HEIGHT_PX,
  VIRTUALIZE_ABOVE_ROWS,
} from "../src/internal/constants.ts";
import type {
  Column,
  InlineDatasetState,
  PrintDatasetState,
  RefDatasetState,
  RowState,
  SettleStatus,
  SortSpec,
} from "../src/types.ts";

const H = ROW_HEIGHT_PX;
const cols: Column[] = [
  { key: "a", type: "string" },
  { key: "b", type: "number" },
  { key: "c", type: "date" },
];

describe("displayedColumns", () => {
  test("props.columns picks and orders; otherwise every data column", () => {
    expect(displayedColumns(["c", "a"], cols).map((c) => c.key)).toEqual(["c", "a"]);
    expect(displayedColumns(undefined, cols).map((c) => c.key)).toEqual(["a", "b", "c"]);
    expect(displayedColumns([], cols).map((c) => c.key)).toEqual(["a", "b", "c"]);
  });
  test("a key that is not in the data is skipped (the parser already removes these)", () => {
    expect(displayedColumns(["a", "zz"], cols).map((c) => c.key)).toEqual(["a"]);
  });
});

describe("displayedColumns with sparklines (m4 §3.10)", () => {
  const all: Column[] = [
    { key: "a", type: "string" },
    { key: "b", type: "number", format: { maximumFractionDigits: 0 } },
    { key: "c", type: "date" },
    { key: "d", type: "number" },
  ];
  const trend = { key: "trend", label: "Trend", columns: ["b", "d"] };
  const recent = { key: "recent", columns: ["d", "b"], kind: "bar" as const };
  const keys = (list: readonly Column[]) => list.map((c) => c.key);

  test("a sparkline key in props.columns places the column there", () => {
    expect(keys(displayedColumns(["a", "trend", "c"], all, [trend]))).toEqual(["a", "trend", "c"]);
  });
  test("without props.columns: sources are hidden and sparklines go last, in written order", () => {
    expect(keys(displayedColumns(undefined, all, [trend, recent]))).toEqual([
      "a",
      "c",
      "trend",
      "recent",
    ]);
    expect(keys(displayedColumns([], all, [recent, trend]))).toEqual(["a", "c", "recent", "trend"]);
  });
  test("a source column listed in props.columns is shown too", () => {
    expect(keys(displayedColumns(["b", "trend"], all, [trend]))).toEqual(["b", "trend"]);
  });
  test("a sparkline not listed in props.columns is not shown", () => {
    expect(keys(displayedColumns(["a"], all, [trend]))).toEqual(["a"]);
  });
  test("source columns keep their format when `pick` narrowed them away", () => {
    const [column] = displayedColumns(["trend"], all.slice(0, 1), [trend], all);
    expect(sparklineOf(column as Column)).toEqual({ kind: "line", columns: [all[1]!, all[3]!] });
    expect(column?.label).toBe("Trend");
  });
  test("a source column the dataset does not describe (url data) is read as a number", () => {
    const [column] = displayedColumns(["recent"], [], [recent], []);
    expect(sparklineOf(column as Column)).toEqual({
      kind: "bar",
      columns: [
        { key: "d", type: "number" },
        { key: "b", type: "number" },
      ],
    });
  });
  test("a data column wins over a sparkline with the same key", () => {
    const columns = displayedColumns(undefined, all, [{ key: "a", columns: ["b", "d"] }]);
    expect(keys(columns)).toEqual(["a", "b", "c", "d"]);
    expect(sparklineOf(columns[0] as Column)).toBeUndefined();
  });
});

describe("nextSort / ariaSortFor", () => {
  test("cycles none -> asc -> desc -> none for one column", () => {
    const s1 = nextSort([], "a");
    expect(s1).toEqual([{ field: "a", dir: "asc" }]);
    const s2 = nextSort(s1, "a");
    expect(s2).toEqual([{ field: "a", dir: "desc" }]);
    expect(nextSort(s2, "a")).toEqual([]);
  });
  test("a single-column sort replaces the whole spec", () => {
    const current: SortSpec[] = [
      { field: "a", dir: "desc" },
      { field: "b", dir: "asc" },
    ];
    expect(nextSort(current, "c")).toEqual([{ field: "c", dir: "asc" }]);
    expect(nextSort(current, "b")).toEqual([{ field: "b", dir: "desc" }]);
    expect(nextSort(current, "a")).toEqual([]);
  });
  test("does not mutate its input", () => {
    const current: SortSpec[] = [{ field: "a", dir: "asc" }];
    nextSort(current, "a");
    expect(current).toEqual([{ field: "a", dir: "asc" }]);
  });
  test("aria-sort: only the sorted column has a value other than none", () => {
    const sort: SortSpec[] = [{ field: "b", dir: "desc" }];
    expect(ariaSortFor(sort, "a")).toBe("none");
    expect(ariaSortFor(sort, "b")).toBe("descending");
    expect(ariaSortFor([{ field: "a", dir: "asc" }], "a")).toBe("ascending");
    expect(ariaSortFor([], "a")).toBe("none");
  });
});

describe("shouldVirtualize", () => {
  test("inline: 200 rows are plain, 201 are virtual", () => {
    expect(VIRTUALIZE_ABOVE_ROWS).toBe(200);
    expect(shouldVirtualize("inline", 200)).toBe(false);
    expect(shouldVirtualize("inline", 201)).toBe(true);
    expect(shouldVirtualize("inline", 0)).toBe(false);
  });
  test("ref data is always virtual", () => {
    expect(shouldVirtualize("ref", 3)).toBe(true);
  });
});

describe("windowRows", () => {
  const vh = 360;
  test("top of the list", () => {
    const w = windowRows({ scrollTop: 0, viewportHeight: vh, total: 100_000 });
    expect(w.start).toBe(0);
    expect(w.paddingTop).toBe(0);
    expect(w.end - w.start).toBeLessThanOrEqual(visibleRowCount(vh) + DOM_ROW_MARGIN);
    expect(w.paddingBottom).toBe((100_000 - w.end) * H);
  });
  test("total = 0 and an empty viewport", () => {
    expect(windowRows({ scrollTop: 0, viewportHeight: vh, total: 0 })).toEqual({
      start: 0,
      end: 0,
      paddingTop: 0,
      paddingBottom: 0,
    });
    expect(windowRows({ scrollTop: 500, viewportHeight: vh, total: 0 })).toEqual({
      start: 0,
      end: 0,
      paddingTop: 0,
      paddingBottom: 0,
    });
    expect(windowRows({ scrollTop: 0, viewportHeight: 0, total: 50 })).toEqual({
      start: 0,
      end: 0,
      paddingTop: 0,
      paddingBottom: 50 * H,
    });
  });
  test("scrollTop beyond the end clamps to the last rows; negative clamps to 0", () => {
    const w = windowRows({ scrollTop: 10_000_000, viewportHeight: vh, total: 1000 });
    expect(w.end).toBe(1000);
    expect(w.paddingBottom).toBe(0);
    expect(w.end - w.start).toBeLessThanOrEqual(visibleRowCount(vh) + DOM_ROW_MARGIN);
    expect(windowRows({ scrollTop: -50, viewportHeight: vh, total: 1000 }).start).toBe(0);
  });
  test("few rows: everything is rendered", () => {
    expect(windowRows({ scrollTop: 0, viewportHeight: vh, total: 5 })).toEqual({
      start: 0,
      end: 5,
      paddingTop: 0,
      paddingBottom: 0,
    });
  });
  test("padding + rendered rows always add up to the full height", () => {
    for (const scrollTop of [0, 17, 36, 1000 * H, 1000 * H + 18, 99_990 * H]) {
      const w = windowRows({ scrollTop, viewportHeight: vh, total: 100_000 });
      expect(w.paddingTop + (w.end - w.start) * H + w.paddingBottom).toBe(100_000 * H);
    }
  });
  test("DOM-row bound for several viewport heights, aligned and misaligned offsets mid-list", () => {
    const total = 100_000;
    for (const viewportHeight of [H, 100, 359, 360, 361, 480, 640, 667, 844, 1080, 2000]) {
      for (const scrollTop of [
        0,
        1,
        18,
        36,
        1000 * H,
        1000 * H + 1,
        1000 * H + 18,
        1000 * H + 35,
        55_555 * H + 7,
        (total - 1) * H,
      ]) {
        const w = windowRows({ scrollTop, viewportHeight, total });
        expect(w.end - w.start).toBeLessThanOrEqual(
          visibleRowCount(viewportHeight) + DOM_ROW_MARGIN,
        );
        // every row that intersects the viewport is inside the window
        const top = Math.max(0, Math.min(scrollTop, total * H - viewportHeight));
        const first = Math.floor(top / H);
        const last = Math.min(total - 1, Math.ceil((top + viewportHeight) / H) - 1);
        expect(w.start).toBeLessThanOrEqual(first);
        expect(w.end).toBeGreaterThan(last);
      }
    }
  });
});

describe("overscan fits the DOM margin (A5)", () => {
  test("overscan on both sides is exactly DOM_ROW_MARGIN, so a partly visible row has no spare slot", () => {
    expect(OVERSCAN_ROWS * 2).toBe(DOM_ROW_MARGIN);
  });
  test("a misaligned offset shows ceil(vh/H) + 1 rows: plain overscan is one over the bound, the extractor trims it", () => {
    const vh = 360;
    const first = 1000;
    const last = first + visibleRowCount(vh); // 11 rows intersect the viewport (endIndex is inclusive)
    const plain = defaultRangeExtractor({
      startIndex: first,
      endIndex: last,
      overscan: OVERSCAN_ROWS,
      count: 100_000,
    });
    expect(plain.length).toBe(visibleRowCount(vh) + 1 + DOM_ROW_MARGIN); // one over
    const capped = extractRowIndexes({ startIndex: first, endIndex: last, count: 100_000 });
    expect(capped.length).toBeLessThanOrEqual(visibleRowCount(vh) + DOM_ROW_MARGIN);
    expect(capped[0]).toBe(first - OVERSCAN_ROWS);
    expect(capped).toContain(last);
  });
});

describe("extractRowIndexes", () => {
  test("contiguous, clamped to [0, count), includes the visible rows", () => {
    const idx = extractRowIndexes({ startIndex: 3, endIndex: 12, count: 15 });
    expect(idx).toEqual(Array.from({ length: 15 }, (_, i) => i));
    expect(extractRowIndexes({ startIndex: 0, endIndex: 0, count: 0 })).toEqual([]);
  });
  test("agrees with windowRows for the same visible range", () => {
    const vh = 480;
    for (const scrollTop of [0, 18, 5000 * H + 11, 99_000 * H]) {
      const w = windowRows({ scrollTop, viewportHeight: vh, total: 100_000 });
      const top = Math.min(scrollTop, 100_000 * H - vh);
      const first = Math.floor(top / H);
      const last = Math.ceil((top + vh) / H) - 1;
      const idx = extractRowIndexes({ startIndex: first, endIndex: last, count: 100_000 });
      expect(idx[0]).toBe(w.start);
      expect(idx.at(-1)).toBe(w.end - 1);
    }
  });
});

describe("requestRangeFor", () => {
  test("[first, last + 1) of the rendered rows, clamped to total", () => {
    expect(requestRangeFor([40, 41, 42], 100)).toEqual([40, 43]);
    expect(requestRangeFor([98, 99, 100], 100)).toEqual([98, 100]);
    expect(requestRangeFor([], 100)).toBeNull();
    expect(requestRangeFor([5], 0)).toBeNull();
  });
});

// --- settle decision ------------------------------------------------------------------

const loaded = (n: number): RowState => ({ state: "loaded", row: { a: String(n) } });
const pending: RowState = { state: "pending" };
const failed: RowState = { state: "failed", error: new Error("x") };

function ref(status: RefDatasetState["status"]): RefDatasetState {
  return {
    kind: "ref",
    status,
    columns: cols,
    total: status === "empty" ? 0 : 1000,
    sort: [],
    setSort() {},
    getRow: () => pending,
    ensureRange() {},
    retry() {},
  };
}

describe("decideSettle", () => {
  test("undefined data is unusable: error", () => {
    expect(decideSettle(undefined)).toBe("error");
  });
  test("inline", () => {
    const base: Omit<InlineDatasetState, "status"> = {
      kind: "inline",
      columns: cols,
      rows: [],
      total: 0,
      sort: [],
      setSort() {},
    };
    expect(decideSettle({ ...base, status: "empty" })).toBe("empty");
    expect(decideSettle({ ...base, status: "ready", rows: [{ a: "x" }], total: 1 })).toBe(
      "success",
    );
  });
  test("print", () => {
    const base: Omit<PrintDatasetState, "status"> = {
      kind: "print",
      columns: cols,
      rows: [],
      total: 0,
      omitted: 0,
      complete: true,
    };
    expect(decideSettle({ ...base, status: "loading" })).toBeUndefined();
    expect(decideSettle({ ...base, status: "error" })).toBe("error");
    expect(decideSettle({ ...base, status: "empty" })).toBe("empty");
    expect(decideSettle({ ...base, status: "ready", rows: [{ a: "x" }], total: 1 })).toBe(
      "success",
    );
    // maxRows: 0 gives rows = [] and omitted = total: still a table, not "empty"
    expect(decideSettle({ ...base, status: "ready", total: 1000, omitted: 1000 })).toBe("success");
    expect(decideSettle({ ...base, status: "ready", total: 0 })).toBe("empty");
  });
  test("ref: loading is not settled; error and empty are", () => {
    expect(decideSettle(ref("loading"), [])).toBeUndefined();
    expect(decideSettle(ref("error"), [])).toBe("error");
    expect(decideSettle(ref("empty"), [])).toBe("empty");
  });
  test("ref ready: the rows of the range rendered now decide", () => {
    expect(decideSettle(ref("ready"), undefined)).toBeUndefined(); // nothing asked yet
    expect(decideSettle(ref("ready"), [])).toBeUndefined();
    expect(decideSettle(ref("ready"), [loaded(0), pending])).toBeUndefined();
    expect(decideSettle(ref("ready"), [loaded(0), loaded(1)])).toBe("success");
    expect(decideSettle(ref("ready"), [loaded(0), failed])).toBe("error");
    expect(decideSettle(ref("ready"), [failed, pending])).toBeUndefined();
  });
});

describe("settleResetKey", () => {
  const base = {
    dataset: "orders",
    sort: [{ field: "a", dir: "asc" }] as SortSpec[],
    mode: "dashboard",
    target: "screen",
    tier: "wide",
    kind: "ref",
    status: "ready",
    view: "rows" as const,
  };
  test("same value inputs give the same key, even for a new sort array", () => {
    expect(settleResetKey(base)).toBe(
      settleResetKey({ ...base, sort: [{ field: "a", dir: "asc" }] }),
    );
  });
  test("each value input changes the key", () => {
    const k = settleResetKey(base);
    for (const change of [
      { dataset: "other" },
      { sort: [{ field: "a", dir: "desc" }] as SortSpec[] },
      { mode: "report" },
      { target: "print" },
      { tier: "narrow" },
      { kind: "print" },
      { status: "loading" },
      { view: "cards" as const },
    ]) {
      expect(settleResetKey({ ...base, ...change })).not.toBe(k);
    }
  });
});

describe("one displayed state for body and settle (review fix 1)", () => {
  const inlineBase: Omit<InlineDatasetState, "status"> = {
    kind: "inline",
    columns: cols,
    rows: [],
    total: 0,
    sort: [],
    setSort() {},
  };
  const printBase: Omit<PrintDatasetState, "status"> = {
    kind: "print",
    columns: cols,
    rows: [],
    total: 0,
    omitted: 0,
    complete: true,
  };
  const loadedRows = Array.from({ length: 5 }, (_, i) => loaded(i));

  test("empty message shown <=> settled empty", () => {
    const cases: [string, Parameters<typeof displayState>[0]][] = [
      ["ref ready, total 0", { ...ref("ready"), total: 0 }],
      ["ref ready, total unknown", { ...ref("ready"), total: undefined }],
      ["ref empty", ref("empty")],
      ["inline ready, no rows", { ...inlineBase, status: "ready" }],
      ["inline empty", { ...inlineBase, status: "empty" }],
      ["print ready, no rows, nothing omitted, total 0", { ...printBase, status: "ready" }],
      ["print empty", { ...printBase, status: "empty" }],
    ];
    for (const [name, data] of cases) {
      expect([name, displayState(data), decideSettle(data, loadedRows)]).toEqual([
        name,
        "empty",
        "empty",
      ]);
    }
  });
  test("a table shown (rows, the omitted line or the snapshot note) <=> settled success", () => {
    const cases: [string, Parameters<typeof displayState>[0]][] = [
      ["inline rows", { ...inlineBase, status: "ready", rows: [{ a: "x" }], total: 1 }],
      ["print rows", { ...printBase, status: "ready", rows: [{ a: "x" }], total: 1 }],
      ["print maxRows 0", { ...printBase, status: "ready", total: 1000, omitted: 1000 }],
      [
        "print snapshot without rows",
        { ...printBase, status: "ready", total: 40, complete: false },
      ],
      ["print ready, rows missing but total > 0", { ...printBase, status: "ready", total: 3 }],
      ["ref ready", ref("ready")],
    ];
    for (const [name, data] of cases) {
      expect([name, displayState(data), decideSettle(data, loadedRows)]).toEqual([
        name,
        "table",
        "success",
      ]);
    }
  });
  test("loading and error", () => {
    expect(displayState(ref("loading"))).toBe("loading");
    expect(displayState({ ...printBase, status: "loading" })).toBe("loading");
    expect(displayState({ ...printBase, status: "error" })).toBe("error");
    expect(displayState(undefined)).toBe("error");
    // a complete print waits for its rows (the skeleton is on screen)
    expect(decideSettle({ ...printBase, status: "loading" })).toBeUndefined();
  });
  test("a Ctrl+P snapshot that is still loading shows the not-loaded note and settles (nothing more will arrive)", () => {
    const snapshot: PrintDatasetState = { ...printBase, status: "loading", complete: false };
    expect(displayState(snapshot)).toBe("loading"); // print-table.tsx shows printNotLoaded for it
    expect(decideSettle(snapshot)).toBe("success");
  });
});

/**
 * What TableRoot does on each effect run, as a pure sequence: latch (final until the reset key changes),
 * report the latched status every time, mirror it in the attribute (never removed while latched).
 */
function simulate(steps: (SettleStatus | undefined)[]) {
  let latched: SettleStatus | undefined;
  const reports: SettleStatus[] = [];
  const attribute: (SettleStatus | null)[] = [];
  for (const next of steps) {
    latched = nextLatch(latched, next);
    if (latched === undefined) {
      attribute.push(null);
      continue;
    }
    reports.push(latched);
    attribute.push(latched);
  }
  return { reports, attribute };
}

describe("settle latch: final until the reset key changes", () => {
  test("the first final status is latched; undefined keeps waiting", () => {
    expect(nextLatch(undefined, undefined)).toBeUndefined();
    expect(nextLatch(undefined, "success")).toBe("success");
    expect(nextLatch(undefined, "error")).toBe("error");
    expect(nextLatch("success", "error")).toBe("success");
    expect(nextLatch("error", "success")).toBe("error");
    expect(nextLatch("empty", "success")).toBe("empty");
  });
  test("SEQUENCE error, then scroll: stays error, is reported every time, the attribute stays", () => {
    const failedRange = decideSettle(ref("ready"), [loaded(0), failed]);
    const scrolledPending = decideSettle(ref("ready"), [pending, pending]);
    const scrolledLoaded = decideSettle(ref("ready"), [loaded(900), loaded(901)]);
    expect([failedRange, scrolledPending, scrolledLoaded]).toEqual(["error", undefined, "success"]);
    const { reports, attribute } = simulate([failedRange, scrolledPending, scrolledLoaded]);
    expect(reports).toEqual(["error", "error", "error"]);
    expect(attribute).toEqual(["error", "error", "error"]);
  });
  test("SEQUENCE error, then retry (rows pending, then loaded): stays error, attribute present throughout", () => {
    const steps = [
      decideSettle(ref("ready"), [loaded(0), failed]),
      decideSettle(ref("ready"), [loaded(0), pending]), // retry() called, row pending
      decideSettle(ref("ready"), [loaded(0), loaded(1)]), // recovered
    ];
    const { reports, attribute } = simulate(steps);
    expect(reports).toEqual(["error", "error", "error"]);
    expect(attribute).toEqual(["error", "error", "error"]);
  });
  test("SEQUENCE success, then eviction after a far scroll: success stays and is reported", () => {
    const { reports, attribute } = simulate([
      decideSettle(ref("ready"), [loaded(0), loaded(1)]),
      decideSettle(ref("ready"), [pending, pending]),
      decideSettle(ref("ready"), [loaded(500), failed]),
    ]);
    expect(reports).toEqual(["success", "success", "success"]);
    expect(attribute).toEqual(["success", "success", "success"]);
  });
  test("before anything is latched, the CURRENT range decides", () => {
    expect(decideSettle(ref("ready"), [loaded(500), loaded(501)])).toBe("success");
    expect(decideSettle(ref("ready"), [loaded(500), pending])).toBeUndefined();
  });
});

describe("no virtual items (measured scroll size 0)", () => {
  const getRow = (i: number): RowState => (i < 100 ? loaded(i) : pending);
  test("initialRange: the rows requested while loading", () => {
    expect(initialRange(undefined)).toEqual([0, 20]);
    expect(initialRange(100_000)).toEqual([0, 20]);
    expect(initialRange(5)).toEqual([0, 5]);
  });
  test("ready with total > 0 and no rendered range still settles, from the initially requested rows", () => {
    const rows = rowsToJudge(undefined, 100_000, getRow);
    expect(rows).toHaveLength(20);
    expect(decideSettle(ref("ready"), rows)).toBe("success");
    expect(simulate([decideSettle(ref("ready"), rows)]).reports).toEqual(["success"]);
  });
  test("pending initial rows keep waiting, failed ones settle as error, a short table judges only its rows", () => {
    expect(
      decideSettle(
        ref("ready"),
        rowsToJudge(undefined, 100_000, () => pending),
      ),
    ).toBeUndefined();
    expect(
      decideSettle(
        ref("ready"),
        rowsToJudge(undefined, 100_000, (i) => (i === 3 ? failed : loaded(i))),
      ),
    ).toBe("error");
    expect(rowsToJudge(undefined, 3, loaded)).toHaveLength(3);
  });
  test("a rendered range takes over from the fallback", () => {
    expect(rowsToJudge([40, 43], 100_000, (i) => (i === 41 ? pending : loaded(i)))).toHaveLength(3);
    expect(
      decideSettle(
        ref("ready"),
        rowsToJudge([40, 43], 100_000, (i) => (i === 41 ? pending : loaded(i))),
      ),
    ).toBeUndefined();
  });
});

describe("awaitsScrollElement (host scroll container not attached yet)", () => {
  test("narrow + null + virtual rows waits; undefined means no host scroller (the block scrolls itself)", () => {
    expect(awaitsScrollElement("narrow", null, "ref", 10)).toBe(true);
    expect(awaitsScrollElement("narrow", null, "inline", 201)).toBe(true);
    expect(awaitsScrollElement("narrow", undefined, "ref", 10)).toBe(false);
    expect(awaitsScrollElement("narrow", {}, "ref", 10)).toBe(false);
  });
  test("plain inline rows and other tiers never wait", () => {
    expect(awaitsScrollElement("narrow", null, "inline", 12)).toBe(false);
    expect(awaitsScrollElement("wide", null, "ref", 1000)).toBe(false);
    expect(awaitsScrollElement("print", null, "ref", 1000)).toBe(false);
  });
});

describe("runsScrollElementGrace (the grace timer only matters on the narrow tier, on virtual rows that are shown)", () => {
  const el = {} as HTMLElement;
  const inlineBase: Omit<InlineDatasetState, "status" | "rows" | "total"> = {
    kind: "inline",
    columns: cols,
    sort: [],
    setSort() {},
  };
  const inline = (
    n: number,
    status: InlineDatasetState["status"] = "ready",
  ): InlineDatasetState => ({
    ...inlineBase,
    status,
    rows: Array.from({ length: n }, (_, i) => ({ a: String(i) })),
    total: n,
  });
  const printData: PrintDatasetState = {
    kind: "print",
    columns: cols,
    rows: [{ a: "x" }],
    total: 1,
    omitted: 0,
    complete: true,
    status: "ready",
  };
  const bigInline = inline(VIRTUALIZE_ABOVE_ROWS + 1);
  const bigRef = ref("ready");

  test("narrow + still null + not fallen back + virtual rows shown: the timer runs (inline and ref)", () => {
    expect(runsScrollElementGrace("narrow", null, false, bigInline)).toBe(true);
    expect(runsScrollElementGrace("narrow", null, false, bigRef)).toBe(true);
  });
  test("the timer never runs on medium, wide or print (they ignore the host scroller)", () => {
    for (const tier of ["medium", "wide", "print"])
      expect(runsScrollElementGrace(tier, null, false, bigRef)).toBe(false);
  });
  test("no timer for an attached element, an explicit undefined, or once fallen back", () => {
    expect(runsScrollElementGrace("narrow", el, false, bigRef)).toBe(false);
    expect(runsScrollElementGrace("narrow", undefined, false, bigRef)).toBe(false);
    expect(runsScrollElementGrace("narrow", null, true, bigRef)).toBe(false);
  });
  test("a plain (non-virtual) inline table never starts the timer", () => {
    expect(runsScrollElementGrace("narrow", null, false, inline(VIRTUALIZE_ABOVE_ROWS))).toBe(
      false,
    );
    expect(runsScrollElementGrace("narrow", null, false, inline(3))).toBe(false);
  });
  test("a table that is still loading, empty or in error never starts the timer", () => {
    expect(runsScrollElementGrace("narrow", null, false, ref("loading"))).toBe(false);
    expect(runsScrollElementGrace("narrow", null, false, ref("empty"))).toBe(false);
    expect(runsScrollElementGrace("narrow", null, false, ref("error"))).toBe(false);
    expect(runsScrollElementGrace("narrow", null, false, inline(0, "empty"))).toBe(false);
    expect(runsScrollElementGrace("narrow", null, false, undefined)).toBe(false);
  });
  test("print data never starts the timer", () => {
    expect(runsScrollElementGrace("narrow", null, false, printData)).toBe(false);
  });
  test("the timer starts exactly when the block would wait for the element (data arrives, or rows grow past the threshold)", () => {
    // loading -> ready: the timer starts only now
    expect(runsScrollElementGrace("narrow", null, false, ref("loading"))).toBe(false);
    expect(runsScrollElementGrace("narrow", null, false, ref("ready"))).toBe(true);
    // a small table that grows into a virtual one
    expect(runsScrollElementGrace("narrow", null, false, inline(10))).toBe(false);
    expect(runsScrollElementGrace("narrow", null, false, inline(VIRTUALIZE_ABOVE_ROWS + 1))).toBe(
      true,
    );
    // and it agrees with awaitsScrollElement whenever something is shown
    for (const data of [bigInline, inline(10), bigRef]) {
      const total = data.kind === "ref" ? (data.total ?? 0) : data.rows.length;
      expect(runsScrollElementGrace("narrow", null, false, data)).toBe(
        awaitsScrollElement("narrow", null, data.kind === "ref" ? "ref" : "inline", total),
      );
    }
  });
  test("a plain or loading table does not latch the fallback: the element that attaches by the time it turns virtual is used", () => {
    const fellBack = false; // the timer never ran, so nothing set it
    expect(runsScrollElementGrace("narrow", null, fellBack, inline(10))).toBe(false);
    expect(runsScrollElementGrace("narrow", null, fellBack, ref("loading"))).toBe(false);
    expect(effectiveScrollElement(el, fellBack)).toBe(el);
    expect(
      awaitsScrollElement("narrow", effectiveScrollElement(el, fellBack), "ref", 100_000),
    ).toBe(false);
  });
  test("wide first with a null ref, then a resize to narrow after the host attached: the element is used (no fallback was latched)", () => {
    expect(runsScrollElementGrace("wide", null, false, bigRef)).toBe(false);
    const fellBack = false; // nothing ever set it on wide
    expect(effectiveScrollElement(el, fellBack)).toBe(el);
    expect(
      awaitsScrollElement("narrow", effectiveScrollElement(el, fellBack), "ref", 100_000),
    ).toBe(false);
  });
  test("wide first with a null ref, then a resize to narrow while it is still null: the table waits and the grace starts then", () => {
    expect(awaitsScrollElement("narrow", effectiveScrollElement(null, false), "ref", 100_000)).toBe(
      true,
    );
    expect(runsScrollElementGrace("narrow", null, false, bigRef)).toBe(true);
  });
});

describe("effectiveScrollElement (a scroll container that never attaches)", () => {
  const el = {} as HTMLElement;
  test("null stays null during the grace, then falls back to scrolling inside the block (undefined)", () => {
    expect(effectiveScrollElement(null, false)).toBeNull();
    expect(effectiveScrollElement(null, true)).toBeUndefined();
  });
  test("before the fallback an attached element or an explicit undefined is never changed", () => {
    expect(effectiveScrollElement(el, false)).toBe(el);
    expect(effectiveScrollElement(undefined, false)).toBeUndefined();
  });
  test("the fallback is locked: an element that attaches after the grace keeps the inner scroller (no remount, no re-judging)", () => {
    expect(effectiveScrollElement(el, true)).toBeUndefined();
    expect(effectiveScrollElement(undefined, true)).toBeUndefined();
    expect(awaitsScrollElement("narrow", effectiveScrollElement(el, true), "inline", 501)).toBe(
      false,
    );
  });
  test("after the fallback the block no longer awaits the element", () => {
    expect(awaitsScrollElement("narrow", effectiveScrollElement(null, true), "inline", 501)).toBe(
      false,
    );
    expect(awaitsScrollElement("narrow", effectiveScrollElement(null, false), "inline", 501)).toBe(
      true,
    );
  });
});

describe("the height limit of the card list", () => {
  // A card slot is `columns × 36 + 26` px (one line per column, padding, border, gap).
  test.each([
    [1, 129_032], // 62px a card: 7,999,984px; one more row is 8,000,046px
    [5, 38_834], // 206px: 7,999,804px; 8,000,010px
    [20, 10_723], // 746px: 7,999,358px; 8,000,104px
  ])("%p columns: cards up to %p rows, the row view above", (columns, rows) => {
    expect(cardListFits(rows, columns)).toBe(true);
    expect(cardListFits(rows + 1, columns)).toBe(false);
  });

  test("no rows, or a total that is not known yet, fit", () => {
    expect(cardListFits(0, 5)).toBe(true);
    expect(cardListFits(undefined, 5)).toBe(true);
  });
});

describe("knownRowCount", () => {
  const seen = knownRowCount(undefined, "orders", 100_000);

  test("while a new sort loads, the last count of the same dataset stands in", () => {
    expect(knownRowCount(seen, "orders", undefined)).toEqual({
      dataset: "orders",
      count: 100_000,
    });
  });

  test("a new dataset does not take over the count of the previous one", () => {
    expect(knownRowCount(seen, "returns", undefined)).toEqual({
      dataset: "returns",
      count: undefined,
    });
  });

  test("a count that has arrived replaces the last one", () => {
    expect(knownRowCount(seen, "orders", 3)).toEqual({ dataset: "orders", count: 3 });
  });
});
