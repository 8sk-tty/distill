/**
 * Compares the numbers an insight states (`props.claims`) with the data (m6.md §3.3). Nothing is
 * changed: the result is diagnostics only.
 */
import type { Claim } from "./blocks/props.ts";
import type { Row } from "./dataset.ts";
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

function claimProblem(
  claim: Claim,
  document: ParsedDocument,
  datasetRows: DatasetRows,
): Problem | undefined {
  const key = claim.dataset;
  const entry = Object.hasOwn(document.datasets, key) ? document.datasets[key] : undefined;
  if (entry?.status !== "ok") return ["claim_invalid", `dataset "${key}" cannot be read`];
  const { dataset } = entry;
  if (dataset.type === "ref")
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
  const found = rows.filter((row) => where.every(([column, v]) => cellOf(row, column) === v));
  const condition = where.map(([column, v]) => `${column} = ${JSON.stringify(v)}`).join(", ");
  if (found.length !== 1) {
    const count = found.length === 0 ? "No row has" : `${found.length} rows have`;
    return ["claim_row_not_found", `${count} ${condition}; exactly one is needed`];
  }
  const cell = cellOf(found[0] as Row, claim.field);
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
 * strict mode, except `claim_unverifiable`). A url dataset is compared only when `datasetRows`
 * (dataset key to rows) has its rows. An insight that a person edited (`reviewStatus: "edited"`) is
 * not compared: claims describe the text the AI wrote.
 */
export function checkClaims(document: ParsedDocument, datasetRows: DatasetRows = {}): Diagnostic[] {
  const out: Diagnostic[] = [];
  const visit = (node: BlockNode, path: DiagnosticPath): void => {
    if (node.status !== "ok") return;
    const { block } = node;
    if (block.type === "insight" && block.props.reviewStatus !== "edited") {
      block.props.claims?.forEach((claim, i) => {
        const problem = claimProblem(claim, document, datasetRows);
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
