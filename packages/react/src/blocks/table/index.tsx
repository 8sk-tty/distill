// Table block (design ch.4 / ch.5 / ch.7 / ch.9). Screen: inline and ref data, sort, virtual rows.
// Print: native table with a repeated header. Sorting and row loading belong to the data layer:
// this block only calls `setSort`, `ensureRange` and `retry`, and never sorts or slices rows.
import { useEffect, useRef, useState } from "react";
import { useBlockEnvironment } from "../../renderer/environment.ts";
import type { Messages, SpanWidth } from "../../internal/contracts.ts";
import type {
  BlockComponentProps,
  Column,
  DatasetState,
  Formatters,
  InlineDatasetState,
  PrintDatasetState,
  RefDatasetState,
  SettleStatus,
  Tier,
} from "../../types.ts";
import { Card, Skeleton } from "../../ui/index.tsx";
import { INITIAL_REQUEST_END, SCROLLER_MAX_HEIGHT_PX } from "./constants.ts";
import { awaitsScrollElement, decideSettle, displayedColumns, displayState, retryStep, settleResetKey, type RetryPhase } from "./logic.ts";
import { Message, RetryButton } from "./parts.tsx";
import { PrintTable } from "./print-table.tsx";
import { ScreenTable, type RowSource } from "./screen-table.tsx";
import { TableRoot } from "./settle.tsx";

interface TableProps {
  columns?: string[] | undefined;
  defaultSort?: unknown;
}

interface ViewProps {
  block: BlockComponentProps<TableProps | undefined>["block"];
  mode: string;
  target: string;
  tier: Tier;
  format: Formatters;
  messages: Messages;
  columns: Column[];
  scrollElement: HTMLElement | null | undefined;
  width: SpanWidth;
  reportSettled(status: SettleStatus): void;
}

export function Table({ block, data, mode, target, tier, format, reportSettled }: BlockComponentProps<TableProps | undefined>) {
  const { messages, scrollElement, width } = useBlockEnvironment();
  const columns = displayedColumns(block.props?.columns, data?.columns ?? []);
  const view: ViewProps = { block, mode, target, tier, format, messages, columns, scrollElement, width, reportSettled };
  let content;
  if (data === undefined) {
    // Unusable data (the frame normally shows its own fallback): still settle.
    content = (
      <TableRoot next={decideSettle(undefined)} resetKey="no-data" data={data} width={width} reportSettled={reportSettled}>
        <Message>{messages.error}</Message>
      </TableRoot>
    );
  } else if (data.kind === "print") {
    content = <PrintView {...view} data={data} />;
  } else if (data.kind === "ref") {
    content = <RefView {...view} data={data} />;
  } else {
    content = <InlineView {...view} data={data} />;
  }
  return (
    <Card title={block.title} description={block.description}>
      {content}
    </Card>
  );
}

function resetKeyOf(view: ViewProps, data: DatasetState): string {
  return settleResetKey({
    dataset: view.block.dataset,
    sort: data.kind === "print" ? [] : data.sort,
    mode: view.mode,
    target: view.target,
    tier: view.tier,
    kind: data.kind,
    // what is shown, not only the data status: ready -> empty (no rows) starts a new latch too
    status: `${data.status}|${displayState(data)}`,
  });
}

