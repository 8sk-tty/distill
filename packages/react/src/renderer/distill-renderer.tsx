// STUB (stage 0). Owner from stage 1: T1.1. Keep the exported component, props and handle,
// and the calls into the print seams (stage 2 implements them without editing this folder).
import { safeParseDocument } from "@8sk-tty/distill-schema";
import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from "react";
import { DataProvider } from "../data/index.tsx";
import { createFormatters, getMessages } from "../i18n/index.ts";
import { DEFAULT_READY_TIMEOUT_MS } from "../internal/constants.ts";
import { ATTR, type RenderContextValue } from "../internal/contracts.ts";
import { useTier } from "../layout/index.ts";
import { useBrowserPrintSnapshot } from "../print/fallback/index.ts";
import { usePrintingMarker, usePrintPipeline } from "../print/pipeline/seams.ts";
import { ReadinessProvider } from "../ready/index.tsx";
import type { BlockDefinition, DistillHandle, DistillRendererProps, DistillState, Resolver } from "../types.ts";
import { Fallback } from "../ui/index.tsx";
import { VERSION } from "../version.ts";
import { BlockFrame } from "./block-frame.tsx";
import { RenderContext } from "./context.ts";
import { createRegistry } from "./registry.ts";

const EMPTY_STATE: DistillState = { switch: {}, sort: {} };
const NO_BLOCKS: readonly BlockDefinition[] = [];

/** R1: keeps the previous array while its elements are the same. */
function useStableArray<T>(next: readonly T[]): readonly T[] {
  const ref = useRef(next);
  const prev = ref.current;
  if (prev.length !== next.length || prev.some((v, i) => !Object.is(v, next[i]))) ref.current = next;
  return ref.current;
}

export const DistillRenderer = forwardRef<DistillHandle, DistillRendererProps>(function DistillRenderer(props, ref) {
  const { document: input, mode = "dashboard", target = "screen", theme = "default", locale } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const blocks = useStableArray(props.blocks ?? NO_BLOCKS);
  // R1: resolvers are read through a ref; a new object identity never refetches.
  const resolversRef = useRef<Record<string, Resolver>>({});
  resolversRef.current = props.resolvers ?? {};
  const registry = useMemo(() => createRegistry(blocks), [blocks]);
  const result = useMemo(() => safeParseDocument(input, { rendererVersion: VERSION, blocks }), [input, blocks]);
  const [inner, setInner] = useState<DistillState>({ ...EMPTY_STATE, ...props.defaultState });
  const state = props.state ?? inner;
  const setState = (next: DistillState) => {
    if (!props.state) setInner(next);
    props.onStateChange?.(next);
  };
  const browserPrint = useBrowserPrintSnapshot();
  const effectiveTarget = browserPrint ? "print" : target;
  const tier = useTier(rootRef, effectiveTarget);
  const effectiveMode = mode === "slides" ? "report" : mode;
  usePrintingMarker(target === "print");
  const pipeline = usePrintPipeline({ rootRef, renderPrintTree: () => null });
  useImperativeHandle(ref, () => ({ print: pipeline.print, getState: () => state }), [pipeline.print, state]);
  // R1: state compared by value; document by identity.
  const generationKey = `${effectiveMode}|${effectiveTarget}|${JSON.stringify(state)}`;

  if (!result.success) {
    return (
      <div ref={rootRef} {...{ [ATTR.root]: "" }} className={props.className}>
        <Fallback kind="invalid" message={getMessages(locale ?? "en").invalidBlock} />
      </div>
    );
  }
  const doc = result.document;
  const formatters = createFormatters({ locale, meta: doc.meta });
  const ctx: RenderContextValue = {
    document: doc,
    mode: effectiveMode,
    target: effectiveTarget,
    theme,
    tier,
    formatters,
    state,
    setSwitch: (id, c) => setState({ ...state, switch: { ...state.switch, [id]: c } }),
    setSort: (id, s) => setState({ ...state, sort: { ...state.sort, [id]: s } }),
    registry,
    report: () => {},
    emit: (e) => props.onError?.(e),
    scrollElement: props.scrollElement,
  };
  return (
    <div
      ref={rootRef}
      className={["ds-root", props.className].filter(Boolean).join(" ")}
      {...{ [ATTR.root]: "", [ATTR.mode]: effectiveMode, [ATTR.target]: effectiveTarget, [ATTR.tier]: tier, [ATTR.theme]: theme }}
    >
      <RenderContext.Provider value={ctx}>
        <DataProvider options={{ datasets: doc.datasets, resolvers: resolversRef.current, onResolverError: () => {}, report: () => {} }}>
          <ReadinessProvider
            generationKey={[input, generationKey]}
            timeout={props.readyTimeout ?? DEFAULT_READY_TIMEOUT_MS}
            rootRef={rootRef}
            onReady={(info) => props.onReady?.(info)}
            onTimeout={() => {}}
          >
            <BlockFrame node={doc.root} width={{ kind: "grid", span: 12 }} />
            {pipeline.portal}
          </ReadinessProvider>
        </DataProvider>
      </RenderContext.Provider>
    </div>
  );
});
