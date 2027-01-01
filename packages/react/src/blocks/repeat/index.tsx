/**
 * The view of a `repeat` (m6.md 3.2): a group named by its title, holding one replica per value of
 * the `by` column, each drawn as the template with the rows of that value and titled by it.
 *
 * Rows: inline ones are in the document; a `url` or `paging: "none"` dataset without `values` is first drawn as the
 * template itself (loading, error and retry as for any block) until its rows are in; a paged `ref` one
 * takes its values from `props.values` and each replica asks for its own rows. Focus that was in
 * the pending template goes to the group when the replicas take its place.
 *
 * Columns follow the width and the print page; slides use `columns` as written. In print and on slides
 * a replica is as wide as its column: the repeat's own width (a span or a stack's column) divided by
 * the columns.
 * The title and the description stay with the first replica row: in print the group is a block box,
 * not a flex one. A repeat with no replica says so where the replicas would be; what the limits cut
 * from its data is then said under the repeat itself, since no replica does (renderer/dataset-notices.ts).
 *
 * On screen only the replicas that have come into view, and those a row around them, are drawn
 * (`cell.tsx`); print and slides draw all. `range` draws `[from, to)` of the replicas; one that is
 * not drawn registers nothing, so the ready count does not wait for it. So that Ctrl+P can draw a
 * chart template's replicas that were not, the colours it needs are read on screen beforehand.
 */
import type { Block, OkBlockNode } from "@8sk-tty/distill-schema";
import { expandRepeat, replicaBlock, holdsAllRows } from "@8sk-tty/distill-schema/internal";
import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useBlockHeadingLevel } from "../../containers/section-heading.ts";
import { useFetchedRows } from "../../data/index.tsx";
import { interpolate } from "../../i18n/index.ts";
import type { Messages, SpanWidth } from "../../internal/contracts.ts";
import { PAIR_GAP_PX } from "../../internal/geometry.ts";
import { PrintColumnWidth } from "../../internal/print-width.ts";
import { SectionReactContext } from "../../internal/section-context.ts";
import { RenderContext, useRenderContext } from "../../renderer/context.ts";
import { repeatTruncatedDiagnostic } from "../../renderer/diagnostics.ts";
import { BlockNotes } from "../../renderer/block-notes.tsx";
import { useDatasetNotices } from "../../renderer/dataset-notices.ts";
import { documentBlockIds, ReplicaProvider, replicaPath } from "../../renderer/replica.tsx";
import { BlockEmptySlot } from "../../renderer/slots.tsx";
import { emptyText } from "../../ui/empty-text.ts";
import { SlideScopeContext, SlideWidthContext } from "../../renderer/slide-scope.ts";
import { slideSpanOf } from "../../slides/table-width.ts";
import { focusIsInside } from "../../ui/retry-announcement.ts";
import { ChartColorProbe } from "../chart/color-probe.tsx";
import { presentText } from "../present-text.ts";
import { rowHeightPx } from "../../internal/constants.ts";
import { pagedBy } from "../table/reading-place.tsx";
import { printWidthPx } from "../table/logic.ts";
import { Cell } from "./cell.tsx";
import { displayedColumns } from "../table/logic.ts";
import { offersCsv } from "../../slides/table-columns.ts";
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";

/** The height of a chart in a replica, on screen and in print (not on slides). */
const REPLICA_CHART_HEIGHT = 200;

export function replicaColumns(
  columns: number,
  tier: "wide" | "medium" | "narrow" | "print",
  target: "screen" | "print",
): number {
  if (target === "print" || tier === "print") return Math.min(columns, 3);
  if (tier === "narrow") return 1;
  return tier === "medium" ? Math.min(columns, 2) : columns;
}

/** The lines the frame will draw under a replica: the same as `useBlockNotes`, which needs its node. */
function notesOf(
  template: { source?: string; footnote?: string },
  notices: readonly string[],
  messages: Messages,
): ReactNode {
  const source = presentText(template.source);
  const footnote = presentText(template.footnote);
  if (notices.length === 0 && source === undefined && footnote === undefined) return null;
  return <BlockNotes notices={notices} source={source} footnote={footnote} messages={messages} />;
}

