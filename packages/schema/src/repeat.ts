// Which replicas a `repeat` has and what each one asks for (m6.md §3.2). The Renderer, the slides
// planner, print and `getInitialQueries` all take it from here: none of them computes it again.
// What a replica asks of its dataset is `blockFilters` (block-request.ts) with the replica given.
import type { Block, RepeatBlock } from "./blocks/schemas.ts";
import { type Dataset, distinctValues, holdsAllRows, scanDistinct } from "./dataset.ts";
import type { ResolvedFilter } from "./query.ts";

/** `repeat.props.max` when it is not written. */
export const DEFAULT_REPEAT_MAX = 24;

/** The value of the `by` column that a replica stands for, as the column types it. */
export type RepeatValue = string | number | boolean;

/**
 * The address of one replica. `n` counts from 1 in value order. State is looked up by the pair
 * (`repeatId`, `n`), never by a joined string: an id may hold any character.
 */
export type ReplicaAddress = { repeatId: string; n: number; value: RepeatValue };

export type RepeatReplica = ReplicaAddress & {
  /** A paged `ref` replica only: the filter its query adds. The others use `replicaRows`. */
  filter?: ResolvedFilter;
};

export type RepeatExpansion =
  /**
   * A url or `paging: "none"` dataset without `values` whose rows have not arrived: the replicas are
   * not known yet.
   */
  "pending" | { replicas: RepeatReplica[]; omitted: number };

/** Own property `key` of a row or of a host's object. */
const own = (object: object, key: string): unknown =>
  Object.hasOwn(object, key) ? (object as Record<string, unknown>)[key] : undefined;

/**
 * The replicas of `repeat` and how many values `max` left out. `rows` are all the rows of the
 * dataset, before any filter: an inline dataset has its own, a url or `paging: "none"` one passes them
 * when they have arrived. They are read only when `values` is not written: the inline rows once per column (see
 * `distinctValues`), rows handed in every time, as the host may reuse and change that array.
 */
export function expandRepeat(
  repeat: RepeatBlock,
  dataset: Dataset,
  rows?: readonly Record<string, unknown>[],
): RepeatExpansion {
  const { by, values, max = DEFAULT_REPEAT_MAX } = repeat.props;
  let all: readonly RepeatValue[];
  if (values !== undefined) all = values;
  else {
    const given = rows ?? (dataset.type === "inline" ? dataset.rows : undefined);
    if (given === undefined && holdsAllRows(dataset)) return "pending";
    // A paged ref dataset without `values` is `repeat_invalid` and is never drawn: no replicas.
    const type = dataset.columns.find((c) => c.key === by)?.type;
    const read =
      dataset.type === "inline" && given === dataset.rows ? distinctValues : scanDistinct;
    all = type === undefined ? [] : (read(given ?? [], by, type) as readonly RepeatValue[]);
  }
  const replicas = all.slice(0, max).map((value, i): RepeatReplica => {
    const replica: RepeatReplica = { repeatId: repeat.id, n: i + 1, value };
    // A boolean `by` of a paged ref dataset is `repeat_invalid`.
    if (!holdsAllRows(dataset) && typeof value !== "boolean")
      replica.filter = {
        id: `repeat:${repeat.id}`,
        type: "select",
        conditions: [{ field: by, op: "eq", value }],
      };
    return replica;
  });
  return { replicas, omitted: all.length - replicas.length };
}

/** The rows a replica is drawn from, when the dataset holds all its rows. */
export function replicaRows<R extends Record<string, unknown>>(
  rows: readonly R[],
  by: string,
  value: RepeatValue,
): R[] {
  return rows.filter((row) => own(row, by) === value);
}

/**
 * `replicaRows` for every replica of one repeat, with the rows read once. Good for as long as `rows`
 * is not changed.
 */
export function groupReplicaRows<R extends Record<string, unknown>>(
  rows: readonly R[],
  by: string,
): (value: RepeatValue) => R[] {
  const groups = new Map<unknown, R[]>();
  for (const row of rows) {
    const value = own(row, by);
    const group = groups.get(value);
    if (group) group.push(row);
    // NaN equals nothing in `replicaRows`, so it has no group.
    else if (!Number.isNaN(value)) groups.set(value, [row]);
  }
  return (value) => groups.get(value) ?? [];
}

/**
 * The block every replica draws: the template on the repeat's dataset. Its id is the template's,
 * which all replicas share: state is kept by `ReplicaAddress`, not by it.
 */
export function replicaBlock(repeat: RepeatBlock): Block {
  return { ...repeat.props.template, dataset: repeat.dataset } as Block;
}

const isObject = (value: unknown): value is object =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * `byRepeat[repeatId][String(n)]` of a host's `state.repeat`: own properties only, and nothing for
 * what is not there or is not an object. Entries for unknown ids or other `n` are never read.
 */
export function replicaState<T extends object>(
  byRepeat: Record<string, Record<string, T>> | undefined,
  { repeatId, n }: Pick<ReplicaAddress, "repeatId" | "n">,
): T | undefined {
  try {
    if (!isObject(byRepeat)) return undefined;
    const replicas = own(byRepeat, repeatId);
    if (!isObject(replicas)) return undefined;
    const state = own(replicas, String(n));
    return isObject(state) ? (state as T) : undefined;
  } catch {
    return undefined; // a getter or proxy of the host that throws
  }
}
