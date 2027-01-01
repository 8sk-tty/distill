// How much a document draws: what the recommended sizes are compared with, and what the renderer
// decides the entrance animation by (m10-rc8.md 3 and 4.2).
import type { Block, RepeatTemplate, TableBlock } from "./blocks/schemas.ts";
import { makeMatcher, type CompareOp } from "./compare.ts";
import type { Dataset, Row } from "./dataset.ts";
import { repeatMax, type DistillLimits } from "./limits.ts";
import { MAX_PLAIN_TABLE_ROWS } from "./page-size.ts";
import type { BlockNode, ParsedDocument } from "./parse.ts";
import { expandRepeat, groupReplicaRows, type RepeatValue } from "./repeat.ts";
import type { Transform } from "./transform.ts";

/**
 * The sizes Distill is built and checked for. Past one of them a document is still drawn, with a
 * warning that it may be slow. Each was measured alone; they may change in any release.
 */
export const RECOMMENDED = Object.freeze({
  charts: 30,
  chartPoints: 5_000,
  tableCells: 20_000,
  blocks: 500,
  dataCells: 1_000_000,
});

/** The block itself, or what a repeat draws in each replica. */
export const drawnBlock = (block: Block): Block | RepeatTemplate =>
  block.type === "repeat" ? block.props.template : block;

/**
 * The cells of one row on screen: the columns drawn (no `columns`, or none that exists, draws those a
 * non-empty `transform.pick` leaves, else all) and the sparklines.
 */
function screenCellsPerRow(
  table: Pick<TableBlock, "props" | "transform">,
  dataset: Dataset,
): number {
  const { columns, sparklines } = table.props ?? {};
  return (
    (columns?.length || table.transform?.pick?.length || dataset.columns.length) +
    (sparklines?.length ?? 0)
  );
}

/** The cells of one row at most: those on screen, and what an expanded row adds on paper. */
export function cellsPerRow(
  table: Pick<TableBlock, "props" | "transform">,
  dataset: Dataset,
): number {
  const rowDetail = table.props?.rowDetail;
  return (
    screenCellsPerRow(table, dataset) +
    (rowDetail?.print === "expanded" ? rowDetail.columns.length : 0)
  );
}

/** The points a chart makes of `rows` rows: one for each series, and for a pie or donut one a row. */
export function chartPoints(
  rows: number,
  { chartType, series }: { chartType: string; series: readonly unknown[] },
): number {
  return rows * (chartType === "pie" || chartType === "donut" ? 1 : series.length);
}

/** What a document draws after the limits, without what a reader's filters take away. */
export interface DocumentSize {
  /** Charts, with each replica of a repeat of charts. */
  charts: number;
  /** The points of the charts whose rows are in the document; at most `maxPointsPerChart` for each. */
  points: number;
  /** The charts, replicas included, whose rows are not in the document (`url` and `ref`). */
  unknownCharts: number;
  /** The cells of the tables as they are on screen, header rows included; without markdown tables. */
  tableCells: number;
}

/** The steps of work (a row read for one condition) spent on counting the rows left by filters. */
const WORK_MAX = 1_000_000;

type Rows = readonly Row[];

/**
 * Counts the rows a block draws, each (rows, filter) once. Past `WORK_MAX` steps it answers with the
 * rows there are before the filter, and with all rows for each replica: never fewer than are drawn.
 */
