/**
 * The frame every node goes through. Order (contracts.ts): visibility → error boundary →
 * capability checks → dataset availability → data (`useDataset`) → readiness (`useBlockSettle`)
 * → block / Fallback.
 * Each step that owns hooks is its own component, so a node that stops early (unsupported,
 * missing resolver) never mounts the components below it.
 */
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Repeat } from "../blocks/repeat/index.tsx";
import { breakAttributes } from "../containers/section-breaks.ts";
import { useDataset } from "../data/index.tsx";
import {
  ATTR,
  isLeafBlockType,
  type BlockEnvironment,
  type BlockFrameProps,
  type BlockOverlay,
  type SpanWidth,
} from "../internal/contracts.ts";
import { visibleNodes } from "../layout/index.ts";
import { useBlockSettle } from "../ready/index.tsx";
import type { SettleStatus } from "../types.ts";
import { BlockSourceContext, FailedBlockContext, ThumbnailContext } from "../ui/block-slots.tsx";
import { Fallback } from "../ui/index.tsx";
import { BlockBoundary } from "./block-boundary.tsx";
import { useBlockOverlay } from "./block-overlay.tsx";
import { buildBlockProps } from "./block-props.ts";
import { useRenderContext } from "./context.ts";
import { useReplica } from "./replica.tsx";
import { emptyText, hasRows } from "../ui/empty-text.ts";
import { datasetUnavailable, UrlAccessContext } from "./dataset-unavailable.ts";
import { RetryOnceLoaded } from "../blocks/chart/recharts-hold.tsx";
import { PartLoadError } from "../lazy/lazy-part.ts";
import { useChartFrame, useChartSupports } from "../blocks/chart/registry.ts";
import { nodeFallback } from "./diagnostics.ts";
import { BlockEnvironmentContext } from "./environment.ts";
import { SlideScopeContext } from "./slide-scope.ts";
import { SettlingFallback } from "./fallbacks.tsx";
import { useInternals } from "./internals.ts";
import { isAsyncBlock } from "./registry-core.ts";
import { PENDING_BLOCKS } from "./registry-pending.ts";
import {
  buildDataRequest,
  detectMissingResolver,
  missingResolverDiagnostic,
  settleInputs,
} from "./request.ts";
import { createStatusMirror } from "./settle-status.ts";
import { hiddenSeriesOf } from "./state.ts";

/** The block the host's slots are told: a replica's own id is internal, so they get the repeat's. */
const toldToSlots = <B extends { id: string }>(
  block: B,
  replica: { repeatId: string } | undefined,
) => (replica ? { ...block, id: replica.repeatId } : block);

/** What the reader is told in place of a block that is over a limit of the document. */
const LIMIT_MESSAGES: ReadonlyMap<
  string,
  "chartLimit" | "chartTooManySeries" | "tableLimit" | "markdownTableLimit" | "repeatLimit"
> = new Map([
  ["charts_limit_exceeded", "chartLimit"],
  ["chart_series_limit_exceeded", "chartTooManySeries"],
  ["table_cells_limit_exceeded", "tableLimit"],
  ["markdown_cells_limit_exceeded", "markdownTableLimit"],
  ["replicas_limit_exceeded", "repeatLimit"],
] as const);

export function BlockFrame({ node, width }: BlockFrameProps & { width: SpanWidth }) {
  const ctx = useRenderContext();
  const internals = useInternals();
  const messages = ctx.messages;
  const replica = useReplica();
  const chart = useChartFrame(node.status === "ok" ? node.block : undefined, node.path);
  if (node.status === "invalid") {
    return (
      <FailedBlockContext.Provider
        value={{ id: node.id ?? node.path, type: node.type ?? "unknown", title: node.title }}
      >
        <BreakTarget path={node.path} blockId={node.id}>
          <Fallback
            kind="invalid"
            title={node.title}
            message={messages[LIMIT_MESSAGES.get(node.reason) ?? "invalidBlock"]}
            blockId={node.id}
          />
        </BreakTarget>
      </FailedBlockContext.Provider>
    );
  }
  // R3: callers filter with visibleNodes() before creating a frame; this only guards a stray call.
  if (visibleNodes([node], ctx.mode, ctx.tier, ctx.state.filters).length === 0) return null;
  return (
    <BlockBoundary
      // a failed chart is tried again with other `chartAdapters`; no other block is
      resetKey={`${internals.documentVersion}|${chart.key}`}
      onCatch={(error) => {
        // R2: once per (document version, node path) for the whole renderer, print copy included; a chart once
        // per adapter as well.
        if (internals.claimRenderEvent(internals.documentVersion, chart.claim))
          ctx.emit({ kind: "render", blockId: node.block.id, error });
      }}
      fallback={(error, retry) => (
        <FailedBlockContext.Provider value={toldToSlots(node.block, replica)}>
          {error instanceof PartLoadError && <RetryOnceLoaded retry={retry} />}
          <BreakTarget path={node.path} blockId={node.block.id}>
            <SettlingFallback
              settleKey={node.path}
              kind="render-error"
              title={node.block.title}
              message={messages.error}
              blockId={node.block.id}
            />
          </BreakTarget>
        </FailedBlockContext.Provider>
      )}
    >
      <CheckedFrame node={node} width={width} />
    </BlockBoundary>
  );
}

