// Composition root of the renderer (T1.1). Keeps the exported component, props and handle, and
// the calls into the print seams (stage 2 implements them without editing this folder).
import { safeParseDocument } from "@8sk-tty/distill-schema";
import { resolveLimits } from "@8sk-tty/distill-schema/internal";
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { applyOpenSection } from "../containers/section-open.ts";
import { createFormatters, getMessages } from "../i18n/index.ts";
import { mergeMessages } from "../i18n/merge.ts";
import { DEFAULT_READY_TIMEOUT_MS } from "../internal/constants.ts";
import { createBlockDomIds } from "../internal/block-dom-id.ts";
import { ATTR, type RenderContextValue } from "../internal/contracts.ts";
import { warnInvalidLimits } from "../internal/limits.ts";
import { ANIMATED_CHARTS_MAX, countCharts } from "../blocks/chart/logic.ts";
import { resolveRootTheme, useColorScheme } from "../theme/index.ts";
import { filtersWithOptions } from "../filters/options.ts";
import { controlledFilters, createFilterHolder, withFilters } from "../internal/filter-state.ts";
import { useTier } from "../layout/index.ts";
import { useBrowserPrintSnapshot } from "../print/fallback/index.ts";
import { usePrintingMarker, usePrintPipeline } from "../print/pipeline/seams.ts";
import type {
  BlockClickEvent,
  BlockDefinition,
  BlockEdit,
  CursorResolver,
  RowsResolver,
  DistillErrorEvent,
  DistillHandle,
  DistillRendererProps,
  DistillSlots,
  DistillState,
  FilterValue,
  RendererDiagnostic,
  Resolver,
  SortSpec,
  UrlRequest,
} from "../types.ts";
import { UiMessagesProvider } from "../ui/index.tsx";
import { VERSION } from "../version.ts";
import { RendererBody } from "./body.tsx";
import { PagePreview } from "./page-preview.tsx";
import { SlidesControllerContext, useSlidesController } from "./slides-controller.ts";
import { dataPurpose } from "./data-purpose.ts";
import { createRenderEventGuard } from "./boundary-state.ts";
import {
  analyzeCapabilities,
  planStaticEmit,
  reporterForVersion,
  timeoutDiagnostics,
  type StaticEmitState,
  type VersionedReporter,
} from "./diagnostics.ts";
import type { ChartAdapter } from "../blocks/chart/adapter.ts";
import { needsRecharts } from "../blocks/chart/needs-recharts.ts";
import { RechartsHold } from "../blocks/chart/recharts-hold.tsx";
import {
  adapterIdentity,
  ChartAdaptersContext,
  chartSupports,
  thrownTypes,
  useStableArray,
} from "../blocks/chart/registry.ts";
import { isObject } from "../blocks/chart/draw.ts";
import { DraftHoldContext } from "../filters/draft-hold.ts";
import { draftField, holdDraft } from "../slides/ui/draft-guard.ts";
import { SettlingFallback } from "./fallbacks.tsx";
import type { RendererInternals } from "./internals.ts";
import { PrintCopy } from "./print-copy.tsx";
import { ProviderStack } from "./provider-stack.tsx";
import { createRegistry } from "./registry.ts";
import { resolveDir, rootAttributes, rootStyle } from "./root.ts";
import {
  buildGenerationKey,
  nextDocumentVersion,
  resolverKeySet,
  resolverKeyString,
  stableArray,
  stableValue,
  type VersionedResult,
} from "./stability.ts";
import {
  applyHiddenSeries,
  applyReplica,
  applyProvisionalEdit,
  applySort,
  applySwitch,
  createStateStore,
  emptyProvisionalEdits,
  initialState,
  openSectionOf,
  resolveControlledState,
  sanitizeStateExtras,
} from "./state.ts";
import { BlockClickContext } from "./block-click.ts";
import { UrlAccessContext } from "./dataset-unavailable.ts";
import { SlotsContext } from "./slots.tsx";

const NO_BLOCKS: readonly BlockDefinition[] = [];
const NO_RESOLVERS: Record<string, Resolver> = {};
const NO_CURSOR_RESOLVERS: Record<string, CursorResolver> = {};
const NO_ROWS_RESOLVERS: Record<string, RowsResolver> = {};
const NO_ORIGINS: readonly string[] = [];
const NO_URLS: readonly string[] = [];
const NO_CHART_ADAPTERS: readonly ChartAdapter[] = [];
const NO_DATASETS = {};

/** R1 / rev 3 M5: keeps the previous identity while the value is equal (compared by value). */
function useStableValue<T>(value: T): T {
  const ref = useRef<T>(value);
  ref.current = stableValue(ref.current, value);
  return ref.current;
}

