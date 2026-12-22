// The off-screen stage heights are read from (m4.md 3.1). The blocks in it must leave no trace: no
// settle keys (a readiness provider of its own), no render events or diagnostics, no DOM ids, not in
// the accessibility tree, and gone once the plan exists.
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import { useCallback, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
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

export function MeasureStage({
  requests,
  onMeasured,
}: {
  requests: readonly MeasureRequest[];
  /** NaN for a height that could not be read (no layout). */
  onMeasured(values: ReadonlyMap<string, number>): void;
}): ReactNode {
  const ctx = useRenderContext();
  const internals = useInternals();
  const stage = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLElement | null>(null);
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

  useLayoutEffect(() => {
    const root = stage.current;
    if (!root) return;
    // A transformed ancestor scales the rectangles; the layout width does not.
    const shown = root.getBoundingClientRect().width;
    const scale = shown > 0 ? root.offsetWidth / shown : 0;
    const values = new Map<string, number>();
    for (const [i, el] of Array.from(root.children).entries())
      values.set(
        requests[i]!.key,
        scale > 0 ? Math.ceil(el.getBoundingClientRect().height * scale) : Number.NaN,
      );
    onMeasured(values);
  }, [requests, onMeasured]);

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
        generationKey="slides-measure"
        timeout={internals.readyTimeout}
        rootRef={rootRef}
        onReady={noop}
        onTimeout={noop}
      >
        <InternalsContext.Provider value={silent}>
          <RenderContext.Provider value={measuring}>
            <div ref={stage} data-distill-slide-stage="" style={{ width: STAGE_WIDTH_PX }}>
              {requests.map((r) => (
                // `flow-root`: child margins stay inside the measured box.
                <div key={r.key} style={{ width: r.width, display: "flow-root" }}>
                  {r.kind === "heading" ? (
                    <SlideHeading section={r.node as OkBlockNode} />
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