/**
 * Carries the break hints of a node that shows a fallback instead of its block element, and the
 * block's DOM id on screen (A-7: an insight ref may point at a block that fell back; the link
 * goes to the fallback display).
 */
function BreakTarget({
  path,
  blockId,
  children,
}: {
  path: string;
  /** An invalid node may have no usable id: then it has no DOM id either. */
  blockId: string | undefined;
  children: ReactNode;
}) {
  const ctx = useRenderContext();
  const id =
    ctx.target === "screen" && blockId !== undefined ? ctx.blockDomId(blockId, path) : undefined;
  return (
    <div id={id} {...breakAttributes(ctx, path)}>
      {children}
    </div>
  );
}

function CheckedFrame({ node, width }: { node: OkBlockNode; width: SpanWidth }) {
  const ctx = useRenderContext();
  const internals = useInternals();
  const messages = ctx.messages;
  const b = node.block;
  const supports = useChartSupports();
  const urlAccess = useContext(UrlAccessContext);
  const thumbnail = useContext(ThumbnailContext);
  const told = toldToSlots(b, useReplica());
  const fb = nodeFallback(ctx.document, node, ctx.registry.custom, supports);
  if (fb?.kind === "unsupported")
    return (
      <FailedBlockContext.Provider value={told}>
        <BreakTarget path={node.path} blockId={b.id}>
          <Fallback
            kind="unsupported"
            title={b.title}
            message={messages.unsupportedBlock}
            blockId={b.id}
          />
        </BreakTarget>
      </FailedBlockContext.Provider>
    );
  if (fb?.kind === "data-error") {
    return (
      <FailedBlockContext.Provider value={told}>
        <BreakTarget path={node.path} blockId={b.id}>
          <SettlingFallback
            settleKey={node.path}
            kind="data-error"
            title={b.title}
            message={messages.error}
            blockId={b.id}
          />
        </BreakTarget>
      </FailedBlockContext.Provider>
    );
  }
  // Seam decision 4: static detection, no store call; it follows the CURRENT resolvers.
  const missing = detectMissingResolver(
    ctx.document,
    b,
    internals.resolverKeys,
    internals.cursorResolverKeys,
    internals.rowsResolverKeys,
  );
  if (missing) {
    // A thumbnail takes the resolvers away on purpose: nothing failed, so no `blockError`.
    return (
      <FailedBlockContext.Provider value={thumbnail ? undefined : told}>
        <BreakTarget path={node.path} blockId={b.id}>
          <SettlingFallback
            settleKey={node.path}
            kind="missing-resolver"
            title={b.title}
            message={messages.missingResolver}
            blockId={b.id}
            shownKey={internals.documentVersion}
            onShown={() =>
              ctx.report(missingResolverDiagnostic(b, missing.datasetKey, missing.sourceKey))
            }
          />
        </BreakTarget>
      </FailedBlockContext.Provider>
    );
  }
  const unavailable = datasetUnavailable({
    document: ctx.document,
    block: b,
    access: urlAccess,
    messages,
  });
  if (unavailable) {
    return (
      <FailedBlockContext.Provider value={told}>
        <BreakTarget path={node.path} blockId={b.id}>
          <SettlingFallback
            settleKey={node.path}
            kind={unavailable.kind}
            title={b.title}
            message={unavailable.message}
            blockId={b.id}
            shownKey={internals.documentVersion}
            onShown={() => ctx.report(unavailable.diagnostic)}
          />
        </BreakTarget>
      </FailedBlockContext.Provider>
    );
  }
  return <DataFrame node={node} width={width} />;
}

