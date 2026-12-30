/**
 * Compares the numbers an insight states (`props.claims`) with the data (m6.md §3.3). Nothing is
 * changed: the result is diagnostics only.
 */
import type { Claim } from "./blocks/props.ts";
import { holdsAllRows, type Row } from "./dataset.ts";
import type { BlockNode, Diagnostic, DiagnosticPath, ParsedDocument } from "./parse.ts";

type DatasetRows = Readonly<Record<string, readonly Row[]>>;
type Problem = [code: Diagnostic["code"], message: string];

const cellOf = (row: Row, column: string) => (Object.hasOwn(row, column) ? row[column] : null);

/**
 * `|cell - value| <= tolerance`, with room for floating-point error: 1.1 and 1.0 are within 0.1.
 * The room is two rounding steps of the larger number, so that a real difference of a very large
 * decimal still shows. Safe integers subtract exactly, so they get no room.
 */
function within(cell: number, value: number, tolerance: number): boolean {
  const exact = Number.isSafeInteger(cell) && Number.isSafeInteger(value);
  const size = Math.max(Math.abs(cell), Math.abs(value), tolerance);
  return Math.abs(cell - value) <= tolerance + (exact ? 0 : 2 * Number.EPSILON * size);
}

/** The rows that hold the values of a `where`: how many, and the first of them. */
type Match = { count: number; row: Row };

/** One column, read once: its cells, and for each value the places of the rows that hold it. */
type Column = { cells: unknown[]; places: Map<unknown, number[]> };

type RowsEntry = { columns: Map<string, Column>; matches: Map<string, Match | undefined> };

/** What was read of each list of rows. It holds as long as nobody changes those rows in place. */
export interface RowIndex {
  get(rows: readonly Row[]): RowsEntry | undefined;
  set(rows: readonly Row[], entry: RowsEntry): unknown;
}

function entryOf(index: RowIndex, rows: readonly Row[]) {
  let entry = index.get(rows);
  if (!entry) index.set(rows, (entry = { columns: new Map(), matches: new Map() }));
  return entry;
}

function columnOf(index: RowIndex, rows: readonly Row[], name: string): Column {
  const { columns } = entryOf(index, rows);
  let column = columns.get(name);
  if (!column) {
    column = { cells: [], places: new Map() };
    for (const [place, row] of rows.entries()) {
      const cell = cellOf(row, name);
      column.cells.push(cell);
      const places = column.places.get(cell);
      if (places) places.push(place);
      else column.places.set(cell, [place]);
    }
    columns.set(name, column);
  }
  return column;
}

/** `find`, once for each `where` of some rows, however many claims share it. */
export function matchOf(
  index: RowIndex,
  rows: readonly Row[],
  where: readonly (readonly [string, unknown])[],
): Match | undefined {
  const { matches } = entryOf(index, rows);
  const key = JSON.stringify([...where].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  if (matches.has(key)) return matches.get(key);
  const match = find(index, rows, where);
  matches.set(key, match);
  return match;
}

/** Only the rows of the rarest value of `where` are compared, and no cell is read a second time. */
function find(
  index: RowIndex,
  rows: readonly Row[],
  where: readonly (readonly [string, unknown])[],
): Match | undefined {
  const wanted = where.map(([name, value]) => {
    const column = columnOf(index, rows, name);
    return { cells: column.cells, value, places: column.places.get(value) ?? [] };
  });
  const rarest = wanted.reduce((a, b) => (b.places.length < a.places.length ? b : a));
  const places =
    wanted.length === 1
      ? rarest.places
      : rarest.places.filter((place) => wanted.every((w) => w.cells[place] === w.value));
  const first = places[0];
  return first === undefined ? undefined : { count: places.length, row: rows[first] as Row };
}

function claimProblem(
  claim: Claim,
  document: ParsedDocument,
  datasetRows: DatasetRows,
  index: RowIndex,
): Problem | undefined {
  const key = claim.dataset;
  const entry = Object.hasOwn(document.datasets, key) ? document.datasets[key] : undefined;
  if (entry?.status !== "ok") return ["claim_invalid", `dataset "${key}" cannot be read`];
  const { dataset } = entry;
  if (!holdsAllRows(dataset))
    return ["claim_unverifiable", `dataset "${key}" is a ref dataset; its rows are not compared`];
  const types = new Map(dataset.columns.map((c) => [c.key, c.type]));
  if (types.get(claim.field) !== "number")
    return ["claim_invalid", `field "${claim.field}" is not a number column of "${key}"`];
  const where = Object.entries(claim.where);
  const unknown = where.filter(([column]) => !types.has(column)).map(([column]) => column);
  if (unknown.length > 0)
    return ["claim_invalid", `where names unknown column(s): ${unknown.join(", ")}`];
  const rows =
    dataset.type === "inline"
      ? dataset.rows
      : Object.hasOwn(datasetRows, key)
        ? datasetRows[key]
        : undefined;
  if (rows === undefined) return undefined;
  const match = matchOf(index, rows, where);
  const condition = where.map(([column, v]) => `${column} = ${JSON.stringify(v)}`).join(", ");
  if (match?.count !== 1) {
    const count = match === undefined ? "No row has" : `${match.count} rows have`;
    return ["claim_row_not_found", `${count} ${condition}; exactly one is needed`];
  }
  const cell = cellOf(match.row, claim.field);
  if (typeof cell !== "number")
    return ["claim_invalid", `"${claim.field}" has no number where ${condition}`];
  if (within(cell, claim.value, claim.tolerance ?? 0)) return undefined;
  return [
    "claim_mismatch",
    `the text says ${claim.value}, the data says ${cell} ("${claim.field}" where ${condition})`,
  ];
}

/**
 * The problems of every insight's claims, as warnings (`safeParseDocument` makes them errors in
 * strict mode, except `claim_unverifiable`). A url or `paging: "none"` dataset is compared only
 * when `datasetRows` (dataset key to rows) has its rows. An insight that a person edited (`reviewStatus: "edited"`) is
 * not compared: claims describe the text the AI wrote.
 */
export function checkClaims(document: ParsedDocument, datasetRows: DatasetRows = {}): Diagnostic[] {
  return checkClaimsWith(new Map(), document, datasetRows);
}

/**
 * `checkClaims` with an index the caller keeps. The Renderer checks one insight at a time, and many
 * insights of a document read the same rows. The public function starts anew on each call, so a host
 * may change its rows between two calls.
 */
export function checkClaimsWith(
  index: RowIndex,
  document: ParsedDocument,
  datasetRows: DatasetRows = {},
): Diagnostic[] {
  const out: Diagnostic[] = [];
  const visit = (node: BlockNode, path: DiagnosticPath): void => {
    if (node.status !== "ok") return;
    const { block } = node;
    if (block.type === "insight" && block.props.reviewStatus !== "edited") {
      block.props.claims?.forEach((claim, i) => {
        const problem = claimProblem(claim, document, datasetRows, index);
        if (problem === undefined) return;
        const [code, message] = problem;
        out.push({
          code,
          severity: "warning",
          category: "semantic",
          path: [...path, "props", "claims", i],
          message: `Insight "${block.id}": ${message}`,
          blockId: block.id,
        });
      });
    }
    node.children.forEach((child, i) => visit(child, [...path, "children", i]));
  };
  visit(document.root, ["root"]);
  return out;
}
