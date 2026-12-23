// `initialData` (design v1/m5.md 3.5): rows the host prefetched for screen queries. Parsed once per
// store; an entry is matched by `queryKey` and used at most once.
import { queryKey } from "@8sk-tty/distill-schema/internal";
import type { InitialData, ResolverResult } from "../types.ts";

export interface Seed {
  /** Index in `initialData`, for the diagnostic path. */
  index: number;
  result: ResolverResult;
  used: boolean;
}

export interface Seeds {
  byKey: Map<string, Seed>;
  /** Items that cannot be used at all: what is wrong with each. */
  invalid: { index: number; reason: string }[];
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isCount = (v: unknown, min: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min;

/** The key and the checked result of one item, or what is wrong with it. */
function parseItem(item: unknown): { key: string; result: ResolverResult } | string {
  if (!isObject(item) || !isObject(item["query"]) || !isObject(item["result"]))
    return "it is not { query, result }";
  const query = item["query"];
  const { sourceKey, page, pageSize, sort, filters } = query;
  if (typeof sourceKey !== "string" || !isCount(page, 0) || !isCount(pageSize, 1))
    return "its query needs sourceKey, page and pageSize";
  const { rows, total } = item["result"];
  if (!Array.isArray(rows) || !isCount(total, 0)) return "its result needs rows and total";
  const expected = Math.max(0, Math.min(pageSize, total - page * pageSize));
  const kept: unknown[] = rows.slice(0, pageSize);
  if (kept.length < expected || !kept.every(isObject))
    return `its result needs ${expected} rows (plain objects) for this page`;
  const key = queryKey({ sourceKey, page, pageSize, sort, filters } as Parameters<
    typeof queryKey
  >[0]);
  return { key, result: { rows: kept as ResolverResult["rows"], total } };
}

/** Never throws: the items come from the host's server code. The first of two equal queries wins. */
export function parseInitialData(initialData: InitialData | undefined): Seeds {
  const seeds: Seeds = { byKey: new Map(), invalid: [] };
  if (!Array.isArray(initialData)) return seeds;
  initialData.forEach((item, index) => {
    let parsed: ReturnType<typeof parseItem>;
    try {
      parsed = parseItem(item);
    } catch {
      parsed = "its query could not be read";
    }
    if (typeof parsed === "string") seeds.invalid.push({ index, reason: parsed });
    else if (!seeds.byKey.has(parsed.key))
      seeds.byKey.set(parsed.key, { index, result: parsed.result, used: false });
  });
  return seeds;
}

/** `initial_data_unused` is for developers only (the literal is what bundlers replace). */
export function isProduction(): boolean {
  try {
    return process.env.NODE_ENV === "production";
  } catch {
    return false; // no `process` and nothing replaced the expression
  }
}