function DataFrame({ node, width }: { node: OkBlockNode; width: SpanWidth }) {
  const ctx = useRenderContext();
  const internals = useInternals();
  const b = node.block;
  const replica = useReplica();

  const request = buildDataRequest({
    node,
    document: ctx.document,
    purpose: internals.dataPurpose,
    state: ctx.state,
    setSort: ctx.setSort,
    completeTables: internals.completeTables,
    slides: ctx.mode === "slides",
    replica,
  });
  const data = useDataset(request);
  // What this block says when it has no rows (m8.md 3.1). Blocks without a dataset keep "no data".
  const empty =
    b.dataset === undefined
      ? ctx.messages.empty
      : emptyText(b, { document: ctx.document, state: ctx.state }, ctx.messages, hasRows(data));
  const messages = useMemo(
    () => (empty === ctx.messages.empty ? ctx.messages : { ...ctx.messages, empty }),
    [ctx.messages, empty],
  );

  const isAsync = isAsyncBlock(ctx.registry, node, data);
  const slide = useContext(SlideScopeContext)?.(node);
  const inputs = [
    ...settleInputs({
      block: b,
      datasetKey: request?.datasetKey,
      sort: request?.sort ?? [],
      filters: request?.filters,
      data,
      width,
      mode: ctx.mode,
      target: ctx.target,
      tier: ctx.tier,
      slide,
    }),
    // other `chartAdapters` draw a chart anew: it is not settled until that draw has reported
    useChartFrame(b, node.path).key,
  ];
  const rawSettle = useBlockSettle(node.path, isAsync, inputs);
  const { attach, reportSettled } = useSettleMirror(rawSettle, isAsync, inputs);

  // Rev 3 H2: the overlay (notes, edit UI) is read BEFORE the props are built, because a
  // provisional edit overrides the block's props in both trees.
  const overlay = useBlockOverlay(node);
  const props = buildBlockProps(
    node,
    {
      data,
      mode: ctx.mode,
      target: ctx.target,
      tier: ctx.tier,
      format: ctx.formatters,
      reportSettled,
    },
    overlay.propsOverride,
  );
  const widthKey = width.kind === "grid" ? `g${width.span}` : `f${width.width}`;
  // A-7: only the screen tree writes DOM ids (the print copy lives in the same document).
  const domId = ctx.target === "screen" ? ctx.blockDomId(b.id, node.path) : undefined;
  const hiddenSeries = hiddenSeriesOf(ctx.state, b.id);
  const { setHiddenSeries: setHiddenSeriesOf } = ctx;
  const setHiddenSeries = useCallback(
    (names: readonly string[]) => setHiddenSeriesOf(b.id, names),
    [setHiddenSeriesOf, b.id],
  );
  // oxlint-disable react/exhaustive-deps -- `width` is a fresh object per call; `widthKey` is its value
  const env = useMemo<BlockEnvironment>(
    () => ({
      width,
      scrollElement: ctx.scrollElement,
      messages,
      dir: ctx.dir,
      density: ctx.density,
      domId,
      palette: ctx.palette,
      preset: ctx.preset,
      colorCount: ctx.colorCount,
      imageOrigins: ctx.imageOrigins,
      reviewBadge: ctx.reviewBadge,
      hiddenSeries,
      setHiddenSeries,
      slide,
    }),
    [
      widthKey,
      ctx.scrollElement,
      messages,
      ctx.dir,
      ctx.density,
      domId,
      ctx.palette,
      ctx.preset,
      ctx.colorCount,
      ctx.imageOrigins,
      ctx.reviewBadge,
      hiddenSeries,
      setHiddenSeries,
      slide,
    ],
  );
  // oxlint-enable react/exhaustive-deps
  const children = useMemo(
    () => visibleNodes(node.children, ctx.mode, ctx.tier, ctx.state.filters),
    [node, ctx.mode, ctx.tier, ctx.state.filters],
  );

  let content;
  if (b.type === "grid" || b.type === "switch") {
    const C = ctx.registry.containers[b.type];
    content = (
      <C
        {...props}
        childNodes={children}
        renderChild={(n: BlockNode, w: SpanWidth) =>
          visibleNodes([n], ctx.mode, ctx.tier, ctx.state.filters).length > 0 ? (
            <BlockFrame key={n.path} node={n} width={w} />
          ) : null
        }
      />
    );
  } else if (b.type === "stack" || b.type === "section") {
    const C = PENDING_BLOCKS[b.type];
    content = (
      <C
        {...props}
        node={node}
        childNodes={children}
        renderChild={(n: BlockNode, w: SpanWidth) =>
          visibleNodes([n], ctx.mode, ctx.tier, ctx.state.filters).length > 0 ? (
            <BlockFrame key={n.path} node={n} width={w} />
          ) : null
        }
      />
    );
  } else if (b.type === "repeat") {
    content = (
      <Repeat
        node={node}
        width={width}
        // set on slides, for one part of a repeat that is divided over several
        range={slide?.rows}
        renderReplica={(n, w) => <BlockFrame key={n.path} node={n} width={w} />}
      />
    );
  } else if (b.type === "page_break") {
    const C = PENDING_BLOCKS[b.type];
    content = <C />;
  } else if (b.type === "custom") {
    // Custom blocks get only the public props and no built-in environment.
    const C = ctx.registry.custom.get(b.name)?.component;
    content = C ? (
      <BlockEnvironmentContext.Provider value={null}>
        {/* A replica's own id is internal: the host's component gets the repeat's. */}
        <C {...props} block={replica ? { ...props.block, id: replica.repeatId } : props.block} />
      </BlockEnvironmentContext.Provider>
    ) : null;
  } else if (isLeafBlockType(b.type)) {
    const C = ctx.registry.leaves[b.type].component;
    content = <C {...props} />;
  } else {
    // Every kind the schema knows has a branch above (callout / image / divider are drawn leaf blocks
    // like the others). This is for a kind a newer schema adds that this renderer has no branch for.
    const unknown = node.block;
    content = (
      <Fallback
        kind="unsupported"
        title={unknown.title}
        message={ctx.messages.unsupportedBlock}
        blockId={unknown.id}
      />
    );
  }
  const wrapped =
    b.type === "custom" ? (
      content
    ) : (
      <BlockSourceContext.Provider
        value={isLeafBlockType(b.type) ? toldToSlots(b, replica) : undefined}
      >
        <BlockEnvironmentContext.Provider value={env}>{content}</BlockEnvironmentContext.Provider>
      </BlockSourceContext.Provider>
    );
  // The status attribute is a constant "pending" here: React never rewrites it, the mirror owns it.
  return (
    <div
      ref={attach}
      id={domId}
      style={FRAME_STYLE}
      {...{ [ATTR.block]: b.id, [ATTR.blockStatus]: "pending" }}
      {...breakAttributes(ctx, node.path)}
    >
      <FrameShell overlay={overlay}>{wrapped}</FrameShell>
    </div>
  );
}

