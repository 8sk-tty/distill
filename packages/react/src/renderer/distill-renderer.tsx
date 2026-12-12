// Composition root of the renderer (T1.1). Keeps the exported component, props and handle, and
// the calls into the print seams (stage 2 implements them without editing this folder).
import { safeParseDocument } from "@8sk-tty/distill-schema";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createFormatters, getMessages } from "../i18n/index.ts";
import { DEFAULT_READY_TIMEOUT_MS } from "../internal/constants.ts";
import { ATTR, type RenderContextValue } from "../internal/contracts.ts";
import { filtersWithOptions } from "../filters/options.ts";
import { controlledFilters, createFilterHolder, withFilters } from "../internal/filter-state.ts";
import { useTier } from "../layout/index.ts";
import { useBrowserPrintSnapshot } from "../print/fallback/index.ts";
import { usePrintingMarker, usePrintPipeline } from "../print/pipeline/seams.ts";
import type {
  BlockDefinition,
  DistillErrorEvent,
  DistillHandle,
  DistillRendererProps,
  DistillState,
  FilterValue,
  RendererDiagnostic,
  Resolver,
  SortSpec,
} from "../types.ts";
import { UiMessagesProvider } from "../ui/index.tsx";
import { VERSION } from "../version.ts";
import { RendererBody } from "./body.tsx";
import { dataPurpose } from "./data-purpose.ts";
import { createRenderEventGuard } from "./boundary-state.ts";
import {
  analyzeCapabilities,
  effectiveModeOf,
  planStaticEmit,
  reporterForVersion,
  timeoutDiagnostics,
  type StaticEmitState,
  type VersionedReporter,
} from "./diagnostics.ts";
import { SettlingFallback } from "./fallbacks.tsx";
import type { RendererInternals } from "./internals.ts";
import { PrintCopy } from "./print-copy.tsx";
import { ProviderStack } from "./provider-stack.tsx";
import { createRegistry } from "./registry.ts";
import { rootStyle } from "./root.ts";
import {
  buildGenerationKey,
  nextDocumentVersion,
  resolverKeySet,
  resolverKeyString,
  stableArray,
  type VersionedResult,
} from "./stability.ts";
import {
  applySort,
  applySwitch,
  createStateStore,
  initialState,
  resolveControlledState,
} from "./state.ts";

