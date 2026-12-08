// STUB (stage 0). Owner from stage 1: T1.1. Keep the exported component, props and handle.
import { safeParseDocument } from "@8sk-tty/distill-schema";
import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from "react";
import { DataProvider } from "../data/index.tsx";
import { createFormatters, getMessages } from "../i18n/index.ts";
import { DEFAULT_READY_TIMEOUT_MS } from "../internal/constants.ts";
import { ATTR, type RenderContextValue } from "../internal/contracts.ts";
import { useTier } from "../layout/index.ts";
import { ReadinessProvider } from "../ready/index.tsx";
import type { DistillHandle, DistillRendererProps, DistillState } from "../types.ts";
import { Fallback } from "../ui/index.tsx";
import { VERSION } from "../version.ts";
import { BlockFrame } from "./block-frame.tsx";
import { RenderContext } from "./context.ts";
import { createRegistry } from "./registry.ts";

const EMPTY_STATE: DistillState = { switch: {}, sort: {} };

export const DistillRenderer = forwardRef<DistillHandle, DistillRendererProps>(function DistillRenderer(props, ref) {
  const { document: input, mode = "dashboard", target = "screen", theme = "default", resolvers = {}, blocks = [], locale } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const registry = useMemo(() => createRegistry(blocks), [blocks]);
  const result = useMemo(
    () => safeParseDocument(input, { rendererVersion: VERSION, blocks }),
    [input, blocks],
  );
  const [inner, setInner] = useState<DistillState>({ ...EMPTY_STATE, ...props.defaultState });
  const state = props.state ?? inner;
  const setState = (next: DistillState) => {
    if (!props.state) setInner(next);
    props.onStateChange?.(next);
  };
  useImperativeHandle(ref, () => ({ print: async () => {}, getState: () => state }), [state]);
  const tier = useTier(rootRef, target);
  const effectiveMode = mode === "slides" ? "report" : mode;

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
    target,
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
      {...{ [ATTR.root]: "", [ATTR.mode]: effectiveMode, [ATTR.target]: target, [ATTR.tier]: tier, [ATTR.theme]: theme }}
    >
      <RenderContext.Provider value={ctx}>
        <DataProvider options={{ datasets: doc.datasets, resolvers, onResolverError: () => {}, report: () => {} }}>
          <ReadinessProvider
            generationKey={[input, effectiveMode, target, state]}
            timeout={props.readyTimeout ?? DEFAULT_READY_TIMEOUT_MS}
            rootRef={rootRef}
            onReady={(info) => props.onReady?.(info)}
            onTimeout={() => {}}
          >
            <BlockFrame node={doc.root} />
          </ReadinessProvider>
        </DataProvider>
      </RenderContext.Provider>
    </div>
  );
});