function rowCounter() {
  let work = WORK_MAX;
  const counted = new Map<Rows, Map<string, number>>();
  const grouped = new Map<Rows, Map<string, (value: RepeatValue) => Rows>>();

  /** For one block: its filter is prepared once, however many replicas it is counted for. */
  const counterOf = (dataset: Dataset, transform: Transform | undefined) => {
    const most = transform?.limit ?? Infinity;
    const filter = transform?.filter ?? [];
    if (filter.length === 0) return (rows: Rows) => Math.min(rows.length, most);
    const key = JSON.stringify(filter);
    const conditions = filter.map(({ field, op, value }) => ({
      field,
      contains: op === "contains",
      match: makeMatcher(
        op as CompareOp,
        dataset.columns.find((c) => c.key === field)?.type ?? "string",
        value,
      ),
    }));
    const matches = (row: Row) =>
      conditions.every(({ field, contains, match }) => {
        const cell = row[field];
        // Looking through a text takes longer the longer it is: one more step for each 32 characters.
        work -= 1 + (contains && typeof cell === "string" ? cell.length >> 5 : 0);
        return match(cell);
      });
    const count = (rows: Rows) => {
      let left = 0;
      for (const row of rows) {
        if (work <= 0) return rows.length;
        if (matches(row)) left++;
      }
      return left;
    };
    return (rows: Rows) => {
      let byFilter = counted.get(rows);
      if (!byFilter) counted.set(rows, (byFilter = new Map()));
      let left = byFilter.get(key);
      if (left === undefined) byFilter.set(key, (left = count(rows)));
      return Math.min(left, most);
    };
  };

  const replicasOf = (rows: Rows, by: string) => {
    let byColumn = grouped.get(rows);
    if (!byColumn) grouped.set(rows, (byColumn = new Map()));
    let group = byColumn.get(by);
    if (!group) {
      group = work >= rows.length ? groupReplicaRows(rows, by) : () => rows;
      work -= rows.length;
      byColumn.set(by, group);
    }
    return group;
  };
  return { counterOf, replicasOf };
}

function measure(
  { root, datasets }: Pick<ParsedDocument, "root" | "datasets">,
  limits: DistillLimits,
): DocumentSize {
  const size: DocumentSize = { charts: 0, points: 0, unknownCharts: 0, tableCells: 0 };
  const { counterOf, replicasOf } = rowCounter();

  /** `each`: the rows of every copy of the block that is drawn, or how many copies while unknown. */
  const add = (
    drawn: Block | RepeatTemplate,
    dataset: Dataset | undefined,
    each: readonly Rows[] | number,
  ) => {
    const copies = typeof each === "number" ? each : each.length;
    if (drawn.type === "chart") {
      size.charts += copies;
      if (typeof each === "number" || dataset === undefined) {
        size.unknownCharts += copies;
        return;
      }
      const count = counterOf(dataset, drawn.transform);
      for (const rows of each)
        size.points += Math.min(chartPoints(count(rows), drawn.props), limits.maxPointsPerChart);
    } else if (drawn.type === "table" && dataset !== undefined) {
      const columns = screenCellsPerRow(drawn, dataset);
      const onScreen = (rows: number) => columns * (1 + Math.min(rows, MAX_PLAIN_TABLE_ROWS));
      if (typeof each === "number")
        size.tableCells += copies * onScreen(drawn.transform?.limit ?? Infinity);
      else {
        const count = counterOf(dataset, drawn.transform);
        for (const rows of each) size.tableCells += onScreen(count(rows));
      }
    }
  };

  const visit = (node: BlockNode) => {
    if (node.status !== "ok") return;
    const { block } = node;
    const drawn = drawnBlock(block);
    if (drawn.type === "chart" || drawn.type === "table") {
      const name = block.dataset;
      const entry =
        name !== undefined && Object.hasOwn(datasets, name) ? datasets[name] : undefined;
      const dataset = entry?.status === "ok" ? entry.dataset : undefined;
      const rows = dataset?.type === "inline" ? dataset.rows : undefined;
      if (block.type !== "repeat") add(drawn, dataset, rows ? [rows] : 1);
      else {
        const most = repeatMax(block.props.max, limits);
        const expanded = dataset ? expandRepeat(block, dataset) : "pending";
        const replicas = expanded === "pending" ? [] : expanded.replicas.slice(0, most);
        const of = rows && replicasOf(rows, block.props.by);
        if (of)
          add(
            drawn,
            dataset,
            replicas.map((r) => of(r.value)),
          );
        else add(drawn, dataset, expanded === "pending" ? most : replicas.length);
      }
    }
    for (const child of node.children) visit(child);
  };
  visit(root);
  return size;
}

const measured = new WeakMap<object, { size: DocumentSize; points: number; replicas: number }>();

/** The size of a parsed document, counted once for it: the parser's warnings and the renderer share it. */
export function documentSize(document: ParsedDocument, limits: DistillLimits): DocumentSize {
  const { maxPointsPerChart: points, maxRepeatInstances: replicas } = limits;
  const known = measured.get(document);
  if (known?.points === points && known.replicas === replicas) return known.size;
  const size = measure(document, limits);
  measured.set(document, { size, points, replicas });
  return size;
}