/** No DOM ids outside the screen tree (the print copy lives in the same document). */
const NO_DOM_ID = (): undefined => undefined;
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
    // Cursor resolvers follow the same rule (rev 3 M5): read at call time, only their names count.
    const cursorResolversRef = useRef<Record<string, CursorResolver>>(NO_CURSOR_RESOLVERS);
    cursorResolversRef.current = props.cursorResolvers ?? NO_CURSOR_RESOLVERS;
    const cursorKeysStr = resolverKeyString(props.cursorResolvers);
    const cursorResolverKeys = useMemo(() => resolverKeySet(cursorKeysStr), [cursorKeysStr]);
    const rowsResolversRef = useRef<Record<string, RowsResolver>>(NO_ROWS_RESOLVERS);
    rowsResolversRef.current = props.rowsResolvers ?? NO_ROWS_RESOLVERS;
    const rowsKeysStr = resolverKeyString(props.rowsResolvers);
    const rowsResolverKeys = useMemo(() => resolverKeySet(rowsKeysStr), [rowsKeysStr]);
    // Rev 3 M5: inline object / array props are compared by value, so they start no generation.
    const paletteProp = useStableValue(props.palette);
    const printPaletteProp = useStableValue(props.printPalette);
    const messagesProp = useStableValue(props.messages);
    const imageOrigins = useStableValue(props.imageOrigins ?? NO_ORIGINS);
    // The host's handler is read through `latest`; only whether there is one is a context value.
    const hasBlockEditHandler = props.onBlockEdit !== undefined;
    const onBlockEdit = useCallback((edit: BlockEdit) => latest.current.onBlockEdit?.(edit), []);
    // v0.5 (M5). Handlers follow the same rule as `onBlockEdit`; `slots` counts by its components.
    const hasBlockClickHandler = props.onBlockClick !== undefined;
    const onBlockClick = useCallback(
      (event: BlockClickEvent) => latest.current.onBlockClick?.(event),
      [],
    );
    const hasUrlHandler = props.urlHandler !== undefined;
    const urlHandler = useCallback(async (request: UrlRequest) => {
      const handler = latest.current.urlHandler;
      if (!handler) throw new Error("urlHandler was removed");
      return handler(request);
    }, []);
    const allowedUrls = useStableValue(props.allowedUrls ?? NO_URLS);
    const urlAccess = useMemo(
      () => ({ hasHandler: hasUrlHandler, allowedUrls }),
      [hasUrlHandler, allowedUrls],
    );
    const { blockHeader, blockLoading, blockEmpty, blockError } = props.slots ?? {};
    const slots = useMemo<DistillSlots | undefined>(
      () =>
        blockHeader || blockLoading || blockEmpty || blockError
          ? {
              ...(blockHeader && { blockHeader }),
              ...(blockLoading && { blockLoading }),
              ...(blockEmpty && { blockEmpty }),
              ...(blockError && { blockError }),
            }
          : undefined,
      [blockHeader, blockLoading, blockEmpty, blockError],
    );

    const registry = useMemo(() => createRegistry(blocks), [blocks]);
    const limits = useStableValue(props.limits);
    useEffect(() => warnInvalidLimits(limits), [limits]);
    const result = useMemo(
      () => safeParseDocument(input, { rendererVersion: VERSION, blocks, limits }),
      [input, blocks, limits],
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
    const mergedState = withFilters(
      props.state ?? inner,
      holder.report(filtersWithOptions(doc), controlledFilters(props.state)),
    );
    // `hiddenSeries` / `openSections` that do not fit the document are dropped (and reported below).
    const cleanState = doc
      ? sanitizeStateExtras(mergedState, doc.root, doc.datasets)
      : { state: mergedState, diagnostics: [] };
    stateRef.current = resolveControlledState(stateRef.current, cleanState.state);
    const state = stateRef.current;
    const stateDiagnosticsRef = useRef<readonly RendererDiagnostic[]>([]);
    stateDiagnosticsRef.current = cleanState.diagnostics;
    const stateDiagnosticsKey = cleanState.diagnostics
      .map((d) => `${d.code}|${JSON.stringify(d.path)}`)
      .join("\n");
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
        const slides = latest.current.mode === "slides";
        // `holder.set` writes: what to put back if an unsaved draft stops the change.
        const before = slides
          ? (controlledFilters(latest.current.state) ?? holder.report(filters))
          : undefined;
        let changed = false;
        for (const [id, value] of changes) changed = holder.set(filters, id, value) || changed;
        if (!changed) return;
        // In slides a filter can hide (`when`) the block of an open edit form: as with a move, an
        // unsaved draft stops it and takes the focus. A change through `state` does not come here, nor
        // does typing in a search, date or select control, which `DraftHoldContext` stops without moving it.
        if (slides && holdDraft(rootRef.current)) {
          holder.sync(filters, before);
          return;
        }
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
    const heldDraft = useCallback(
      () => (latest.current.mode === "slides" ? draftField(rootRef.current) : undefined),
      [],
    );
    const setSlide = useCallback(
      (slide: number) => update((s) => (s.slide === slide ? s : { ...s, slide })),
      [update],
    );
    const onPresentingChange = useCallback(
      (presenting: boolean) => latest.current.onPresentingChange?.(presenting),
      [],
    );
    const setSwitch = useCallback(
      (id: string, candidate: string) => update((s) => applySwitch(s, id, candidate)),
      [update],
    );
    const setSort = useCallback(
      (id: string, sort: SortSpec[]) => update((s) => applySort(s, id, sort)),
      [update],
    );
    const setHiddenSeries = useCallback(
      (id: string, names: readonly string[]) => update((s) => applyHiddenSeries(s, id, names)),
      [update],
    );
    const setReplicaSort = useCallback(
      (id: string, n: number, sort: SortSpec[]) => update((s) => applyReplica(s, id, n, { sort })),
      [update],
    );
    const setReplicaHiddenSeries = useCallback(
      (id: string, n: number, names: readonly string[]) =>
        update((s) => applyReplica(s, id, n, { hiddenSeries: names })),
      [update],
    );
    const setOpenSection = useCallback(
      (id: string, open: boolean) =>
        update((s) => (docRef.current ? applyOpenSection(s, docRef.current, id, open) : s)),
      [update],
    );
    const openSectionFor = useCallback(
      (id: string, defaultOpen: boolean) => openSectionOf(state, id, defaultOpen),
      [state],
    );

    // Target: `target="print"` and the Ctrl+P snapshot both render the print tree.
    const browserPrint = useBrowserPrintSnapshot();
    const effectiveTarget = target === "print" || browserPrint ? "print" : "screen";
    const measuredTier = useTier(rootRef, effectiveTarget);
    // A slide is a fixed 1280 px stage, whatever the container measures (m4.md 3.4).
    const tier = mode === "slides" && effectiveTarget === "screen" ? "wide" : measuredTier;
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

    // The provider of the adapters is below: what is asked here comes from the prop.
    const givenAdapters = useStableArray(props.chartAdapters ?? NO_CHART_ADAPTERS);
    // An element that is not an object (a host without types) is ignored, not asked.
    const chartAdapters = useMemo(() => givenAdapters.filter(isObject), [givenAdapters]);
    const supports = useCallback(
      (chartType: string) => chartSupports(chartAdapters, chartType),
      [chartAdapters],
    );
    // R2: parser + capability diagnostics, emitted once per (document, effective mode), in one effect.
    const capability = useMemo(
      () => (doc ? analyzeCapabilities(doc, mode, registry.custom, tier, supports) : undefined),
      [doc, mode, registry, tier, supports],
    );
    const emittedRef = useRef<StaticEmitState | undefined>(undefined);
    useEffect(() => {
      const plan = planStaticEmit(
        emittedRef.current,
        result,
        capability?.diagnostics ?? [],
        version,
        mode,
      );
      emittedRef.current = plan.state;
      if (plan.event) emit(plan.event);
      // Anything the static event carried is a repeat for report() (the print copy re-checks in report mode).
      if (plan.event?.kind === "diagnostics")
        for (const d of plan.event.diagnostics) reporterRef.current?.reporter.mark(d);
    }, [result, capability, version, mode, emit]);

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
    const baseLocale = formatters?.locale ?? locale ?? "en";

    // Theme (rev 3 H1): document `theme` (unless `allowDocumentTheme` is false) > props > CSS variables.
    // The print copy resolves its own with `target: "print"` from the same inputs (internals).
    const documentTheme = doc?.theme;
    const allowDocumentTheme = props.allowDocumentTheme !== false;
    const colorSchemeProp = props.colorScheme;
    const themeInput = useMemo(
      () => ({
        documentTheme,
        palette: paletteProp,
        printPalette: printPaletteProp,
        colorScheme: colorSchemeProp,
        allowDocumentTheme,
      }),
      [documentTheme, paletteProp, printPaletteProp, colorSchemeProp, allowDocumentTheme],
    );
    const rootTheme = useMemo(
      () => resolveRootTheme({ ...themeInput, target: effectiveTarget }),
      [themeInput, effectiveTarget],
    );
    const scheme = useColorScheme(rootTheme.colorScheme);

    // Merged messages: computed ONCE and used by the context, the UI provider and the fallback.
    const merged = useMemo(
      () => mergeMessages(getMessages(baseLocale), messagesProp),
      [baseLocale, messagesProp],
    );
    const messages = merged.messages;
    useEffect(() => {
      for (const d of rootTheme.diagnostics) report(d);
      for (const d of merged.diagnostics) report(d);
    }, [rootTheme, merged, version, report]);
    useEffect(() => {
      for (const d of stateDiagnosticsRef.current) report(d);
    }, [stateDiagnosticsKey, version, report]);

    // Appearance: print ignores density and never shows the edit UI (the copy is read-only).
    const dir = resolveDir(props.dir, baseLocale);
    const density = effectiveTarget === "print" ? "comfortable" : (props.density ?? "comfortable");
    const editable = effectiveTarget === "screen" && props.editable === true;

    // A-7: DOM ids come from `useId` plus the position in the document; only the screen tree writes them.
    const idPrefix = useId();
    const domIds = useMemo(
      () => (doc ? createBlockDomIds(doc.root, idPrefix) : undefined),
      [doc, idPrefix],
    );
    const blockDomId = useMemo(
      () =>
        effectiveTarget === "screen" && domIds
          ? (blockId: string, path?: string) => domIds.get(blockId, path)
          : NO_DOM_ID,
      [effectiveTarget, domIds],
    );

    // Edits the host has not confirmed yet; a new document version clears them (derived, not an effect).
    const [provisional, setProvisional] = useState(() => emptyProvisionalEdits(version));
    const provisionalEdits =
      provisional.version === version ? provisional.edits : emptyProvisionalEdits(version).edits;
    const setProvisionalEdit = useCallback(
      (blockId: string, edit: BlockEdit | undefined) =>
        setProvisional((p) =>
          applyProvisionalEdit(p, versionRef.current?.version ?? p.version, blockId, edit),
        ),
      [],
    );

    const purpose = dataPurpose({ targetProp: target, browserPrint, printCopy: false });
    const readyTimeout = props.readyTimeout ?? DEFAULT_READY_TIMEOUT_MS;
    const minRendererNeeded =
      result.success && result.rendererSatisfied === false ? doc?.minRenderer : undefined;
    // One render-event guard per renderer, shared by the screen tree and the print copy.
    const [renderGuard] = useState(createRenderEventGuard);
    // A `supports` that threw counted as false (registry.ts); told here, once per document version, adapter and
    // chart type the document asks for.
    useEffect(() => {
      if (doc === undefined) return;
      for (const adapter of chartAdapters)
        for (const type of thrownTypes(adapter, doc.root)) {
          const claim = `supports:${adapterIdentity(adapter)}:${type}`;
          if (!renderGuard.claim(version, claim)) continue;
          emit({
            kind: "diagnostics",
            diagnostics: [
              {
                code: "chart_adapter_error",
                severity: "warning",
                category: "semantic",
                path: ["root"],
                message: `The supports of the chart adapter "${adapter.name}" threw for the chart type "${type}", so this adapter does not draw that type.`,
              },
            ],
          });
        }
    });
    const { maxPointsPerChart, maxInsightItems, maxSlides } = resolveLimits(limits);
    const manyCharts = useMemo(
      () =>
        doc !== undefined &&
        countCharts(doc.root, doc.datasets, resolveLimits(limits)) > ANIMATED_CHARTS_MAX,
      [doc, limits],
    );
    const internals = useMemo<RendererInternals>(
      () => ({
        dataPurpose: purpose,
        maxPointsPerChart,
        maxInsightItems,
        maxSlides,
        manyCharts,
        // a slide plan needs every row of a table, not the pages a scroller would ask for
        completeTables: mode === "slides",
        resolverKeys,
        documentVersion: version,
        readyTimeout,
        minRendererNeeded,
        claimRenderEvent: renderGuard.claim,
        cursorResolverKeys,
        rowsResolverKeys,
        themeInput,
        provisionalEdits,
        setProvisionalEdit,
      }),
      [
        maxPointsPerChart,
        maxInsightItems,
        maxSlides,
        manyCharts,
        purpose,
        mode,
        resolverKeys,
        version,
        readyTimeout,
        minRendererNeeded,
        renderGuard,
        cursorResolverKeys,
        rowsResolverKeys,
        themeInput,
        provisionalEdits,
        setProvisionalEdit,
      ],
    );
    const slides = useSlidesController({
      enabled: mode === "slides" && effectiveTarget === "screen",
      onScreen: mode === "slides" && target !== "print",
      rootRef,
      slide: state.slide,
      setSlide,
      onPresentingChange,
    });
    const ctx = useMemo<RenderContextValue | undefined>(
      () =>
        doc && formatters
          ? {
              document: doc,
              mode,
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
              palette: rootTheme.palette,
              preset: rootTheme.preset,
              colorCount: rootTheme.colorCount,
              dir,
              density,
              presenting: slides.presenting,
              imageOrigins,
              editable,
              onBlockEdit: hasBlockEditHandler ? onBlockEdit : undefined,
              reviewBadge: props.reviewBadge === true,
              setHiddenSeries,
              setReplicaSort,
              setReplicaHiddenSeries,
              showClaimWarnings: props.showClaimWarnings === true,
              setOpenSection,
              openSectionFor,
              blockDomId,
              messages,
            }
          : undefined,
      [
        doc,
        formatters,
        mode,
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
        rootTheme,
        dir,
        density,
        imageOrigins,
        editable,
        hasBlockEditHandler,
        onBlockEdit,
        props.reviewBadge,
        setHiddenSeries,
        setReplicaSort,
        setReplicaHiddenSeries,
        props.showClaimWarnings,
        setOpenSection,
        openSectionFor,
        blockDomId,
        messages,
        slides.presenting,
      ],
    );

    const pipeline = usePrintPipeline({
      rootRef,
      renderPrintTree: () =>
        ctx ? <PrintCopy mode={mode === "slides" ? "slides" : "report"} purpose="print" /> : null,
    });
    const { stopPresenting } = slides;
    const { startPresenting, goToSlide } = slides.handle;
    useImperativeHandle(
      ref,
      () => ({ print: pipeline.print, getState, startPresenting, stopPresenting, goToSlide }),
      [startPresenting, stopPresenting, goToSlide, pipeline.print, getState],
    );

    const pagePreview =
      props.pagePreview === true && mode === "report" && effectiveTarget === "screen";
    // Turning the preview on after ready starts a new generation, which waits for its copy.
    const generationKey =
      buildGenerationKey({
        version,
        mode,
        target: effectiveTarget,
        state,
        tier,
        adapters: chartAdapters,
      }) + (pagePreview ? "|preview" : "");
    const { filters } = state;
    const holdForRecharts = useMemo(
      () => doc !== undefined && needsRecharts(doc.root, mode, filters, chartAdapters),
      [doc, mode, filters, chartAdapters],
    );
    // The Fallback's retry label, localized; memoized so the provider never re-renders its consumers.
    const retryLabel = messages.retry;
    const retryBlockLabel = messages.retryBlock;
    const uiMessages = useMemo(
      () => ({ retry: retryLabel, retryBlock: retryBlockLabel }),
      [retryLabel, retryBlockLabel],
    );

    const body =
      ctx && doc ? (
        <>
          {holdForRecharts && <RechartsHold key={generationKey} />}
          <SlidesControllerContext.Provider value={slides}>
            <PagePreview enabled={pagePreview}>
              <RendererBody />
            </PagePreview>
          </SlidesControllerContext.Provider>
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
          cursorResolvers: cursorResolversRef.current,
          rowsResolvers: rowsResolversRef.current,
          initialData: props.initialData,
          urlHandler: hasUrlHandler ? urlHandler : undefined,
          allowedUrls,
          limits: resolveLimits(limits),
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
        style={{ ...rootStyle(effectiveTarget), ...rootTheme.style } as CSSProperties}
        {...{
          [ATTR.root]: "",
          [ATTR.mode]: mode,
          [ATTR.target]: effectiveTarget,
          [ATTR.tier]: tier,
          [ATTR.theme]: theme,
          ...rootAttributes({ dir, density, scheme }),
        }}
      >
        <UiMessagesProvider value={uiMessages}>
          {/* Always mounted, so giving a prop later does not remount the tree. */}
          <SlotsContext.Provider value={slots}>
            <BlockClickContext.Provider value={hasBlockClickHandler ? onBlockClick : undefined}>
              <UrlAccessContext.Provider value={urlAccess}>
                <DraftHoldContext.Provider value={heldDraft}>
                  <ChartAdaptersContext.Provider value={chartAdapters}>
                    {tree}
                  </ChartAdaptersContext.Provider>
                </DraftHoldContext.Provider>
              </UrlAccessContext.Provider>
            </BlockClickContext.Provider>
          </SlotsContext.Provider>
        </UiMessagesProvider>
      </div>
    );
  },
);
