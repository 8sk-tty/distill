// The table on a slide (m4.md 3.4): the rows the plan gave this slide, the header on every slide, the
// total row and the omitted line on the last one (in a `repeat`, a table that does not fit counts the
// rows it leaves out there). No virtual scroll, sort controls or frozen columns;
// the columns are of equal width, except that sparkline columns keep their figure's width where that
// leaves the data columns enough room, and cells end in an ellipsis. A table without a slice (a
// composite cell) is drawn whole.
// A failed resolver offers a retry on screen.
import { holdsAllRows } from "@8sk-tty/distill-schema/internal";
import { useContext, useMemo, type ReactNode } from "react";
import { allColumnsOf, fullRetryOf, omittedUnknownOf } from "../../data/columns.ts";
import { interpolate } from "../../i18n/index.ts";
import { RenderContext } from "../../renderer/context.ts";
import { useBlockEnvironment } from "../../renderer/environment.ts";
import { useReplica } from "../../renderer/replica.tsx";
import { SlidesDeckContext } from "../../slides/context.ts";
import { onlySparklineColumns } from "../../slides/table-columns.ts";
import { SlideWidthContext } from "../../renderer/slide-scope.ts";
import { slideSpanOf } from "../../slides/table-width.ts";
import { CARD_CHROME_PX, COLUMNS, CONTENT_WIDTH_PX, GAP_PX } from "../../slides/plan/constants.ts";
import { slideTableEntries } from "../../slides/table-entries.ts";
import type { PrintDatasetState } from "../../types.ts";
import { Card } from "../../ui/index.tsx";
import { LoadingStatus } from "../../ui/loading-status.tsx";
import { retryName } from "../../ui/retry-name.ts";
import { SLIDE_SKELETON_HEIGHT_PX } from "./constants.ts";
import { presentText } from "../present-text.ts";
import { compileFormats } from "./conditional.ts";
import { groupCellBlank } from "./display-rows.ts";
import { groupText, HeadingRow, useSubtotalsShown } from "./group.tsx";
import { Table } from "./index.tsx";
import { decideSettle, displayedColumns, displayState, settleResetKey } from "./logic.ts";
import {
  DataRow,
  Message,
  RetryButton,
  SparklineColgroup,
  sparklineColumnsCrowded,
  TABLE_CLASS,
  TableElement,
} from "./parts.tsx";
import { fitColumns, leadWidthPx, strongRows, valueWidthsPx } from "./fit-columns.ts";
import { TableRoot } from "./settle.tsx";
import { SlideGroupDiagnostics } from "./slide-table.tsx";
import { sparklineOf } from "./sparkline/column.ts";
import { TableToolbar } from "./toolbar.tsx";
import { TotalBody, totalLabel, useShownTotalRow } from "./total.tsx";
import { EmptySlot, ErrorSlot, LoadingSlot } from "../../ui/block-slots.tsx";
import { useRowActivation } from "./row-click.ts";

type Props = Parameters<typeof Table>[0];

/** The px width of the table in a slide block that takes this many of the 12 columns. */
const tableWidthPx = (span: number): number =>
  ((CONTENT_WIDTH_PX + GAP_PX) * Math.max(1, span)) / COLUMNS - GAP_PX - CARD_CHROME_PX;

