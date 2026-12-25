// The off-screen stage heights are read from (m4.md 3.1). The blocks in it must leave no trace: no
// settle keys (a readiness provider of its own), no render events or diagnostics, no DOM ids, not in
// the accessibility tree, and gone once the plan exists. A custom block may still be loading when it
// mounts, so requests holding one are read when the stage's own readiness says so, or after a
// bounded wait. A block still unsettled then is watched by a stage of its own (`background`), which
// stays until it has settled and can be read: for good, if it never does, and while the deck is
// hidden. A block already known to be late has a readiness provider to itself, so that no pass waits
// for it on behalf of another block.
import { drawnBlock, ReplicaProvider } from "../renderer/replica.tsx";
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { presentText } from "../blocks/present-text.ts";
import type { SectionNumbers } from "../containers/section-numbering.ts";
import { MAX_TIMER_MS } from "../ready/controller.ts";
import { normalizeTimeout, ReadinessProvider } from "../ready/index.tsx";
import { BlockFrame } from "../renderer/block-frame.tsx";
import type { SlotBlockSource } from "../renderer/slots.tsx";
import { BlockSourceContext } from "../ui/block-slots.tsx";
import { Card } from "../ui/card.tsx";
import { RenderContext, useRenderContext } from "../renderer/context.ts";
import { InternalsContext, useInternals } from "../renderer/internals.ts";
import { SlideHeading } from "./heading.tsx";
import { unsettledLog } from "./late.ts";
import type { MeasureReplica } from "./plan/index.ts";
import { replicaTitle } from "./plan/replicas.ts";
import { spanFor } from "./span.ts";
import { COLUMNS, CONTENT_WIDTH_PX, GAP_PX } from "./plan/constants.ts";
import { shareOfWidth, slideSpanOf } from "./table-width.ts";
import { SlideWidthContext } from "../renderer/slide-scope.ts";

export interface MeasureRequest {
  key: string;
  node: BlockNode;
  /** `header`: how much taller the `blockHeader` slot draws a header than the default is. */
  kind: "block" | "heading" | "header";
  width: number;
  /** A custom block that was late before: read without waiting for it. */
  noWait?: boolean;
  /** `node` is this replica of a `repeat`: it is drawn over the rows of its value. */
  replica?: MeasureReplica;
}

const noop = () => {};
const NO_ORIGINS: readonly string[] = [];
const STAGE_WIDTH_PX = 1280;
/** The longest one wait for a custom block to settle; the deck's deadline bounds all of them. */
const SETTLE_WAIT_MS = 3000;

/** `performance.now()` times: the last moment to wait to, and when the renderer's timeout fires. */
export interface Deadline {
  at: number;
  end: number;
}

/** The milliseconds left to wait; endless without a deadline, or once the renderer has given up. */
function timeLeft(deadline: Deadline | undefined): number {
  const now = performance.now();
  return !deadline || now >= deadline.end ? Infinity : deadline.at - now;
}

/** Keeps what it holds out of the stage's readiness. */
function Unwaited({ children }: { children: ReactNode }): ReactNode {
  const root = useRef<HTMLElement>(null);
  return (
    <ReadinessProvider
      generationKey="slides-unwaited"
      timeout={MAX_TIMER_MS}
      rootRef={root}
      onReady={noop}
      onTimeout={noop}
    >
      {children}
    </ReadinessProvider>
  );
}

/** A header alone, in an empty card: as the `blockHeader` slot draws it, then as the default. */
function HeaderProbe({ node, replica }: Pick<MeasureRequest, "node" | "replica">): ReactNode {
  const { title, description } = (node as OkBlockNode).block as {
    title?: string;
    description?: string;
  };
  const card = (
    <Card title={presentText(title)} description={presentText(description)}>
      {null}
    </Card>
  );
  return (
    <>
      {/* A replica's own id is internal: the slot is told the repeat's, as on the slide. */}
      <BlockSourceContext.Provider
        value={{
          ...((node as OkBlockNode).block as SlotBlockSource),
          ...(replica ? { id: (replica.repeat.block as { id: string }).id } : {}),
        }}
      >
        {card}
      </BlockSourceContext.Provider>
      {card}
    </>
  );
}

const PX_PER_COLUMN = (CONTENT_WIDTH_PX + GAP_PX) / COLUMNS;

/** The block of a request, a replica inside its scope. */
function Measured({ request }: { request: MeasureRequest }): ReactNode {
  const { node, width, replica } = request;
  const { document, formatters, state } = useRenderContext();
  const frame = (drawn: BlockNode) => (
    <BlockFrame node={drawn} width={{ kind: "grid", span: spanFor(width) }} />
  );
  if (!replica) {
    // Asked at another width than the document gives (an opened row): a repeat in it divides that one.
    const id = node.status === "ok" ? node.block.id : undefined;
    const share = id === undefined ? undefined : slideSpanOf(document.root, id, state.switch);
    const planned = shareOfWidth(width);
    return (
      <SlideWidthContext.Provider
        value={
          share === undefined || Math.abs(share - planned) * PX_PER_COLUMN <= 1
            ? undefined
            : { node, share: planned }
        }
      >
        {frame(node)}
      </SlideWidthContext.Provider>
    );
  }
  // The replica's title as the repeat's view writes it: the value formatted as its column.
  const { dataset: id } = replica.repeat.block as { dataset?: string };
  const entry = document.datasets[id!];
  const dataset = entry?.status === "ok" ? entry.dataset : {};
  const title = replicaTitle(replica.replica.value, dataset, replica.by, formatters.cell);
  return (
    <ReplicaProvider {...replica} title={title}>
      {frame}
    </ReplicaProvider>
  );
}

