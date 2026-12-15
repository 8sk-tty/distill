// R4: the one owner of a table's effective sort (T1.4; group prefix and transform tail from M3).
import { sanitizeTableSort } from "@8sk-tty/distill-schema";
import type { ResolveEffectiveSort } from "../internal/contracts.ts";
import type { SortSpec } from "../types.ts";

const nonEmpty = (a: readonly string[] | undefined): a is readonly string[] =>
  a !== undefined && a.length > 0;

export const resolveEffectiveSort: ResolveEffectiveSort = (
  block,
  columns,
  stateSort,
  datasetType = "inline",
) => {
  if (block.type !== "table") return { prefix: [], user: [] };
  const keys = columns.map((c) => c.key);
  const props = block.props;
  // `transform` is read by inline datasets only (a ref / url block ignores it): its `pick` and
  // `sort` count for an inline table and for nobody else.
  const transform = datasetType === "inline" ? block.transform : undefined;
  // Displayed columns, the same rule as the schema parser (parse.ts, table case): the base is a
  // non-empty `transform.pick`, else every dataset column; `props.columns` picks from the base
  // (a key outside it is dropped); with nothing left of it, the base is displayed.
  const base = nonEmpty(transform?.pick) ? transform.pick : keys;
  const shown = new Set(base);
  // A url dataset declares no columns (`keys` is empty): `props.columns` is taken as given.
  const wanted = props?.columns ?? [];
  const kept = datasetType === "url" ? wanted : wanted.filter((c) => shown.has(c));
  const displayed = nonEmpty(kept) ? kept : base;
  const user = sanitizeTableSort(
    displayed,
    stateSort ?? props?.defaultSort ?? transform?.sort ?? [],
  ).sort;
  // The group field is checked against the dataset's columns: it may be a column that is not shown.
  const group = props?.groupBy;
  // A sort on the group column itself decides the group's direction (the user's first field only),
  // so a header click on it is not overruled by the prefix.
  const groupDir =
    group !== undefined && user[0]?.field === group.field ? user[0].dir : (group?.dir ?? "asc");
  const prefix: SortSpec[] =
    group !== undefined && keys.includes(group.field)
      ? [{ field: group.field, dir: groupDir }]
      : [];
  return { prefix, user };
};

/**
 * The order the rows are sorted in: the group prefix, then the user part without a field the
 * prefix already has. `user` stays whole in `data.sort` (the header arrow and the next click read
 * it); only this join drops the duplicate. Whoever applies `DataRequest.sortPrefix` uses it.
 */
export function joinEffectiveSort(
  prefix: readonly SortSpec[] | undefined,
  user: readonly SortSpec[],
): SortSpec[] {
  if (prefix === undefined || prefix.length === 0) return [...user];
  const taken = new Set(prefix.map((s) => s.field));
  return [...prefix, ...user.filter((s) => !taken.has(s.field))];
}