const FRAME_STYLE: CSSProperties = { display: "flex", flexDirection: "column" };
const CONTENT_STYLE: CSSProperties = { flex: 1, minHeight: 0 };

/**
 * The inside of a block frame (a flex column): `overlay.actions`, then the content area, then
 * `overlay.notes`. The content area is ALWAYS its own element (`flex: 1; min-height: 0`), so a block
 * in a taller grid row fills it, and the frame's children keep the same three slots whether or not
 * an overlay exists: an overlay appearing or disappearing at runtime (the edit slot, notes) never
 * remounts the block. The block's own element is therefore the content area's child, not the frame's:
 * find the frame with `closest("[data-distill-block]")`, not `parentElement`.
 */
export function FrameShell({
  overlay,
  children,
}: {
  overlay: BlockOverlay;
  children?: ReactNode;
}): ReactNode {
  return (
    <>
      {overlay.actions}
      <div style={CONTENT_STYLE}>{overlay.replaceContent ?? children}</div>
      {overlay.notes}
    </>
  );
}

/**
 * Mirrors the block's settle status on the block element (`data-distill-status`). `useBlockSettle`
 * hides it (a non-async block settles by itself), so the frame owns the signal: it wraps
 * `reportSettled` and settles non-async blocks itself after commit. Changed inputs reset it to
 * "pending". DOCUMENTED DIVERGENCE: the LAST explicit `reportSettled` of the block wins here (a ref
 * table that failed and recovers on retry leaves "error"), and the frame's automatic "success"
 * for a non-async block never overwrites an explicit report for the same inputs. Readiness and
 * `data-distill-errors` keep the controller's first-status-per-inputs rule. The attribute is written through the element (a ref), NOT React state: a settle
 * never re-renders the frame, so a container's subtree does not re-render after commit because
 * of the mirror.
 */
function useSettleMirror(
  rawSettle: (status: SettleStatus) => void,
  isAsync: boolean,
  inputs: readonly unknown[],
) {
  const [mirror] = useState(() => createStatusMirror(ATTR.blockStatus));
  mirror.track(inputs);
  // Derived from the function `useBlockSettle` returned for THESE inputs: its identity follows
  // them, and a late report of an old render is recorded under its own (old) inputs, which the
  // mirror drops.
  // oxlint-disable react/exhaustive-deps, react/use-memo -- `inputs` is a fixed-length list compared element by element, so it is spread into the dependency list
  const reportSettled = useMemo(
    () => (status: SettleStatus) => {
      rawSettle(status);
      mirror.report(status, inputs);
    },
    [rawSettle, mirror, ...inputs],
  );
  // oxlint-enable react/exhaustive-deps, react/use-memo
  useEffect(() => {
    // After the block's own effects (children first): a status it reported for these inputs wins.
    if (isAsync) mirror.sync(inputs);
    else mirror.settleAuto(inputs);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- inputs is a fixed-length list compared element by element
  }, [isAsync, mirror, ...inputs]);
  return { attach: mirror.attach, reportSettled };
}
