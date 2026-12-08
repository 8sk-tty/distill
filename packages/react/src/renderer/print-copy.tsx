import { useCallback, useMemo, useRef } from "react";
import { ATTR, type RenderContextValue } from "../internal/contracts.ts";
import { visibleNodes } from "../layout/index.ts";
import { ReadinessProvider } from "../ready/index.tsx";
import { BlockFrame } from "./block-frame.tsx";
import { InternalsContext, PRINT_COPY_ATTR, useInternals, type RendererInternals } from "./internals.ts";
import { RenderContext, useRenderContext } from "./context.ts";
import { timeoutDiagnostics } from "./diagnostics.ts";
import { buildGenerationKey } from "./stability.ts";
import { rootWidth } from "./root.ts";

/**
 * The document as the print pipeline renders it (seam decision 6): mode report, target print,
 * tier print, same data store and state, inside its OWN element with its OWN readiness
 * provider. The screen root's readiness and error count never see this copy, and
 * `data-distill-ready` / `data-distill-errors` appear on this wrapper when the copy settled.
 * Mounted only while the pipeline asks for it (`pipeline.portal`).
 */
export function PrintCopy() {
  const ctx = useRenderContext();
  const internals = useInternals();
  const rootRef = useRef<HTMLDivElement>(null);
  const copyCtx = useMemo<RenderContextValue>(() => ({ ...ctx, mode: "report", target: "print", tier: "print" }), [ctx]);
  const copyInternals = useMemo<RendererInternals>(() => ({ ...internals, dataPurpose: "print" }), [internals]);
  const generationKey = buildGenerationKey({ version: internals.documentVersion, mode: "report", target: "print", state: ctx.state });
  const onReady = useCallback(() => {}, []);
  const onTimeout = useCallback(
    (keys: string[]) => {
      for (const d of timeoutDiagnostics(ctx.document, keys)) ctx.report(d);
    },
    [ctx],
  );
  const roots = visibleNodes([ctx.document.root], "report");
  return (
    <div
      ref={rootRef}
      className="ds-root"
      {...{ [PRINT_COPY_ATTR]: "", [ATTR.mode]: "report", [ATTR.target]: "print", [ATTR.tier]: "print", [ATTR.theme]: ctx.theme }}
    >
      <RenderContext.Provider value={copyCtx}>
        <InternalsContext.Provider value={copyInternals}>
          <ReadinessProvider generationKey={generationKey} timeout={internals.readyTimeout} rootRef={rootRef} onReady={onReady} onTimeout={onTimeout}>
            {roots.map((n) => (
              <BlockFrame key={n.path} node={n} width={rootWidth(n, "report", "print")} />
            ))}
          </ReadinessProvider>
        </InternalsContext.Provider>
      </RenderContext.Provider>
    </div>
  );
}
