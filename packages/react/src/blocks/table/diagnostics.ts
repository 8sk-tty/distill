// What a table reports on its own while rendering (m3.md 3.11). The reader already drops the options that
// cannot apply (unknown columns, bad rules) with its own diagnostics; only what depends on the data
// and the filters can be known here. The path of each is the parser's node path of the table block
// (`blockFieldPath`, the same shape as the reader's diagnostics), so a tool can follow it into the document.
import type { BlockNode } from "@8sk-tty/distill-schema";
import { useContext, useEffect } from "react";
import { RenderContext } from "../../renderer/context.ts";
import { nodePathToDiagnosticPath } from "../../renderer/diagnostics.ts";
import { InternalsContext } from "../../renderer/internals.ts";
import type { RendererDiagnostic } from "../../types.ts";
import { blockFieldPath } from "../diagnostic-path.ts";
import type { UnmatchedSubtotal } from "./display-rows.ts";

export interface GroupDiagnosticsInput {
  blockId: string;
  /**
   * The document's root, where the block is found by its id. `undefined` (a table rendered on its own)
   * gives the field path alone; nobody is there to report to.
   */
  root: BlockNode | undefined;
  /** The node path of a replica of a `repeat`, which is not a node of the document. */
  replicaPath?: string | undefined;
  kind: "inline" | "ref" | "print";
  /** The block has a `groupBy`. */
  grouped: boolean;
  /** Entries of `groupBy.subtotals` that no row has (empty while subtotals are hidden). */
  unmatched: readonly UnmatchedSubtotal[];
}

/**
 * What the table reports about its grouping, at the node path of its own props
 * (["root", "children", 2, "props", "groupBy"]). Print data reports nothing: the screen tree of the same
 * document reports the same thing, and the two share the path, so `report` would drop the copy anyway.
 * A slide table draws print data on screen too; ./slide-table.tsx reports for it, with the dataset's
 * own kind.
 */
export function groupDiagnostics(input: GroupDiagnosticsInput): RendererDiagnostic[] {
  const { blockId, root, replicaPath, kind, grouped, unmatched } = input;
  const at = (...field: (string | number)[]) =>
    replicaPath !== undefined
      ? [...nodePathToDiagnosticPath(replicaPath), "props", ...field]
      : root === undefined
        ? ["props", ...field]
        : blockFieldPath(root, blockId, "props", ...field);
  if (!grouped || kind === "print") return [];
  const out: RendererDiagnostic[] = [];
  if (kind === "ref")
    out.push({
      code: "table_group_ref_limited",
      severity: "warning",
      category: "semantic",
      path: at("groupBy"),
      blockId,
      message: `Table "${blockId}": a grouped table of ref data shows the group value on the first row of each group only (no heading rows, no subtotals).`,
    });
  for (const { index, group } of unmatched)
    out.push({
      code: "table_subtotal_unmatched",
      severity: "warning",
      category: "semantic",
      path: at("groupBy", "subtotals", index),
      blockId,
      message: `Table "${blockId}": the subtotal for group ${JSON.stringify(group)} has no row in the dataset; it is not shown.`,
    });
  return out;
}

/**
 * Reports from an effect (never while rendering). `report` dedupes by code and path and resets with each
 * document version, so the version is a dep: a frame that stays mounted across versions reports again.
 * Outside a renderer (a block rendered on its own) there is nobody to report to.
 */
export function useReportDiagnostics(diagnostics: readonly RendererDiagnostic[]): void {
  const context = useContext(RenderContext);
  const version = useContext(InternalsContext)?.documentVersion;
  const report = context?.report;
  // A string key: the list is rebuilt on every render, its content rarely changes.
  const key = JSON.stringify(diagnostics.map((d) => [d.code, d.path]));
  useEffect(() => {
    if (!report) return;
    for (const diagnostic of diagnostics) report(diagnostic);
    // oxlint-disable-next-line react/exhaustive-deps -- `diagnostics` is rebuilt on each render; `key` stands for its content
  }, [key, report, version]);
}
