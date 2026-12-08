import { describe, expect, test } from "bun:test";
import { defaultRangeExtractor } from "@tanstack/react-virtual";
import {
  ariaSortFor,
  decideSettle,
  displayedColumns,
  extractRowIndexes,
  nextSort,
  requestRangeFor,
  settleResetKey,
  shouldVirtualize,
  visibleRowCount,
  windowRows,
} from "../src/blocks/table/logic.ts";
import { DOM_ROW_MARGIN, OVERSCAN_ROWS, ROW_HEIGHT_PX, VIRTUALIZE_ABOVE_ROWS } from "../src/internal/constants.ts";
import type { Column, InlineDatasetState, PrintDatasetState, RefDatasetState, RowState, SortSpec } from "../src/types.ts";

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
    expect(windowRows({ scrollTop: 0, viewportHeight: vh, total: 0 })).toEqual({ start: 0, end: 0, paddingTop: 0, paddingBottom: 0 });
    expect(windowRows({ scrollTop: 500, viewportHeight: vh, total: 0 })).toEqual({ start: 0, end: 0, paddingTop: 0, paddingBottom: 0 });
    expect(windowRows({ scrollTop: 0, viewportHeight: 0, total: 50 })).toEqual({ start: 0, end: 0, paddingTop: 0, paddingBottom: 50 * H });
  });
  test("scrollTop beyond the end clamps to the last rows; negative clamps to 0", () => {
    const w = windowRows({ scrollTop: 10_000_000, viewportHeight: vh, total: 1000 });
    expect(w.end).toBe(1000);
    expect(w.paddingBottom).toBe(0);
    expect(w.end - w.start).toBeLessThanOrEqual(visibleRowCount(vh) + DOM_ROW_MARGIN);
    expect(windowRows({ scrollTop: -50, viewportHeight: vh, total: 1000 }).start).toBe(0);
  });
  test("few rows: everything is rendered", () => {
    expect(windowRows({ scrollTop: 0, viewportHeight: vh, total: 5 })).toEqual({ start: 0, end: 5, paddingTop: 0, paddingBottom: 0 });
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
      for (const scrollTop of [0, 1, 18, 36, 1000 * H, 1000 * H + 1, 1000 * H + 18, 1000 * H + 35, 55_555 * H + 7, (total - 1) * H]) {
        const w = windowRows({ scrollTop, viewportHeight, total });
        expect(w.end - w.start).toBeLessThanOrEqual(visibleRowCount(viewportHeight) + DOM_ROW_MARGIN);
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
    const plain = defaultRangeExtractor({ startIndex: first, endIndex: last, overscan: OVERSCAN_ROWS, count: 100_000 });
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
    const base: Omit<InlineDatasetState, "status"> = { kind: "inline", columns: cols, rows: [], total: 0, sort: [], setSort() {} };
    expect(decideSettle({ ...base, status: "empty" })).toBe("empty");
    expect(decideSettle({ ...base, status: "ready", rows: [{ a: "x" }], total: 1 })).toBe("success");
  });
  test("print", () => {
    const base: Omit<PrintDatasetState, "status"> = { kind: "print", columns: cols, rows: [], total: 0, omitted: 0, complete: true };
    expect(decideSettle({ ...base, status: "loading" })).toBeUndefined();
    expect(decideSettle({ ...base, status: "error" })).toBe("error");
    expect(decideSettle({ ...base, status: "empty" })).toBe("empty");
    expect(decideSettle({ ...base, status: "ready", rows: [{ a: "x" }], total: 1 })).toBe("success");
    // maxRows: 0 gives rows = [] and omitted = total: still a table, not "empty"
    expect(decideSettle({ ...base, status: "ready", total: 1000, omitted: 1000 })).toBe("success");
    expect(decideSettle({ ...base, status: "ready", total: 0 })).toBe("empty");
  });
  test("ref: loading is not settled; error and empty are", () => {
    expect(decideSettle(ref("loading"), [])).toBeUndefined();
    expect(decideSettle(ref("error"), [])).toBe("error");
    expect(decideSettle(ref("empty"), [])).toBe("empty");
  });
  test("ref ready: the first requested rows decide", () => {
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
  };
  test("same value inputs give the same key, even for a new sort array", () => {
    expect(settleResetKey(base)).toBe(settleResetKey({ ...base, sort: [{ field: "a", dir: "asc" }] }));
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
    ]) {
      expect(settleResetKey({ ...base, ...change })).not.toBe(k);
    }
  });
});