/** The pending template. It says so when it goes away with the focus inside it. */
function Pending({
  onLeaveFocused,
  children,
}: {
  onLeaveFocused: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const leave = useRef(onLeaveFocused);
  // A layout effect's cleanup runs while the nodes are still in the page, so the focus is still here.
  useIsomorphicLayoutEffect(() => {
    const root = ref.current;
    return () => {
      if (root && focusIsInside(root)) leave.current();
    };
  }, []);
  return (
    <div ref={ref} style={{ display: "contents" }}>
      {children}
    </div>
  );
}

export function Repeat({
  node,
  width,
  range,
  renderReplica,
}: {
  node: OkBlockNode;
  width: SpanWidth;
  range?: readonly [from: number, to: number];
  renderReplica: (node: OkBlockNode, width: SpanWidth) => ReactNode;
}) {
  const ctx = useRenderContext();
  const { document, report } = ctx;
  const ids = useMemo(() => documentBlockIds(document.root), [document]);
  const block = node.block;
  const entry = block.type === "repeat" ? document.datasets[block.dataset!] : undefined;
  const dataset = entry?.status === "ok" ? entry.dataset : undefined;
  const rows = useFetchedRows(block.type === "repeat" ? block.dataset! : "");
  const expansion = useMemo(
    () =>
      block.type === "repeat" && dataset !== undefined
        ? expandRepeat(block, dataset, rows)
        : undefined,
    [block, dataset, rows],
  );
  // What a replica says under it, for the placeholder card of one (the frame says it for the rest).
  const replicaNotices = useDatasetNotices(block.type === "repeat" ? replicaBlock(block) : block);
  // The template drawn while the rows are on their way. It stands for the repeat, so it has the
  // repeat's title and description, and it offers no CSV: the block goes away with the rows, and an export with it.
  const pending = useMemo<OkBlockNode | undefined>(() => {
    if (block.type !== "repeat" || expansion !== "pending") return undefined;
    const template = replicaBlock(block);
    // "" is no title and no description (ui/card.tsx): the template's are never used
    const stands = {
      ...template,
      id: block.id,
      title: block.title ?? "",
      description: block.description ?? "",
    };
    return {
      status: "ok",
      path: node.path,
      block: (template.type === "table"
        ? { ...stands, props: { ...template.props, csv: false } }
        : stands) as Block,
      children: [],
    };
  }, [block, expansion, node.path]);
  // The frame around this view has the repeat's DOM id; the frame of the pending template must not repeat it.
  const pendingContext = useMemo(() => ({ ...ctx, blockDomId: () => undefined }), [ctx]);
  const omitted = typeof expansion === "object" ? expansion.omitted : 0;
  useEffect(() => {
    if (omitted > 0) report(repeatTruncatedDiagnostic(node.path, block.id, omitted));
  }, [report, node.path, block.id, omitted]);

  const printing = ctx.target === "print" || ctx.tier === "print";
  const slides = ctx.mode === "slides";
  const opened = useContext(SlideWidthContext);
  const written = (block.type === "repeat" ? block.props.columns : undefined) ?? 3;
  // Slides take it as it is: the planner divides the replica rows by it, and fewer columns clip.
  const columns = slides ? written : replicaColumns(written, ctx.tier, ctx.target);
  // On a slide what sizes itself from the width given (a table's sparkline columns, a custom block) gets
  // the replica's share. The gap between replicas is that of the slide's grid, so the share just divides.
  // The repeat's share is found as a table's is (`blocks/table/slide.tsx`).
  const replicaWidth: SpanWidth =
    slides && width.kind === "grid"
      ? {
          kind: "grid",
          span:
            (slideSpanOf(document.root, block.id!, ctx.state.switch, opened) ??
              Math.floor(width.span)) / columns,
        }
      : width;
  // A chart reads its size from the slide scope: that is how a replica's chart gets its own.
  const chart = !slides && block.type === "repeat" && block.props.template.type === "chart";
  const inherited = useContext(PrintColumnWidth);
  const printWidth =
    printing && !slides
      ? Math.floor(
          (Math.min(printWidthPx(width), inherited ?? Infinity) - (columns - 1) * PAIR_GAP_PX) /
            columns,
        )
      : undefined;
  const sizing = useMemo(() => {
    if (!chart) return undefined;
    const scope = {
      last: true,
      height: REPLICA_CHART_HEIGHT,
      ...(printWidth === undefined ? {} : { width: printWidth }),
    };
    return () => scope;
  }, [chart, printWidth]);
  const level = useBlockHeadingLevel();
  // The replicas' headings are one level below the repeat's title, and at its level without one.
  const around = useContext(SectionReactContext);
  const titled = block.title?.trim() ? true : false;
  const section = useMemo(
    () => ({ ...around, depth: titled ? level - 1 : level - 2 }),
    [around, titled, level],
  );

  // The replicas that have truly been in view: those around them are drawn too.
  const [seen, setSeen] = useState<ReadonlySet<number>>(() => new Set());
  const onSeen = useCallback((n: number) => setSeen((all) => new Set(all).add(n)), []);

  // Set by the pending template as it leaves, and answered once the group is in the page.
  const handOver = useRef(false);
  const group = useRef<HTMLDivElement>(null);
  useIsomorphicLayoutEffect(() => {
    const root = group.current;
    if (!handOver.current || !root) return;
    handOver.current = false;
    root.setAttribute("tabindex", "-1");
    root.addEventListener("blur", () => root.removeAttribute("tabindex"), { once: true });
    root.focus({ preventScroll: true });
  });

  if (block.type !== "repeat" || expansion === undefined) return null;
  if (expansion === "pending")
    return pending ? (
      <Pending onLeaveFocused={() => (handOver.current = true)}>
        <RenderContext.Provider value={pendingContext}>
          {renderReplica(pending, width)}
        </RenderContext.Provider>
      </Pending>
    ) : null;

  const { by } = block.props;
  const column = dataset!.columns.find((c) => c.key === by)!;
  const replicas = range ? expansion.replicas.slice(...range) : expansion.replicas;
  const title = block.title?.trim() ? block.title : undefined;
  const description = block.description?.trim() ? block.description : undefined;
  const Heading = `h${level}` as const;
  // The note belongs to the whole repeat: of several ranges only the last one says it.
  const last = !range || range[1] >= expansion.replicas.length;
  const seenAt = [...seen];
  // A table replica of a `ref` dataset loads on its own: its placeholder is as tall as the card the
  // table is drawn in.
  const { template } = block.props;
  const card =
    template.type === "table" && !holdsAllRows(dataset!)
      ? {
          description: template.description,
          toolbar: offersCsv(
            ctx.csvExport,
            template,
            displayedColumns(
              template.props?.columns,
              dataset!.columns,
              template.props?.sparklines,
              dataset!.columns,
            ),
          ),
          rowHeight: rowHeightPx(ctx.density),
          scroller: pagedBy(ctx.tier, ctx.scrollElement),
          notes: notesOf(template, replicaNotices, ctx.messages),
        }
      : undefined;
  const cells = replicas.map((replica) => {
    const heading = ctx.formatters.cell(replica.value, column);
    return (
      <Cell
        key={replica.n}
        holdKey={`${replicaPath(node.path, replica.n)}#seen`}
        n={replica.n}
        title={heading}
        near={seenAt.some((n) => Math.abs(n - replica.n) <= columns)}
        onSeen={onSeen}
        whole={printing || slides}
        keepTogether={printing}
        card={card}
      >
        <ReplicaProvider repeat={node} replica={replica} by={by} ids={ids} title={heading}>
          {(template) => renderReplica(template, replicaWidth)}
        </ReplicaProvider>
      </Cell>
    );
  });
  const grid = (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
        gap: "var(--ds-grid-gap)",
        minWidth: 0,
      }}
    >
      {cells}
    </div>
  );
  // `break-after` does not hold inside a flex box in Chromium (styles/print/base.css), so the printed
  // group is a block box and spaces its parts with margins.
  const blockBox = printing && !slides;
  return (
    <div
      ref={group}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a `<fieldset>` is for form controls
      role="group"
      aria-label={title}
      style={
        blockBox
          ? { minWidth: 0 }
          : { display: "flex", flexDirection: "column", gap: "var(--ds-grid-gap)", minWidth: 0 }
      }
    >
      {(title !== undefined || description !== undefined) && (
        <div
          data-ds-block-title=""
          className="ds:flex ds:flex-col ds:gap-1"
          style={blockBox ? { marginBottom: "var(--ds-grid-gap)" } : undefined}
        >
          {title !== undefined && (
            <Heading className="ds:m-0 ds:text-(length:--ds-h4-size) ds:leading-[var(--ds-heading-line-height,1.375)] ds:font-semibold">
              {title}
            </Heading>
          )}
          {description !== undefined && (
            <p className="ds:m-0 ds:text-sm ds:text-(color:--ds-muted-fg)">{description}</p>
          )}
        </div>
      )}
      <SectionReactContext.Provider value={section}>
        <PrintColumnWidth.Provider value={printWidth ?? inherited}>
          {expansion.replicas.length === 0 ? (
            <BlockEmptySlot block={block}>
              <p className="ds:m-0 ds:text-sm ds:wrap-anywhere ds:text-muted-fg">
                {emptyText(block, { document: ctx.document, state: ctx.state }, ctx.messages)}
              </p>
            </BlockEmptySlot>
          ) : sizing ? (
            <SlideScopeContext.Provider value={sizing}>{grid}</SlideScopeContext.Provider>
          ) : (
            grid
          )}
        </PrintColumnWidth.Provider>
      </SectionReactContext.Provider>
      {/* On slides the deck does this for every chart (slides/prepare-chart-colors.tsx). */}
      {!slides && ctx.target === "screen" && block.props.template.type === "chart" && (
        <ChartColorProbe types={[block.props.template.props.chartType]} />
      )}
      {last && omitted > 0 && (
        <p
          className="ds:m-0 ds:text-sm ds:text-(color:--ds-muted-fg)"
          style={blockBox ? { marginTop: "var(--ds-grid-gap)" } : undefined}
        >
          {interpolate(ctx.messages.omittedRows, { count: ctx.formatters.number(omitted) })}
        </p>
      )}
    </div>
  );
}
