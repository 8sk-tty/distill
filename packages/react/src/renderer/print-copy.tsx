import { useCallback, useEffect, useMemo, useRef } from "react";
import { ATTR, type RenderContextValue } from "../internal/contracts.ts";
import { ReadinessProvider } from "../ready/index.tsx";
import { RendererBody } from "./body.tsx";
import {
  InternalsContext,
  PRINT_COPY_ATTR,
  useInternals,
  type RendererInternals,
} from "./internals.ts";
import { RenderContext, useRenderContext } from "./context.ts";
import { analyzeCapabilities, timeoutDiagnostics } from "./diagnostics.ts";
import { buildGenerationKey } from "./stability.ts";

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
  const copyCtx = useMemo<RenderContextValue>(
    () => ({ ...ctx, mode: "report", target: "print", tier: "print" }),
    [ctx],
  );
  const copyInternals = useMemo<RendererInternals>(
    () => ({ ...internals, dataPurpose: "print" }),
    [internals],
  );
  const generationKey = buildGenerationKey({
    version: internals.documentVersion,
    mode: "report",
    target: "print",
    tier: "print",
    state: ctx.state,
  });
  const onReady = useCallback(() => {}, []);
  const onTimeout = useCallback(
    (keys: string[]) => {
      for (const d of timeoutDiagnostics(ctx.document, keys)) ctx.report(d);
    },
    [ctx],
  );
  // The copy shows blocks that are visible only in report mode, which the screen's diagnostics
  // (computed for its own mode) never saw. report() drops what the screen already sent.
  // oxlint-disable react/exhaustive-deps -- the fields that are read are the dependencies; `ctx` itself is a new object on every render
  useEffect(() => {
    for (const d of analyzeCapabilities(ctx.document, "report", ctx.registry.custom).diagnostics)
      ctx.report(d);
  }, [ctx.document, ctx.registry, ctx.report]);
  // oxlint-enable react/exhaustive-deps
  return (
    <div
      ref={rootRef}
      className="ds-root"
      {...{
        [PRINT_COPY_ATTR]: "",
        [ATTR.mode]: "report",
        [ATTR.target]: "print",
        [ATTR.tier]: "print",
        [ATTR.theme]: ctx.theme,
      }}
    >
      <RenderContext.Provider value={copyCtx}>
        <InternalsContext.Provider value={copyInternals}>
          <ReadinessProvider
            generationKey={generationKey}
            timeout={internals.readyTimeout}
            rootRef={rootRef}
            onReady={onReady}
            onTimeout={onTimeout}
          >
            <RendererBody />
          </ReadinessProvider>
        </InternalsContext.Provider>
      </RenderContext.Provider>
    </div>
  );
}