function Loading({ messages }: { messages: Messages }) {
  return (
    <div role="status" aria-busy="true">
      <span className="ds:sr-only">{messages.loading}</span>
      <Skeleton height={SCROLLER_MAX_HEIGHT_PX} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Print
// ---------------------------------------------------------------------------------------

function PrintView(view: ViewProps & { data: PrintDatasetState }) {
  const { data, messages, columns, format, width, reportSettled } = view;
  return (
    <TableRoot next={decideSettle(data)} resetKey={resetKeyOf(view, data)} data={data} width={width} reportSettled={reportSettled}>
      {displayState(data) === "loading" ? <Loading messages={messages} /> : <PrintTable data={data} columns={columns} format={format} messages={messages} />}
    </TableRoot>
  );
}

// ---------------------------------------------------------------------------------------
// Screen: inline
// ---------------------------------------------------------------------------------------

function InlineView(view: ViewProps & { data: InlineDatasetState }) {
  const { data, messages, columns, format, tier, scrollElement, width, reportSettled, block } = view;
  const source: RowSource = {
    kind: "inline",
    total: data.rows.length,
    getRow: (index) => {
      const row = data.rows[index];
      return row ? { state: "loaded", row } : { state: "pending" };
    },
    ensureRange: () => {},
    retry: () => {},
  };
  // Host scroll container not attached yet: wait without settling.
  const waiting = displayState(data) === "table" && awaitsScrollElement(tier, scrollElement, "inline", source.total);
  return (
    <TableRoot next={waiting ? undefined : decideSettle(data)} resetKey={resetKeyOf(view, data)} data={data} width={width} reportSettled={reportSettled}>
      {waiting ? (
        <Loading messages={messages} />
      ) : displayState(data) === "empty" ? (
        <Message>{messages.empty}</Message>
      ) : (
        <ScreenTable
          source={source}
          columns={columns}
          sort={data.sort}
          setSort={data.setSort}
          tier={tier}
          format={format}
          messages={messages}
          label={block.title}
          scrollElement={scrollElement}
          requestKey=""
        />
      )}
    </TableRoot>
  );
}

// ---------------------------------------------------------------------------------------
// Screen: ref
// ---------------------------------------------------------------------------------------

function RefView(view: ViewProps & { data: RefDatasetState }) {
  const { data, messages, columns, format, tier, scrollElement, width, reportSettled, block } = view;
  const resetKey = resetKeyOf(view, data);
  // The table judges the range it renders NOW (a far scroll may evict the first rows): the latch in
  // TableRoot keeps "success" final, so the block never becomes unsettled again.
  const [shown, setShown] = useState<{ key: string; range: [number, number] } | null>(null);
  const range = shown && shown.key === resetKey ? shown.range : undefined;
  const visibleRows = range ? Array.from({ length: range[1] - range[0] }, (_, i) => data.getRow(range[0] + i)) : undefined;

  // The data layer does not fetch by itself: ask for the first rows while the status is "loading".
  const latestEnsure = useRef(data.ensureRange);
  useEffect(() => {
    latestEnsure.current = data.ensureRange;
  });
  useEffect(() => {
    if (data.status === "loading") latestEnsure.current(0, INITIAL_REQUEST_END);
  }, [data.status, resetKey]);

  // Explicit retry (a failed row or the retry button): the report of a latched error is withheld while
  // it runs, and a latched error may only upgrade to success once the retried range loaded.
  const [retryState, setRetryState] = useState<{ key: string; phase: RetryPhase; recovered: boolean }>({ key: resetKey, phase: "idle", recovered: false });
  const current = retryState.key === resetKey ? retryState : { key: resetKey, phase: "idle" as RetryPhase, recovered: false };
  useEffect(() => {
    setRetryState((prev) => {
      if (prev.key !== resetKey || prev.phase === "idle") return prev;
      const step = retryStep(prev.phase, visibleRows);
      return step.phase === prev.phase && !step.recovered ? prev : { key: prev.key, phase: step.phase, recovered: step.recovered };
    });
  });
  const retry = () => {
    data.retry();
    setRetryState({ key: resetKey, phase: "requested", recovered: false });
  };

  const source: RowSource = {
    kind: "ref",
    total: data.total ?? 0,
    getRow: data.getRow,
    ensureRange: data.ensureRange,
    retry,
  };
  const state = displayState(data);
  const waiting = state === "table" && awaitsScrollElement(tier, scrollElement, "ref", source.total);
  let body;
  if (state === "loading" || waiting) body = <Loading messages={messages} />;
  else if (state === "error")
    body = (
      <>
        <Message>{messages.error}</Message>
        <RetryButton onClick={retry}>{messages.retry}</RetryButton>
      </>
    );
  else if (state === "empty") body = <Message>{messages.empty}</Message>;
  else
    body = (
      <ScreenTable
        source={source}
        columns={columns}
        sort={data.sort}
        setSort={data.setSort}
        tier={tier}
        format={format}
        messages={messages}
        label={block.title}
        scrollElement={scrollElement}
        requestKey={`${data.status}|${resetKey}`}
        onRange={(next) =>
          setShown((prev) => (prev && prev.key === resetKey && prev.range[0] === next[0] && prev.range[1] === next[1] ? prev : { key: resetKey, range: next }))
        }
      />
    );
  return (
    <TableRoot
      next={waiting ? undefined : decideSettle(data, visibleRows)}
      resetKey={resetKey}
      data={data}
      width={width}
      retrying={current.phase !== "idle" && state === "table"}
      upgrade={current.recovered}
      reportSettled={reportSettled}
    >
      {body}
    </TableRoot>
  );
}