function SlideTable(props: Props & { data: PrintDatasetState }): ReactNode {
  const { block, data, mode, target, tier, format, reportSettled } = props;
  const { messages, width, slide } = useBlockEnvironment();
  const allColumns = allColumnsOf(data);
  const columns = displayedColumns(
    block.props?.columns,
    data.columns,
    block.props?.sparklines,
    allColumns,
  );
  const ctx = useContext(RenderContext);
  const rowActivation = useRowActivation(props.block.id);
  const document = ctx?.document;
  // The share of the slide the table is drawn in, from the document: the block's own span says too much for a
  // table in a nested grid on screen. In a row the planner opened, the share of the width it planned. Where
  // neither says, the given span in whole columns (a
  // printed row in a stack gives its exact share, the screen and the measuring stage a whole column).
  // A replica of a `repeat` is not in the document: `Repeat` gives it its own share, which may be a fraction.
  const replica = useReplica() !== undefined;
  const opened = useContext(SlideWidthContext);
  const share =
    block.id === undefined || !document?.root
      ? undefined
      : slideSpanOf(document.root, block.id, ctx?.state?.switch ?? {}, opened);
  const availableWidth =
    width.kind === "grid"
      ? tableWidthPx(share ?? (replica ? width.span : Math.floor(width.span)))
      : undefined;
  const tightSparklines = sparklineColumnsCrowded(columns, availableWidth);
  // Sparkline columns have no value of their own, so CSV leaves them out, as on the dashboard.
  const csvColumns = columns.filter((column) => !sparklineOf(column));
  const onlySparklines = onlySparklineColumns(columns);
  const source = block.dataset === undefined ? undefined : document?.datasets[block.dataset];
  const refData = source?.status === "ok" && !holdsAllRows(source.dataset);
  // Rows that come from one call: `url`, or a `ref` with `paging: "none"`.
  const urlData = source?.status === "ok" && source.dataset.type !== "inline" && !refData;
  const groupBy = block.props?.groupBy;
  const showSubtotals = useSubtotalsShown(groupBy, block.dataset);
  const totalRow = useShownTotalRow(block.props?.totalRow, block.dataset);
  const conditionalFormats = block.props?.conditionalFormats;
  const formats = useMemo(
    () => compileFormats(conditionalFormats, allColumns),
    [conditionalFormats, allColumns],
  );
  const entries = useMemo(
    () =>
      slideTableEntries({
        rows: data.rows,
        columns: allColumns,
        groupBy: refData ? undefined : groupBy,
        showSubtotals: showSubtotals && !refData,
      }),
    [data.rows, allColumns, groupBy, refData, showSubtotals],
  );
  // From every row, so the parts of a table divided over slides get the same widths.
  const fitWidth = availableWidth ?? tableWidthPx(COLUMNS);
  const groupColumn = groupBy ? allColumns.find((c) => c.key === groupBy.field) : undefined;
  const fit = useMemo(() => {
    // The first column also holds the total label and the names of the headings with subtotals.
    const texts = entries.flatMap((entry) => {
      if (entry.kind !== "heading" || !entry.subtotal) return [];
      const [first] = columns;
      const { values } = entry.subtotal;
      const value =
        first && Object.hasOwn(values, first.key) ? format.cell(values[first.key], first) : "";
      return [`${groupText(entry.group, groupColumn, format)} ${value}`.trim()];
    });
    if (totalRow) texts.push(totalLabel(totalRow, messages));
    return fitColumns({
      columns,
      valueWidths: valueWidthsPx(columns, data.rows, strongRows(entries, totalRow), format),
      leadWidth: leadWidthPx(texts),
      availableWidth: fitWidth,
      a4: false,
    });
  }, [columns, data.rows, entries, groupColumn, totalRow, format, messages, fitWidth]);
  // Rows that arrived after a failed load (the Ctrl+P snapshot holds the loaded pages) are not what
  // the screen shows, and the slide was not planned for them (m4.md 3.6).
  const unread = useContext(SlidesDeckContext)?.unread.has(block.id ?? "") ?? false;
  const shown = displayState(data);
  // Print only: on screen the new rows are planned right after they arrive.
  const state = target === "print" && unread && shown === "table" ? "error" : shown;
  const last = slide?.last ?? true;
  const [start, end] = slide?.rows ?? [0, entries.length];
  // A replica of a `repeat` is not divided over slides: its last part may end before the rows do.
  const cut = last ? entries.slice(end).filter((entry) => entry.kind === "data").length : 0;
  const omitted = data.omitted + cut;

  const body = (): ReactNode => {
    if (state === "error") {
      // Screen only: print never retries (m4.md 3.6).
      const retry = target === "screen" ? fullRetryOf(data) : undefined;
      return (
        <>
          <ErrorSlot retry={retry}>
            <Message>{messages.error}</Message>
            {retry && (
              <RetryButton onClick={retry} label={retryName(block.title, messages)}>
                {messages.retry}
              </RetryButton>
            )}
          </ErrorSlot>
        </>
      );
    }
    if (state === "loading")
      return data.complete ? (
        <LoadingSlot>
          <LoadingStatus
            title={block.title}
            messages={messages}
            height={SLIDE_SKELETON_HEIGHT_PX}
          />
        </LoadingSlot>
      ) : (
        <Message>{messages.printNotLoaded}</Message>
      );
    if (state === "empty")
      return (
        <EmptySlot>
          <Message>{messages.empty}</Message>
        </EmptySlot>
      );
    const getRow = (index: number) => {
      const row = data.rows[index];
      return row ? ({ state: "loaded", row } as const) : ({ state: "pending" } as const);
    };
    return (
      <>
        <TableElement columns={columns} availableWidth={availableWidth} fit={fit}>
          <tbody>
            {entries.slice(start, end).map((entry) => {
              if (entry.kind === "heading")
                return (
                  <HeadingRow
                    key={entry.key}
                    entry={entry}
                    columns={columns}
                    groupColumn={groupColumn}
                    format={format}
                    print
                  />
                );
              if (entry.kind === "detail") return null;
              const row = data.rows[entry.dataIndex];
              if (!row) return null;
              // As in print: a paged ref dataset shows the group value on the first row of a group only.
              const blank =
                refData &&
                groupBy !== undefined &&
                data.complete &&
                groupCellBlank(
                  groupBy.field,
                  groupColumn?.type ?? "string",
                  entry.dataIndex,
                  getRow,
                );
              return (
                <DataRow
                  activate={rowActivation?.(row, entry.dataIndex)}
                  key={"r:" + entry.dataIndex}
                  row={row}
                  columns={columns}
                  format={format}
                  formats={formats}
                  blankColumn={blank ? groupBy.field : undefined}
                  print
                  tightSparklines={tightSparklines}
                />
              );
            })}
          </tbody>
        </TableElement>
        {last && omitted > 0 && (
          <p className="ds:m-0 ds:pt-2 ds:text-sm ds:text-muted-fg">
            {omittedUnknownOf(data)
              ? messages.rowsOmittedUnknown
              : interpolate(messages.omittedRows, { count: format.number(omitted) })}
          </p>
        )}
        {last && totalRow !== undefined && (
          // A table of its own, as in print: both get the same column widths, so the columns line up.
          <table className={TABLE_CLASS}>
            <SparklineColgroup columns={columns} availableWidth={availableWidth} fit={fit} />
            <TotalBody totalRow={totalRow} columns={columns} format={format} messages={messages} />
          </table>
        )}
        {last && !data.complete && (
          <p className="ds:m-0 ds:pt-2 ds:text-sm ds:text-muted-fg">
            {messages.printLoadedRowsOnly}
          </p>
        )}
      </>
    );
  };

  return (
    <Card title={block.title} description={presentText(block.description)}>
      {!onlySparklines && (
        <TableToolbar
          block={block}
          target={target}
          columns={csvColumns}
          messages={messages}
          format={format}
          data={data}
        />
      )}
      <TableRoot
        next={decideSettle(data)}
        resetKey={settleResetKey({
          dataset: block.dataset,
          sort: [],
          mode,
          target,
          tier,
          view: "rows",
          kind: data.kind,
          status: `${data.status}|${state}|${start}-${end}`,
        })}
        data={data}
        width={width}
        reportSettled={reportSettled}
        messages={messages}
        retryable={target === "screen" && (refData || urlData)}
      >
        {groupBy !== undefined && target === "screen" && (
          <SlideGroupDiagnostics
            blockId={block.id}
            dataset={block.dataset}
            columns={allColumns}
            groupBy={groupBy}
          />
        )}
        {body()}
      </TableRoot>
    </Card>
  );
}

export function TableSlide(props: Props): ReactNode {
  const { data } = props;
  // Slides read every table complete (the print shape); anything else is the normal table's case.
  return data?.kind === "print" ? <SlideTable {...props} data={data} /> : <Table {...props} />;
}

/** What the registry mounts for `table`. */
export function TableByMode(props: Props): ReactNode {
  return props.mode === "slides" ? <TableSlide {...props} /> : <Table {...props} />;
}
