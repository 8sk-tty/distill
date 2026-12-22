// The off-screen stage heights are read from (m4.md 3.1). The blocks in it must leave no trace: no
// settle keys (a readiness provider of its own), no render events or diagnostics, no DOM ids, not in
// the accessibility tree, and gone once the plan exists. A custom block may still be loading when it
// mounts, so requests holding one are read when the stage's own readiness says so.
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
/** The longest wait for a custom block to settle: well inside the renderer's own ready timeout. */
const SETTLE_WAIT_MS = 3000;

/** Whether the block is, or holds, a custom block: its height may arrive after it mounts. */
export function holdsCustom(node: BlockNode): boolean {
  return node.status === "ok" && (node.block.type === "custom" || node.children.some(holdsCustom));
}

export function MeasureStage({
  requests,
  numbers,
  onMeasured,
}: {
  requests: readonly MeasureRequest[];
  /** Section numbers, for the headings. */
  numbers: SectionNumbers;
  /** NaN for a height that could not be read (no layout). */
  onMeasured(values: ReadonlyMap<string, number>): void;
}): ReactNode {
  const ctx = useRenderContext();
  const internals = useInternals();
  const stage = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLElement | null>(null);
  const timedOut = useRef(false);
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
    for (const [i, el] of Array.from(root.children).entries()) {
      const { key, node } = requests[i]!;
      let height = scale > 0 ? Math.ceil(el.getBoundingClientRect().height * scale) : Number.NaN;
      // A block that never settled keeps at least the height the document reserves for it.
      if (timedOut.current && node.status === "ok" && holdsCustom(node))
        height = Math.max(height, node.block.layout?.minHeight ?? 0);
      values.set(key, height);
    }
    onMeasured(values);
  }, [requests, onMeasured]);
  const waits = requests.some((r) => r.kind === "block" && holdsCustom(r.node));
  useLayoutEffect(() => {
    timedOut.current = false;
    if (!waits) read();
  }, [waits, read]);
  // Every set of requests is a generation of its own: blocks that stay mounted carry their status.
  const generations = useRef(0);
  // oxlint-disable-next-line react/exhaustive-deps -- `requests` is what starts a new generation
  const generation = useMemo(() => `slides-measure-${++generations.current}`, [requests]);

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
        timeout={Math.min(SETTLE_WAIT_MS, internals.readyTimeout / 2)}
        rootRef={rootRef}
        onReady={() => {
          if (waits) read();
        }}
        onTimeout={() => {
          timedOut.current = true;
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
