// R4: the one owner of a table's effective sort (T1.4; group prefix and transform tail from M3).
import type { Block } from "./blocks/schemas.ts";
import { sanitizeTableSort, type SortSpec } from "./sort.ts";

const nonEmpty = (a: readonly string[] | undefined): a is readonly string[] =>
  a !== undefined && a.length > 0;

export function resolveEffectiveSort(
  block: Block,
  columns: readonly { key: string }[],
  stateSort: readonly SortSpec[] | undefined,
  datasetType: "inline" | "ref" | "url" = "inline",
): { prefix: SortSpec[]; user: SortSpec[] } {
  if (block.type !== "table") return { prefix: [], user: [] };
  const keys = columns.map((c) => c.key);
  const props = block.props;
  // `transform` is read by inline datasets only (a ref / url block ignores it): its `pick` and
  // `sort` count for an inline table and for nobody else.
  const transform = datasetType === "inline" ? block.transform : undefined;
  // Sortable columns, the same rule as the schema parser (parse.ts, table case) and what
  // `displayedColumns` (blocks/table/logic.ts) shows: the base is a non-empty `transform.pick`, else
  // every dataset column; `props.columns` picks from the base and the sparkline keys (a key outside
  // them is dropped); with nothing left of it, the base without the sparklines' source columns is
  // displayed. A sparkline column itself is never sorted. One exception: `transform.sort` orders the
  // rows by a hidden sparkline source too (there is no header for it), only `defaultSort` and the
  // user's sort drop it.
  const base = nonEmpty(transform?.pick) ? transform.pick : keys;
  const shown = new Set(base);
  // A sparkline whose key is a column of the data is not drawn.
  const figures = (props?.sparklines ?? []).filter((s) => !shown.has(s.key));
  const figureKeys = new Set(figures.map((s) => s.key));
  const sources = new Set(figures.flatMap((s) => s.columns));
  // A url dataset declares no columns (`keys` is empty): `props.columns` is taken as given.
  const wanted = props?.columns ?? [];
  const kept =
    datasetType === "url" ? wanted : wanted.filter((c) => shown.has(c) || figureKeys.has(c));
  const sortable = nonEmpty(kept)
    ? kept.filter((c) => !figureKeys.has(c))
    : base.filter((c) => !sources.has(c));
  // A state sort that is not a list counts as not given.
  const chosen = Array.isArray(stateSort) ? stateSort : props?.defaultSort;
  // The store re-sorts by the user part: a source dropped here would give the next key priority.
  const user =
    chosen !== undefined
      ? sanitizeTableSort(sortable, chosen).sort
      : sanitizeTableSort([...sortable, ...sources], transform?.sort ?? []).sort;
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
}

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
