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
  const transform = block.transform;
  // Displayed columns: `columns`, else `transform.pick`, else every column. Empty arrays do not count.
  const displayed = nonEmpty(props?.columns)
    ? props.columns
    : nonEmpty(transform?.pick)
      ? transform.pick
      : keys;
  // `transform` is read by inline datasets only (a ref / url block ignores it).
  const transformSort = datasetType === "inline" ? transform?.sort : undefined;
  const user = sanitizeTableSort(
    displayed,
    stateSort ?? props?.defaultSort ?? transformSort ?? [],
  ).sort;
  // The group field is checked against the dataset's columns: it may be a column that is not shown.
  const group = props?.groupBy;
  const prefix: SortSpec[] =
    group !== undefined && keys.includes(group.field)
      ? [{ field: group.field, dir: group.dir ?? "asc" }]
      : [];
  return { prefix, user };
};