/** Whether the block is, or holds, a custom block: its height may arrive after it mounts. */
export function holdsCustom(node: BlockNode): boolean {
  return (
    node.status === "ok" &&
    (drawnBlock(node.block).type === "custom" || node.children.some(holdsCustom))
  );
}

export function MeasureStage({
  requests,
  numbers,
  deadline,
  background = false,
  onMeasured,
}: {
  requests: readonly MeasureRequest[];
  /** Section numbers, for the headings. */
  numbers: SectionNumbers;
  /** Past `at` nothing is waited for, unless the renderer's timeout has fired too. */
  deadline?: Deadline;
  /** Waits for as long as the blocks take, and reports only settled heights it could read. */
  background?: boolean;
  /**
   * NaN for a height that could not be read (no layout). `late` names the requests read before
   * their custom blocks had settled.
   */
  onMeasured(values: ReadonlyMap<string, number>, late: ReadonlySet<string>): void;
}): ReactNode {
  const ctx = useRenderContext();
  const internals = useInternals();
  const stage = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLElement | null>(null);
  /** A watched block settled while the stage had no layout. */
  const [unread, setUnread] = useState(false);
  /** The blocks still unsettled when the wait ran out. */
  const [unsettled] = useState(unsettledLog);
  // Every set of requests is a generation of its own: blocks that stay mounted carry their status.
  const generations = useRef(0);
  // How long this set may wait: what is left until the deadline, at most.
  const { generation, wait, expired } = useMemo(() => {
    const left = timeLeft(deadline);
    const half = normalizeTimeout(internals.readyTimeout) / 2;
    return {
      generation: `slides-measure-${++generations.current}`,
      wait: background ? MAX_TIMER_MS : Math.max(0, Math.min(SETTLE_WAIT_MS, half, left)),
      expired: !background && left <= 0,
    };
    // Fixed for one set of requests: a deadline or a clock that moves on restarts nothing.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [requests]);
  // One fixed environment for both targets, so screen and print plan alike.
  const measuring = useMemo(
    () => ({
      ...ctx,
      target: "screen" as const,
      tier: "wide" as const,
      density: "comfortable" as const,
      editable: false,
      imageOrigins: NO_ORIGINS,
      report: noop,
      emit: noop,
      blockDomId: () => undefined,
    }),
    [ctx],
  );
  const silent = useMemo(() => ({ ...internals, claimRenderEvent: () => false }), [internals]);
  // React 18 has no `inert` prop.
  const attach = useCallback((el: HTMLDivElement | null) => el?.setAttribute("inert", ""), []);

  const read = useCallback(() => {
    const root = stage.current;
    if (!root) return;
    // A transformed ancestor scales the rectangles; the layout width does not.
    const shown = root.getBoundingClientRect().width;
    const scale = shown > 0 ? root.offsetWidth / shown : 0;
    // A hidden deck: a watched block has no height to report until the deck is shown.
    if (background && scale === 0) return setUnread(true);
    const values = new Map<string, number>();
    const late = new Set<string>();
    for (const [i, el] of Array.from(root.children).entries()) {
      const { key, node, kind } = requests[i]!;
      const tall = (part: Element) =>
        scale > 0 ? Math.ceil(part.getBoundingClientRect().height * scale) : Number.NaN;
      let height = kind === "header" ? tall(el.children[0]!) - tall(el.children[1]!) : tall(el);
      // A block that never settled keeps at least the height the document reserves for it.
      const early =
        kind === "block" &&
        holdsCustom(node) &&
        (expired || requests[i]!.noWait || unsettled.covers(node.path));
      if (early && node.status === "ok") {
        height = Math.max(height, node.block.layout?.minHeight ?? 0);
        late.add(key);
      }
      values.set(key, height);
    }
    // A watched block that timed out after all (the longest timer ends too) has no height to report.
    if (!background || late.size === 0) onMeasured(values, late);
  }, [requests, expired, background, unsettled, onMeasured]);
  useLayoutEffect(() => {
    const root = stage.current;
    if (!unread || !root || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(() => {
      if (root.offsetWidth > 0) read();
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [unread, read]);
  const waits =
    !expired && requests.some((r) => r.kind === "block" && !r.noWait && holdsCustom(r.node));
  useLayoutEffect(() => {
    unsettled.reset();
    if (!waits) read();
  }, [waits, read, unsettled]);

  return (
    <div
      ref={attach}
      aria-hidden="true"
      style={{
        position: "absolute",
        width: 0,
        height: 0,
        overflow: "hidden",
        visibility: "hidden",
      }}
    >
      <ReadinessProvider
        generationKey={generation}
        timeout={wait}
        rootRef={rootRef}
        onReady={() => {
          if (waits) read();
        }}
        onTimeout={unsettled.add}
      >
        <InternalsContext.Provider value={silent}>
          <RenderContext.Provider value={measuring}>
            <div ref={stage} data-distill-slide-stage="" style={{ width: STAGE_WIDTH_PX }}>
              {requests.map((r) => (
                // `flow-root`: child margins stay inside the measured box.
                <div key={r.key} style={{ width: r.width, display: "flow-root" }}>
                  {r.kind === "heading" ? (
                    <SlideHeading section={r.node as OkBlockNode} numbers={numbers} />
                  ) : r.kind === "header" ? (
                    <HeaderProbe node={r.node} replica={r.replica} />
                  ) : r.noWait ? (
                    <Unwaited>
                      <Measured request={r} />
                    </Unwaited>
                  ) : (
                    <Measured request={r} />
                  )}
                </div>
              ))}
            </div>
          </RenderContext.Provider>
        </InternalsContext.Provider>
      </ReadinessProvider>
    </div>
  );
}
