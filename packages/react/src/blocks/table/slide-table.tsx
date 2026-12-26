// A table on a slide reads its rows like print (every row up to `print.maxRows`, m4.md 3.1), but on
// screen it keeps what a screen table has. The sort and the rows for that come from here: the request
// the same table makes in another mode.
import { holdsAllRows } from "@8sk-tty/distill-schema/internal";
import { useContext, useMemo } from "react";
import { useDataset } from "../../data/index.tsx";
import type { DataRequest, RenderContextValue } from "../../internal/contracts.ts";
import { RenderContext } from "../../renderer/context.ts";
import { buildDataRequest } from "../../renderer/request.ts";
import type { Column, InlineDatasetState } from "../../types.ts";
import { findBlockNode } from "../diagnostic-path.ts";
import { useReplica } from "../../renderer/replica.tsx";
import { groupDiagnostics, useReportDiagnostics } from "./diagnostics.ts";
import { buildInlineEntries, type GroupBySpec, type UnmatchedSubtotal } from "./display-rows.ts";
import { useSubtotalsShown } from "./group.tsx";

export interface SlideTableData {
  /** The sort and the filters on screen; `maxRows` is not applied to `rows`. */
  request: DataRequest | undefined;
  /** The dataset is paged by a resolver: its rows are fetched by whoever needs them. */
  isRef: boolean;
  /** Every row of an inline dataset (not cut at `print.maxRows`), in the order on screen. */
  rows: InlineDatasetState | undefined;
}

const noSort = () => {};

export function useSlideTableData(context: RenderContextValue, blockId: string): SlideTableData {
  const { document, state } = context;
  const replica = useReplica();
  // A replica is not a node of the document; only its block is read from the request's node.
  const node = replica?.node ?? findBlockNode(document.root, blockId);
  const request =
    node &&
    buildDataRequest({ node, document, purpose: "screen", state, setSort: noSort, replica });
  const entry = request && document.datasets[request.datasetKey];
  const isRef = entry?.status === "ok" && !holdsAllRows(entry.dataset);
  // Not for paged ref data: this would start a fetch of its own.
  const data = useDataset(isRef ? undefined : request);
  return { request, isRef, rows: data?.kind === "inline" ? data : undefined };
}

export interface SlideGroupProps {
  blockId: string;
  dataset: string | undefined;
  columns: readonly Column[];
  groupBy: GroupBySpec;
}

function Report({
  context,
  blockId,
  dataset,
  columns,
  groupBy,
}: SlideGroupProps & { context: RenderContextValue }) {
  const { isRef, rows } = useSlideTableData(context, blockId);
  const showSubtotals = useSubtotalsShown(groupBy, dataset);
  const loaded = rows?.rows;
  const unmatched = useMemo(
    (): UnmatchedSubtotal[] =>
      loaded === undefined
        ? []
        : buildInlineEntries({ rows: loaded, columns, groupBy, showSubtotals, openDetail: null })
            .unmatched,
    [loaded, columns, groupBy, showSubtotals],
  );
  const replicaPath = useReplica()?.path;
  useReportDiagnostics(
    groupDiagnostics({
      blockId,
      root: context.document.root,
      replicaPath,
      kind: isRef ? "ref" : "inline",
      grouped: true,
      unmatched,
    }),
  );
  return null;
}

/** The grouping diagnostics of a slide table on screen. Draws nothing. */
export function SlideGroupDiagnostics(props: SlideGroupProps) {
  // Not `useRenderContext()`: without a renderer there is nobody to report to.
  const context = useContext(RenderContext);
  return context === null ? null : <Report context={context} {...props} />;
}