const NO_BLOCKS: readonly BlockDefinition[] = [];
const NO_RESOLVERS: Record<string, Resolver> = {};
const NO_DATASETS = {};
// useLayoutEffect warns on the server in React 18; effects do not run there anyway.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export const DistillRenderer = forwardRef<DistillHandle, DistillRendererProps>(
  function DistillRenderer(props, ref) {
    const {
      document: input,
      mode = "dashboard",
      target = "screen",
      theme = "default",
      locale,
    } = props;
    const rootRef = useRef<HTMLDivElement>(null);

    // R1: the latest props are read through a ref by every callback below (no dependency).
    const latest = useRef(props);
    latest.current = props;
    const emit = useCallback((e: DistillErrorEvent) => latest.current.onError?.(e), []);

    // R1: `blocks` is compared element by element; `resolvers` are read at call time.
    const blocksRef = useRef<readonly BlockDefinition[]>(NO_BLOCKS);
    blocksRef.current = stableArray(blocksRef.current, props.blocks ?? NO_BLOCKS);
    const blocks = blocksRef.current;
    const resolversRef = useRef<Record<string, Resolver>>(NO_RESOLVERS);
    resolversRef.current = props.resolvers ?? NO_RESOLVERS;
    const resolverKeysStr = resolverKeyString(props.resolvers);
    const resolverKeys = useMemo(() => resolverKeySet(resolverKeysStr), [resolverKeysStr]);

    const registry = useMemo(() => createRegistry(blocks), [blocks]);
    const result = useMemo(
      () => safeParseDocument(input, { rendererVersion: VERSION, blocks }),
      [input, blocks],
    );
    const versionRef = useRef<VersionedResult<typeof result> | undefined>(undefined);
    versionRef.current = nextDocumentVersion(versionRef.current, result);
    const version = versionRef.current.version;
    const doc = result.success ? result.document : undefined;
    const docRef = useRef(doc);
    docRef.current = doc;

    // State: controlled (compared by value) or uncontrolled. Every update builds on the last EMITTED
    // state (the store), which a controlled `state` prop resyncs on each render, so two updates
    // before the parent re-renders both survive.
    // Filters follow their own rule (ADR 0002 D-5): the holder keeps them, the store never does.
    const [store] = useState(() =>
      createStateStore(
        initialState(props.defaultState && withFilters(props.defaultState, undefined)),
      ),
    );
    const [inner, setInner] = useState<DistillState>(() => store.get());
    const [holder] = useState(() => createFilterHolder(props.defaultState?.filters));
    const [, setFilterRevision] = useState(0);
    if (props.state !== undefined) store.sync(withFilters(props.state, undefined));
    // Written only after a commit, so a discarded render cannot change the held filters.
    useIsomorphicLayoutEffect(() =>
      holder.sync(filtersWithOptions(doc), controlledFilters(props.state)),
    );
    const stateRef = useRef<DistillState | undefined>(undefined);
    stateRef.current = resolveControlledState(
      stateRef.current,
      withFilters(
        props.state ?? inner,
        holder.report(filtersWithOptions(doc), controlledFilters(props.state)),
      ),
    );
    const state = stateRef.current;
    const getState = useCallback(
      () =>
        withFilters(
          latest.current.state ?? store.get(),
          holder.report(
            filtersWithOptions(docRef.current),
            controlledFilters(latest.current.state),
          ),
        ),
      [store, holder],
    );
    const notify = useCallback(
      (next: DistillState) =>
        latest.current.onStateChange?.(
          withFilters(next, holder.report(filtersWithOptions(docRef.current))),
        ),
      [holder],
    );
    const update = useCallback(
      (change: (s: DistillState) => DistillState) => {
        const next = store.apply(change);
        if (next === undefined) return;
        if (latest.current.state === undefined) setInner(next);
        notify(next);
      },
      [store, notify],
    );
    const setFilters = useCallback(
      (changes: readonly (readonly [string, FilterValue])[]) => {
        const filters = filtersWithOptions(docRef.current);
        let changed = false;
        for (const [id, value] of changes) changed = holder.set(filters, id, value) || changed;
        if (!changed) return;
        // With `state.filters` the parent decides; otherwise the renderer holds the value.
        if (controlledFilters(latest.current.state) === undefined) setFilterRevision((n) => n + 1);
        notify(store.get());
      },
      [holder, store, notify],
    );
    const setFilter = useCallback(
      (id: string, value: FilterValue) => setFilters([[id, value]]),
      [setFilters],
    );
    const setSwitch = useCallback(
      (id: string, candidate: string) => update((s) => applySwitch(s, id, candidate)),
      [update],
    );
    const setSort = useCallback(
      (id: string, sort: SortSpec[]) => update((s) => applySort(s, id, sort)),
      [update],
    );

    // Target: `target="print"` and the Ctrl+P snapshot both render the print tree.
    const browserPrint = useBrowserPrintSnapshot();
    const effectiveTarget = target === "print" || browserPrint ? "print" : "screen";
    const effectiveMode = effectiveModeOf(mode);
    const tier = useTier(rootRef, effectiveTarget);
    usePrintingMarker(target === "print");

    // R2: runtime diagnostics go through report(), deduplicated by code + path per document.
    const reporterRef = useRef<VersionedReporter | undefined>(undefined);
    reporterRef.current = reporterForVersion(reporterRef.current, version, (d) =>
      emit({ kind: "diagnostics", diagnostics: [d] }),
    );
    const report = useCallback(
      (d: RendererDiagnostic) => reporterRef.current?.reporter.report(d),
      [],
    );
    const onResolverError = useCallback(
      (blockId: string, sourceKey: string, error: unknown) =>
        emit({ kind: "resolver", blockId, sourceKey, error }),
      [emit],
    );
    const onTimeout = useCallback(
      (keys: string[]) => {
        if (docRef.current) for (const d of timeoutDiagnostics(docRef.current, keys)) report(d);
      },
      [report],
    );
    const onReady = useCallback((info: { errors: number }) => latest.current.onReady?.(info), []);

    // R2: parser + capability diagnostics, emitted once per (document, effective mode), in one effect.
    const capability = useMemo(
      () => (doc ? analyzeCapabilities(doc, mode, registry.custom, tier) : undefined),
      [doc, mode, registry, tier],
    );
    const emittedRef = useRef<StaticEmitState | undefined>(undefined);
    useEffect(() => {
      const plan = planStaticEmit(
        emittedRef.current,
        result,
        capability?.diagnostics ?? [],
        version,
        effectiveMode,
      );
      emittedRef.current = plan.state;
      if (plan.event) emit(plan.event);
      // Anything the static event carried is a repeat for report() (the print copy re-checks in report mode).
      if (plan.event?.kind === "diagnostics")
        for (const d of plan.event.diagnostics) reporterRef.current?.reporter.mark(d);
    }, [result, capability, version, effectiveMode, emit]);

    // Filter values that do not fit the document: one event per change that discards some.
    const controlled = controlledFilters(props.state);
    useEffect(() => {
      const diagnostics = holder.takeDiagnostics(filtersWithOptions(doc), version, controlled);
      if (diagnostics.length > 0) emit({ kind: "diagnostics", diagnostics });
    }, [holder, doc, version, controlled, emit]);

    const formatters = useMemo(
      () => (doc ? createFormatters({ locale, meta: doc.meta }) : undefined),
      [doc, locale],
    );
    const purpose = dataPurpose({ targetProp: target, browserPrint, printCopy: false });
    const readyTimeout = props.readyTimeout ?? DEFAULT_READY_TIMEOUT_MS;
    const minRendererNeeded =
      result.success && result.rendererSatisfied === false ? doc?.minRenderer : undefined;
    // One render-event guard per renderer, shared by the screen tree and the print copy.
    const [renderGuard] = useState(createRenderEventGuard);
    const internals = useMemo<RendererInternals>(
      () => ({
        dataPurpose: purpose,
        resolverKeys,
        documentVersion: version,
        readyTimeout,
        minRendererNeeded,
        claimRenderEvent: renderGuard.claim,
      }),
      [purpose, resolverKeys, version, readyTimeout, minRendererNeeded, renderGuard],
    );
    const ctx = useMemo<RenderContextValue | undefined>(
      () =>
        doc && formatters
          ? {
              document: doc,
              mode: effectiveMode,
              target: effectiveTarget,
              theme,
              tier,
              formatters,
              state,
              setSwitch,
              setSort,
              setFilter,
              setFilters,
              // Only a real `true` turns export on: it is an authorization decision.
              csvExport: props.csvExport === true,
              registry,
              report,
              emit,
              scrollElement: props.scrollElement,
            }
          : undefined,
      [
        doc,
        formatters,
        effectiveMode,
        effectiveTarget,
        theme,
        tier,
        state,
        setSwitch,
        setSort,
        setFilter,
        setFilters,
        props.csvExport,
        registry,
        report,
        emit,
        props.scrollElement,
      ],
    );

    const pipeline = usePrintPipeline({
      rootRef,
      renderPrintTree: () => (ctx ? <PrintCopy /> : null),
    });
    useImperativeHandle(ref, () => ({ print: pipeline.print, getState }), [
      pipeline.print,
      getState,
    ]);

    const generationKey = buildGenerationKey({
      version,
      mode: effectiveMode,
      target: effectiveTarget,
      state,
      tier,
    });
    const messages = getMessages(ctx?.formatters.locale ?? locale ?? "en");
    // The Fallback's retry label, localized; memoized so the provider never re-renders its consumers.
    const retryLabel = messages.retry;
    const uiMessages = useMemo(() => ({ retry: retryLabel }), [retryLabel]);

    const body =
      ctx && doc ? (
        <>
          <RendererBody />
          {/* The print copy mounts only while the pipeline asks for it. */}
          {pipeline.portal}
        </>
      ) : (
        // The whole document cannot be read: one fallback; it settles "error" so automated PDFs see it.
        <SettlingFallback settleKey="document" kind="invalid" message={messages.invalidBlock} />
      );
    // The data layer reads the locale from the render context, so the context wraps it and the
    // readiness provider. One fixed provider order (an unreadable document provides null markers),
    // so switching a document between unreadable and readable does not remount the data store.
    const tree = (
      <ProviderStack
        ctx={ctx}
        internals={internals}
        dataOptions={{
          datasets: doc?.datasets ?? NO_DATASETS,
          resolvers: resolversRef.current,
          onResolverError,
          report,
        }}
        readiness={{ generationKey, timeout: readyTimeout, rootRef, onReady, onTimeout }}
      >
        {body}
      </ProviderStack>
    );

    return (
      <div
        ref={rootRef}
        className={["ds-root", props.className].filter(Boolean).join(" ")}
        style={rootStyle(effectiveTarget)}
        {...{
          [ATTR.root]: "",
          [ATTR.mode]: effectiveMode,
          [ATTR.target]: effectiveTarget,
          [ATTR.tier]: tier,
          [ATTR.theme]: theme,
        }}
      >
        <UiMessagesProvider value={uiMessages}>{tree}</UiMessagesProvider>
      </div>
    );
  },
);
