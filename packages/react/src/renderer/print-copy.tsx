import { useCallback, useContext, useEffect, useMemo, useRef, type CSSProperties } from "react";
import { ATTR, type DataRequest, type RenderContextValue } from "../internal/contracts.ts";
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
import { ChartAdaptersContext, useChartSupports } from "../blocks/chart/registry.ts";
import { analyzeCapabilities, timeoutDiagnostics } from "./diagnostics.ts";
import { buildGenerationKey } from "./stability.ts";

export interface PrintCopyProps {
  mode: "report" | "slides";
  purpose: DataRequest["purpose"];
  /**
   * Called when the copy is ready, with the keys of its failed and timed-out blocks, and again whenever
   * the failing blocks change. Given by a tree that joins the copy to the root's readiness (the page
   * preview).
   */
  onErrorKeys?(keys: readonly string[]): void;
}

const NO_DOM_ID = (): undefined => undefined;

/**
 * The document as the print pipeline renders it (seam decision 6): target print, tier print, same
 * data store and state, inside its OWN element with its OWN readiness
 * provider; `data-distill-ready` / `data-distill-errors` appear on this wrapper when the copy settled.
 * The print pipeline mounts it only while it asks for it (`pipeline.portal`), and the screen root
 * never sees that one. The page preview gets its errors through `onErrorKeys` and counts them.
 *
 * `mode` is "report" (also for a dashboard) or "slides". `purpose` is "print" for a real print; a
 * tree drawn on screen (the page preview) passes "screen", which also makes tables fetch every row
 * they print (m4.md 3.2).
 */
export function PrintCopy({ mode, purpose, onErrorKeys }: PrintCopyProps) {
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
      mode,
      target: "print",
      tier: "print",
      palette: printTheme.palette,
      preset: printTheme.preset,
      colorCount: printTheme.colorCount,
      density: "comfortable",
      presenting: false,
      editable: false,
      onBlockEdit: undefined,
      blockDomId: NO_DOM_ID,
    }),
    [ctx, mode, printTheme],
  );
  const copyInternals = useMemo<RendererInternals>(
    () => ({
      ...internals,
      dataPurpose: purpose,
      completeTables: internals.completeTables || purpose === "screen",
    }),
    [internals, purpose],
  );
  const generationKey = buildGenerationKey({
    version: internals.documentVersion,
    mode,
    target: "print",
    state: ctx.state,
    adapters: useContext(ChartAdaptersContext),
  });
  const onReady = useCallback(() => {}, []);
  const onTimeout = useCallback(
    (keys: string[]) => {
      for (const d of timeoutDiagnostics(ctx.document, keys)) ctx.report(d);
    },
    [ctx],
  );
  const supports = useChartSupports();
  // The copy shows blocks that are visible only in its mode, which the screen's diagnostics
  // (computed for its own mode) never saw. report() drops what the screen already sent.
  // oxlint-disable react/exhaustive-deps -- the fields that are read are the dependencies; `ctx` itself is a new object on every render
  useEffect(() => {
    const { custom } = ctx.registry;
    const found = analyzeCapabilities(ctx.document, mode, custom, undefined, supports);
    for (const d of found.diagnostics) ctx.report(d);
  }, [ctx.document, ctx.registry, ctx.report, mode, supports]);
  // oxlint-enable react/exhaustive-deps
  return (
    <div
      ref={rootRef}
      className="ds-root"
      style={printTheme.style as CSSProperties}
      {...{
        [PRINT_COPY_ATTR]: "",
        [ATTR.mode]: mode,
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
            onErrorKeys={onErrorKeys}
          >
            {/* The dashboard's printout has no table of contents (m4.md 3.8). */}
            <RendererBody toc={ctx.mode !== "dashboard"} />
          </ReadinessProvider>
        </InternalsContext.Provider>
      </RenderContext.Provider>
    </div>
  );
}
