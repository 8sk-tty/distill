// The off-screen stage heights are read from (m4.md 3.1). The blocks in it must leave no trace: no
// settle keys (a readiness provider of its own), no render events or diagnostics, no DOM ids, not in
// the accessibility tree, and gone once the plan exists. A custom block may still be loading when it
// mounts, so requests holding one are read when the stage's own readiness says so, or after a
// bounded wait.
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import { useCallback, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import type { SectionNumbers } from "../containers/section-numbering.ts";
import { ReadinessProvider } from "../ready/index.tsx";
import { BlockFrame } from "../renderer/block-frame.tsx";
import { RenderContext, useRenderContext } from "../renderer/context.ts";
import { InternalsContext, useInternals } from "../renderer/internals.ts";
import { SlideHeading } from "./heading.tsx";
import { spanFor } from "./span.ts";

export interface MeasureRequest {
  key: string;
  node: BlockNode;
  kind: "block" | "heading";
  width: number;
}

const noop = () => {};
const NO_ORIGINS: readonly string[] = [];
const STAGE_WIDTH_PX = 1280;
/** The longest one wait for a custom block to settle; the deck's deadline bounds all of them. */
const SETTLE_WAIT_MS = 3000;

/** The milliseconds until a `performance.now()` deadline; endless without one. */
const timeLeft = (deadline: number | undefined): number =>
  deadline === undefined ? Infinity : deadline - performance.now();

/** Whether the block is, or holds, a custom block: its height may arrive after it mounts. */
export function holdsCustom(node: BlockNode): boolean {
  return node.status === "ok" && (node.block.type === "custom" || node.children.some(holdsCustom));
}

export function MeasureStage({
  requests,
  numbers,
  deadline,
  onMeasured,
}: {
  requests: readonly MeasureRequest[];
  /** Section numbers, for the headings. */
  numbers: SectionNumbers;
  /** The `performance.now()` past which nothing is waited for. */
  deadline: number | undefined;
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
  /** The paths of the blocks still unsettled when the wait ran out. */
  const unsettled = useRef<readonly string[]>([]);
  // Every set of requests is a generation of its own: blocks that stay mounted carry their status.
  const generations = useRef(0);
  // How long this set may wait: what is left until the deadline, at most.
  const { generation, wait, expired } = useMemo(() => {
    const left = timeLeft(deadline);
    return {
      generation: `slides-measure-${++generations.current}`,
      wait: Math.max(0, Math.min(SETTLE_WAIT_MS, internals.readyTimeout / 2, left)),
      expired: left <= 0,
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
    const values = new Map<string, number>();
    const late = new Set<string>();
    for (const [i, el] of Array.from(root.children).entries()) {
      const { key, node, kind } = requests[i]!;
      let height = scale > 0 ? Math.ceil(el.getBoundingClientRect().height * scale) : Number.NaN;
      // A block that never settled keeps at least the height the document reserves for it.
      const early =
        kind === "block" &&
        holdsCustom(node) &&
        (expired ||
          unsettled.current.some((path) => path === node.path || path.startsWith(`${node.path}.`)));
      if (early && node.status === "ok") {
        height = Math.max(height, node.block.layout?.minHeight ?? 0);
        late.add(key);
      }
      values.set(key, height);
    }
    onMeasured(values, late);
  }, [requests, expired, onMeasured]);
  const waits = !expired && requests.some((r) => r.kind === "block" && holdsCustom(r.node));
  useLayoutEffect(() => {
    unsettled.current = [];
    if (!waits) read();
  }, [waits, read]);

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
        onTimeout={(keys) => {
          unsettled.current = keys;
        }}
      >
        <InternalsContext.Provider value={silent}>
          <RenderContext.Provider value={measuring}>
            <div ref={stage} data-distill-slide-stage="" style={{ width: STAGE_WIDTH_PX }}>
              {requests.map((r) => (
                // `flow-root`: child margins stay inside the measured box.
                <div key={r.key} style={{ width: r.width, display: "flow-root" }}>
                  {r.kind === "heading" ? (
                    <SlideHeading section={r.node as OkBlockNode} numbers={numbers} />
                  ) : (
                    <BlockFrame node={r.node} width={{ kind: "grid", span: spanFor(r.width) }} />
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
