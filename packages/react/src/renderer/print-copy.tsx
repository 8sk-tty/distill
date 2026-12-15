import { useCallback, useEffect, useMemo, useRef, type CSSProperties } from "react";
import { ATTR, type RenderContextValue } from "../internal/contracts.ts";
import { ReadinessProvider } from "../ready/index.tsx";
import { resolveRootTheme, useColorScheme } from "../theme/index.ts";
import { rootAttributes } from "./root.ts";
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

const NO_DOM_ID = (): undefined => undefined;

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
  // The print tree has its own theme (always light), never shows the edit UI or presenting state,
  // ignores density and writes no DOM ids (the screen tree already did). Spelled out one by one so
  // a new context field is a deliberate decision here, not an accident of the spread.
  const printTheme = useMemo(
    () => resolveRootTheme({ ...internals.themeInput, target: "print" }),
    [internals.themeInput],
  );
  const scheme = useColorScheme(printTheme.colorScheme);
  const copyCtx = useMemo<RenderContextValue>(
    () => ({
      ...ctx,
      mode: "report",
      target: "print",
      tier: "print",
      palette: printTheme.palette,
      density: "comfortable",
      presenting: false,
      editable: false,
      onBlockEdit: undefined,
      blockDomId: NO_DOM_ID,
    }),
    [ctx, printTheme],
  );
  const copyInternals = useMemo<RendererInternals>(
    () => ({ ...internals, dataPurpose: "print" }),
    [internals],
  );
  const generationKey = buildGenerationKey({
    version: internals.documentVersion,
    mode: "report",
    target: "print",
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
      style={printTheme.style as CSSProperties}
      {...{
        [PRINT_COPY_ATTR]: "",
        [ATTR.mode]: "report",
        [ATTR.target]: "print",
        [ATTR.tier]: "print",
        [ATTR.theme]: ctx.theme,
        ...rootAttributes({ dir: ctx.dir, density: "comfortable", scheme }),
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
