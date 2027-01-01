// The chart block, the Renderer side of the adapter seam (docs/design/v1/m6.md 3.1): it decides what is drawn (series,
// colours, marks, slices, formatting, size), draws the card, the figure, the legend and the notes, and hands the
// drawing region to the first adapter that supports the chart type. On screen it also offers the retry of a failed
// `url` dataset and keeps the focus and the announcement across it (ui/retry-announcement.ts).
import { DEFAULT_LIMITS, type Column, type Format } from "@8sk-tty/distill-schema";
import { chartPoints } from "@8sk-tty/distill-schema/internal";
import {
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactElement,
} from "react";
import { allColumnsOf } from "../../data/columns.ts";
import { useFetchedRows } from "../../data/index.tsx";
import { RenderContext } from "../../renderer/context.ts";
import { useBlockEnvironment } from "../../renderer/environment.ts";
import { InternalsContext } from "../../renderer/internals.ts";
import { resolveRootTheme } from "../../theme/index.ts";
import { useBlockDiagnostic } from "../diagnostic-path.ts";
import type { BlockComponentProps, RendererDiagnosticCode } from "../../types.ts";
import { EmptySlot, ErrorSlot, LoadingSlot, RetryPressContext } from "../../ui/block-slots.tsx";
import { Card, Fallback, Skeleton } from "../../ui/index.tsx";
import { LoadingStatus } from "../../ui/loading-status.tsx";
import { focusIsInside, useRetryAnnouncement } from "../../ui/retry-announcement.ts";
import { presentText } from "../present-text.ts";
import type {
  ChartAdapterProps,
  ChartMarks,
  ChartOptions,
  ChartStyle,
  ChartThemeColors,
  ResolvedField,
} from "./adapter.ts";
import { AdapterBoundary } from "./adapter-boundary.tsx";
import { useAdapterReport } from "./adapter-report.ts";
import { heatmapGrid, heatmapScreenHeight, heatmapMinWidth } from "./adapters/heatmap-logic.ts";
import { HeatmapScale } from "./adapters/heatmap-scale.tsx";
import { funnelSkippedDiagnostic } from "./adapters/models.ts";
import { AnnotationList } from "./annotation-list.tsx";
import { chartAltText } from "./alt.ts";
import { CentredPlot } from "./centred-plot.tsx";
import { THEME_COLORS, TONE_COLOR } from "./colors.ts";
import { markCue, sliceLookCount, toneCue, type MarkCue, type ToneName } from "./cues.ts";
import { drawKey, useDraw } from "./draw.ts";
import { PatternDefs, type ChartPattern } from "./pattern-defs.tsx";
import { valueFormat, xFormat } from "./fields.ts";
import { useChartColors } from "./use-chart-colors.ts";
import { ChartLegend, type LegendItem } from "./legend.tsx";
import { isAllHidden, toggleHidden } from "./legend-logic.ts";
import { buildPieSlices, pieSkippedDiagnostic, pieStateDiagnostics } from "./pie-logic.ts";
import {
  annotationUnmatchedDiagnostics,
  kindOf,
  planMarks,
  planSeries,
  seriesFormats,
} from "./plan.ts";
import { PlotBox, useMeasuredSize } from "./plot-box.tsx";
import { rechartsAdapter } from "./recharts-adapter.tsx";
import { rechartsPart } from "./recharts-lazy.ts";
import { createOperableMarks, OperableMarksContext } from "./operable-marks.ts";
import { TraceInput } from "./trace-input.tsx";
import { useMarkClick } from "./use-mark-click.ts";
import {
  ChartAdaptersContext,
  selectChartAdapter,
  useAdaptersKey,
  useStableArray,
} from "./registry.ts";
import {
  ANIMATED_ALONE,
  decideChartView,
  legendPlacement,
  printChartSize,
  slidesPrintChartSize,
  readChartProps,
  resolveDisplayOptions,
  screenChartHeight,
  seriesColor,
  seriesColorCount,
  seriesLabel,
  shouldAnimate,
  toChartRows,
  withLineStacks,
} from "./logic.ts";
import { useReplica } from "../../renderer/replica.tsx";
import { useLazyPartState } from "../../lazy/use-lazy-part.ts";

/**
 * `prefers-reduced-motion: reduce`. `undefined` until it has been read in an effect (SSR-safe:
 * nothing touches `window` during render), then kept in sync with the media query.
 */
function useReducedMotion(): boolean | undefined {
  const [reduced, setReduced] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      // oxlint-disable-next-line react/set-state-in-effect -- `window` is never read during render (SSR), so the preference can only be set from an effect
      setReduced(true);
      return;
    }
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

/** The props of `chart.props` that name a column an adapter reads besides `x` and the series. */
const EXTRA_FIELDS = [
  "y",
  "size",
  "pointLabel",
  "conversion",
  "cumulative",
  "totalFlag",
  "percentField",
] as const;

const OPTION_UNSUPPORTED: RendererDiagnosticCode = "chart_option_unsupported";
const ADAPTER_ERROR: RendererDiagnosticCode = "chart_adapter_error";

/** Props the adapter is not asked about: the data fields, what the Renderer draws itself, and the planned marks. */
const NOT_ADAPTER_OPTIONS = new Set([
  "chartType",
  "x",
  "series",
  "alt",
  "centerValue",
  "referenceLines",
  "annotations",
  // the Renderer draws the legend itself
  "legend",
]);

/** The chart types that draw the first series and no other (m4.md 3.9; the schema warns `chart_option_ignored`). */
const SINGLE_SERIES = new Set(["heatmap", "funnel", "waterfall"]);
const NOTHING_HIDDEN: readonly string[] = [];

/** Which rows the column named by `totalFlag` marks as totals (the waterfall's marks stand on the running total). */
function totalsOf(props: unknown, rows: readonly Readonly<Record<string, unknown>>[]): boolean[] {
  const key = (props as { totalFlag?: unknown } | null | undefined)?.totalFlag;
  return typeof key === "string" ? rows.map((row) => row[key] === true) : [];
}

export function Chart(props: BlockComponentProps<unknown>) {
  const { block, data, mode, target, tier, format, reportSettled } = props;
  const env = useBlockEnvironment();
  const { width, messages, hiddenSeries, setHiddenSeries, palette, preset, slide } = env;
  // ids in `url(#...)` must hold neither a space nor `)`, which a host's `identifierPrefix` could bring
  const uid = useId().replace(/[^\w-]/g, "-");
  const read = readChartProps(block.props);
  const singleSeries = SINGLE_SERIES.has(read.chartType);
  const cp = singleSeries ? { ...read, series: read.series.slice(0, 1) } : read;
  const adapter = selectChartAdapter(
    useContext(ChartAdaptersContext),
    rechartsAdapter,
    cp.chartType,
  );
  // Another list of adapters starts another draw, which the next readiness generation waits for.
  const adapters = useAdaptersKey();
  const meta = useContext(RenderContext)?.document.meta;
  // The formatter is replaced on every render of the frame; its text depends only on these, so the format functions an
  // adapter compares by identity are remade only when one of them changes.
  const formatKey = JSON.stringify([format.locale, format.timeZone, meta]);
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- a restart key: the memo body reads none of it
  const stableFormat = useMemo(() => format, [formatKey]);
  const isPie = cp.chartType === "pie" || cp.chartType === "donut";
  const colorCount = env.colorCount ?? seriesColorCount(palette);
  // A slide may ask for its own size (`BlockEnvironment.slide`).
  const screenHeight = slide?.height ?? screenChartHeight(tier);
  // On slides the size follows the grid span, or the size the slide gives.
  const sized =
    target !== "print"
      ? undefined
      : mode === "slides" || slide?.width !== undefined || slide?.height !== undefined
        ? slidesPrintChartSize(width, slide)
        : printChartSize(width);
  const printWidth = sized?.width;
  const printHeight = sized?.height;
  // the same object while the size is the same: it goes to the renderers below
  const printSize = useMemo(
    () =>
      printWidth === undefined || printHeight === undefined
        ? undefined
        : { width: printWidth, height: printHeight },
    [printWidth, printHeight],
  );

  // every column of the dataset: `transform.pick` narrows `data.columns` to what a table shows, a chart reads fields from the rows
  const columns = useStableArray<Column>(allColumnsOf(data) as Column[]);
  const sourceRows = useStableArray(data !== undefined && data.kind !== "ref" ? data.rows : []);
  const fields = cp.series.map((s) => s.field);
  // Switched-off names (`hiddenSeries[blockId]`): series fields, or slice keys for pie / donut (the category text; a
  // repeated category gets a row-index suffix). A name that matches nothing is never written back (the state layer
  // owns it): a cartesian chart ignores it here, a pie / donut reports it (`series_state_invalid`, `pieStateDiagnostics`).
  // A type with one series, and `legend: "none"`, have no legend to switch it back on with, so a stored name does
  // not switch it off.
  const { legend } = resolveDisplayOptions(block.props, cp.chartType);
  const placed = legend === "none" ? "auto" : legend;
  const hidden = useStableArray<string>(
    singleSeries || legend === "none" ? NOTHING_HIDDEN : hiddenSeries,
  );
  const internals = useContext(InternalsContext);
  // Over the limit nothing is cut off or thinned out: the whole figure gives way (m9.md 3.4). Decided from the counts
  // alone, before anything is made from the rows (m10-rc3.md 2.4): no series rows, axes, marks, slices or grid.
  const points = chartPoints(sourceRows.length, cp);
  const tooManyPoints = points > (internals?.maxPointsPerChart ?? DEFAULT_LIMITS.maxPointsPerChart);
  // Which series, axes and stacks are drawn (plan.ts): the marks hang on these axes; pie / donut do not use it.
  const plan = planSeries({ cp: tooManyPoints ? { ...cp, series: [] } : cp, hidden, columns });
  // oxlint-disable react/exhaustive-deps, react/use-memo -- `.join(...)` / `JSON.stringify` are stable value keys for the series list and the stack groups (fresh arrays on every render)
  const chartRows = useMemo(() => {
    if (tooManyPoints) return [];
    const rows = toChartRows(sourceRows, cp.x, fields);
    // A stacked line adds up the lines that are drawn on its axis, so switching one off re-stacks the rest.
    return withLineStacks(rows, plan.lineStackGroups);
  }, [
    sourceRows,
    cp.x,
    fields.join("\u0000"),
    JSON.stringify(plan.lineStackGroups),
    tooManyPoints,
  ]);
  // oxlint-enable react/exhaustive-deps, react/use-memo
  // Reference lines and annotations that are drawn, and the annotations that match nothing (pie / donut have none).
  const planned =
    isPie || tooManyPoints
      ? { referenceLines: [], annotations: [], anchorAxis: "primary" as const, unmatched: [] }
      : planMarks({ cp, series: plan, rows: chartRows, totals: totalsOf(block.props, sourceRows) });
  // A narrow screen draws numbers in the figure and the text in a list below it; print and wider tiers draw the text.
  const numberedMarks = tier === "narrow" && target !== "print";
  const marks: ChartMarks = {
    ...planned,
    referenceLines: planned.referenceLines.map((l) => ({ ...l, color: TONE_COLOR[l.tone] })),
    numbered: numberedMarks,
  };

  // pie / donut: one slice per row with a value above 0 (the rest is not drawn); the legend lists these.
  const pieSeries = cp.series[0];
  const pie =
    isPie && pieSeries !== undefined && !tooManyPoints
      ? buildPieSlices({
          columns,
          rows: sourceRows,
          x: cp.x,
          field: pieSeries.field,
          percentField: cp.percentField,
          hidden,
          format: stableFormat,
          valueFormat: pieSeries.format,
          // over colour x pattern, so the correction of the pie's ends never repeats a slice's gray and pattern
          colorCount: sliceLookCount(preset, colorCount),
        })
      : { slices: [], skipped: 0, rowKeys: [] };
  const drawnSlices = pie.slices.filter((sl) => !sl.hidden);
  // Rows that cannot be slices are reported (`chart_value_skipped`) at the block's node path, once per block and
  // document (`diagnose` changes with the document, and the renderer drops repeats by code + path): in an effect,
  // never during render (R2).
  const diagnose = useBlockDiagnostic(block.id);
  const blockId = block.id;
  const pieSkipped = pie.skipped;
  useEffect(() => {
    const d = pieSkippedDiagnostic(blockId, pieSkipped);
    if (d !== undefined) diagnose(d);
  }, [blockId, pieSkipped, diagnose]);
  // A funnel reports its own rows that are no stage; with no stage above 0 there is nothing to draw.
  const funnelKey = cp.chartType === "funnel" && !tooManyPoints ? cp.series[0]?.field : undefined;
  useEffect(() => {
    if (funnelKey === undefined) return;
    const d = funnelSkippedDiagnostic(blockId, sourceRows, funnelKey);
    if (d !== undefined) diagnose(d);
  }, [blockId, funnelKey, sourceRows, diagnose]);
  const noStage =
    funnelKey !== undefined &&
    !sourceRows.some((row) => {
      const v = row[funnelKey];
      return typeof v === "number" && Number.isFinite(v) && v > 0;
    });
  // Everything is switched off: the figure gives way to a message. A pie / donut with no slice at all (no
  // row has a value above 0) has nothing switched off, so it is an empty chart, not an all-hidden one.
  const allHidden = isPie
    ? pie.slices.length > 0 && drawnSlices.length === 0
    : isAllHidden(fields, hidden);
  const snapshot = internals?.dataPurpose === "snapshot";
  const drawing = useLazyPartState(rechartsPart);
  const decision = decideChartView({
    chartType: cp.chartType,
    supported: adapter !== undefined,
    data,
    allHidden,
    // with no slice made over the limit, "no slice" says nothing about the rows
    nothingToDraw: (isPie && !tooManyPoints && pie.slices.length === 0) || noStage,
    tooManyPoints,
    drawingNotLoaded:
      snapshot && adapter?.component === rechartsAdapter.component && drawing.status !== "loaded",
  });
  const overPoints = decision.view === "too-many-points";
  useEffect(() => {
    if (!overPoints) return;
    diagnose({
      code: "chart_points_limit_exceeded",
      field: ["dataset"],
      message: `Chart "${blockId}" has more data points than maxPointsPerChart and is not drawn.`,
    });
  }, [blockId, overPoints, diagnose]);
  // Two more reports from the rows, same path and same rules as `chart_value_skipped` (an effect, one per value and
  // document):
  // - a pie / donut `hiddenSeries[blockId]` value that is no slice key (`renderer/state.ts` cannot know the keys: they
  //   come from the rows): `series_state_invalid`;
  // - an annotation that matches no row or no value of its series: `chart_annotation_unmatched`.
  // Neither is reported before the chart has rows to compare with (a loading dataset has none, and an empty one has
  // none either: `planMarks` returns no `unmatched` without rows, `pieStateDiagnostics` no report without keys).
  const rowsKnown =
    decision.view !== "loading" && decision.view !== "not-loaded" && decision.view !== "error";
  const reports = rowsKnown
    ? [
        ...(isPie ? pieStateDiagnostics(blockId, hidden, pie.rowKeys) : []),
        ...annotationUnmatchedDiagnostics(blockId, cp.annotations, marks.unmatched),
      ]
    : [];
  const reportsKey = JSON.stringify(reports);
  useEffect(() => {
    for (const d of JSON.parse(reportsKey) as typeof reports) diagnose(d);
  }, [reportsKey, diagnose]);
  // Motion: only a dashboard on screen can animate, and only once the preference is known.
  const reducedMotion = useReducedMotion();
  const replica = useReplica();
  const needsMotionPreference = mode === "dashboard" && target === "screen";
  const waitingForMotion =
    decision.view === "chart" && needsMotionPreference && reducedMotion === undefined;
  // The replicas of a repeat never animate: many charts draw at once.
  // Nor does a large chart, or any chart of a document that draws much (m10-rc8.md 3).
  const fetched = useFetchedRows(block.dataset ?? "");
  const animated = internals?.animated ?? ANIMATED_ALONE;
  const animate =
    !replica &&
    points <= animated.known &&
    (fetched === undefined || chartPoints(fetched.length, cp) <= animated.fetched) &&
    shouldAnimate({ mode, target, reducedMotion: reducedMotion ?? true });

  const seriesLabels = cp.series.map((s) => seriesLabel(s, columns));

  // The fields an adapter reads, formatted here. Memoized on what their text and colour depend on, because a new
  // format function starts a new draw.
  const columnOf = (key: string) => columns.find((c) => c.key === key);
  // The formatter goes by the field's role, not its name (a series may plot the x column): a series is a number with its
  // own `Format`, `x` and the other fields are formatted by their column's type.
  const fieldOf = (
    key: string,
    label: string,
    spec: Format | undefined,
    text = xFormat(stableFormat, columnOf(key)),
  ): ResolvedField => ({
    key,
    label,
    type: columnOf(key)?.type,
    format: text,
    ...(spec !== undefined ? { formatSpec: spec } : {}),
  });
  const extraNames = EXTRA_FIELDS.flatMap((name) => {
    const key = (block.props as Record<string, unknown> | undefined)?.[name];
    return typeof key === "string" ? [[name, key] as const] : [];
  });
  const fieldsKey = JSON.stringify([cp.x, cp.series, extraNames, columns]);
  // oxlint-disable react/exhaustive-deps, react/use-memo -- `fieldsKey` covers everything the bodies read besides `stableFormat`
  const x = useMemo(
    () => fieldOf(cp.x, columnOf(cp.x)?.label ?? cp.x, columnOf(cp.x)?.format),
    [stableFormat, fieldsKey],
  );
  const resolvedSeries = useMemo(() => {
    // no value is written over the limit, so no format is looked up
    const formatOf = tooManyPoints ? () => undefined : seriesFormats(cp, columns);
    return cp.series.map((s, i) => {
      const spec = formatOf(s.field);
      const label = seriesLabels[i] ?? s.field;
      return fieldOf(s.field, label, spec, valueFormat(stableFormat, spec));
    });
  }, [stableFormat, fieldsKey, tooManyPoints]);
  const extra = useMemo(
    () =>
      Object.fromEntries(
        extraNames.map(([name, key]) => [
          name,
          fieldOf(key, columnOf(key)?.label ?? key, columnOf(key)?.format),
        ]),
      ),
    [stableFormat, fieldsKey],
  );
  const formatNumber = useMemo(
    () => (value: number | null, spec?: Format) => stableFormat.number(value, spec),
    [stableFormat],
  );
  // oxlint-enable react/exhaustive-deps, react/use-memo

  // A heatmap does not shrink its cells below `CELL_MIN`: on screen its figure gets this width and scrolls,
  // and outside slides it grows to hold its rows, up to the cap of `heatmapScreenHeight`.
  const rowField = cp.chartType === "heatmap" ? extra["y"] : undefined;
  const valueKey = cp.series[0]?.field;
  let minWidth: number | undefined;
  let drawHeight = screenHeight;
  if (
    printSize === undefined &&
    rowField !== undefined &&
    valueKey !== undefined &&
    !tooManyPoints
  ) {
    const grid = heatmapGrid(sourceRows, cp.x, rowField.key, valueKey);
    minWidth = heatmapMinWidth(
      grid.xs.length,
      grid.ys.map((v) => rowField.format(v)),
    );
    if (mode !== "slides") drawHeight = heatmapScreenHeight(screenHeight, grid.ys.length);
  }

  // Size: print has its own from the start; on screen the drawing region is measured, and nothing is drawn before.
  const [measureElement, setMeasureElement] = useState<HTMLDivElement | null>(null);
  // What the frame and the slide give the block. On screen the size is measured, so a change of these counts only once
  // the box has been read again; print has its size from them at once.
  const assigned = JSON.stringify([
    width.kind,
    width.kind === "flow" ? width.width : width.span,
    drawHeight,
    slide?.width,
    minWidth,
  ]);
  const measured = useMeasuredSize(measureElement, assigned);
  const size = printSize ?? measured;
  const remeasuring =
    printSize === undefined && measured !== undefined && measured.assigned !== assigned;

  // Colours and colour scheme. The inputs of the theme are optional: a block rendered on its own has none.
  const themeInput = internals?.themeInput;
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  // Retry of a failed `url` dataset: on screen only (the print tree never asks again). `retried` keeps
  // the announcement after the rows arrived and the state carries no `retry` any more.
  const retry =
    target === "screen" && data !== undefined && "retry" in data ? data.retry : undefined;
  const [retried, setRetried] = useState(false);
  const rootRef = useMemo(() => ({ current: host }), [host]);
  const announcement = useRetryAnnouncement(rootRef, data, messages, {
    retryable: retry !== undefined || retried,
    // A slot's `retry` can be called by the host at any time: the focus moves only out of this block.
    pressTakesFocus: focusIsInside,
  });
  const press =
    announcement &&
    (() => {
      if (announcement.press()) setRetried(true);
    });
  // The cues besides colour of the palette preset (cues.ts). One pattern per colour and kind (areas
  // have their own, without the background), written by this chart.
  const patterns = new Map<string, ChartPattern>();
  const styleOf = ({ pattern, ...cue }: MarkCue, color: string, bare = false): ChartStyle => {
    if (pattern === undefined) return cue;
    const name = `${pattern}-${bare ? "bare-" : ""}${color.replace(/[^\w-]/g, "")}`;
    const patternId = `distill-${name}${uid}`;
    patterns.set(patternId, { id: patternId, kind: pattern, color, bare });
    return { ...cue, patternId };
  };
  const lines = new Set<number>(); // the series drawn as lines: their legend mark is a piece of line
  const series = (isPie ? resolvedSeries.slice(0, 1) : resolvedSeries).map((field, i) => {
    const color = seriesColor(i, colorCount);
    const configured = cp.series[i];
    const kind =
      cp.chartType === "scatter"
        ? "point"
        : SINGLE_SERIES.has(cp.chartType) || configured === undefined
          ? "bar"
          : kindOf(configured, cp.chartType);
    if (kind === "line") lines.add(i);
    return {
      ...field,
      color,
      hidden: hidden.includes(field.key),
      // a pie's cues are its slices'
      style: isPie ? {} : styleOf(markCue(preset, i, kind), color, kind === "area"),
    };
  });
  const slices = isPie
    ? pie.slices.map((sl) => {
        const color = seriesColor(sl.colorIndex, colorCount);
        return {
          ...sl,
          colorIndex: sl.colorIndex % colorCount,
          color,
          style: styleOf(markCue(preset, sl.colorIndex, "slice"), color),
        };
      })
    : undefined;
  const toneColor = (tone: ToneName): string =>
    tone === "total"
      ? (series[0]?.color ?? THEME_COLORS.mutedFg.color)
      : THEME_COLORS[tone === "increase" ? "positive" : "negative"].color;
  const toneStyle = (tone: ToneName) => styleOf(toneCue(preset, tone), toneColor(tone));
  const toneStyles =
    cp.chartType === "waterfall"
      ? {
          increase: toneStyle("increase"),
          decrease: toneStyle("decrease"),
          total: toneStyle("total"),
        }
      : undefined;
  const needsColors = adapter?.needsResolvedColor === true;
  // A heatmap picks each cell's text colour by contrast, so every adapter gets these three as numbers.
  const contrastColors = cp.chartType === "heatmap";
  const toResolve =
    decision.view !== "chart"
      ? []
      : needsColors
        ? [
            ...series.map((sr) => sr.color),
            ...(slices ?? []).map((sl) => sl.color),
            ...marks.referenceLines.map((l) => l.color),
            ...Object.values(THEME_COLORS).map((t) => t.color),
          ]
        : contrastColors
          ? [
              THEME_COLORS.fg.color,
              THEME_COLORS.bg.color,
              ...series.slice(0, 1).map((sr) => sr.color),
            ]
          : [];
  const screenTheme = themeInput && resolveRootTheme({ ...themeInput, target: "screen" });
  const printTheme = themeInput && resolveRootTheme({ ...themeInput, target: "print" });
  // Ctrl+P may print another palette, with more colours than the screen's (`printPalette`): prepare those too.
  const preparedCount = Math.max(colorCount, printTheme?.colorCount ?? 0);
  const { colorScheme, resolved } = useChartColors({
    host,
    setting: screenTheme?.colorScheme,
    print: target === "print",
    snapshot,
    colors: [...new Set(toResolve)],
    themeKey: JSON.stringify([themeInput, palette]),
    printStyle: printTheme?.style ?? {},
    prepare: needsColors
      ? [
          ...Array.from({ length: preparedCount }, (_, i) => seriesColor(i, preparedCount)),
          ...Object.values(THEME_COLORS).map((t) => t.color),
          ...Object.values(TONE_COLOR),
        ]
      : [],
  });
  // No first mount without the colours; while they are read again, a mounted adapter keeps its drawing (below).
  // With a colour that cannot be resolved (or none prepared for Ctrl+P), the fallback.
  const colorsPending = toResolve.length > 0 && resolved === undefined;
  const colorsFailed =
    needsColors && resolved !== undefined && toResolve.some((css) => resolved[css] === null);
  const painted = <T extends { color: string }>(item: T): T & { resolvedColor?: string } => {
    const hex = resolved?.[item.color];
    return typeof hex === "string" ? { ...item, resolvedColor: hex } : item;
  };

  const drawable =
    decision.view === "chart" && !waitingForMotion && !colorsFailed && size !== undefined;
  const marked = useMarkClick(blockId, block.props, cp.x, sourceRows);
  let nextProps: Omit<ChartAdapterProps, "onSettled"> | undefined;
  // The first two repeat `drawable`, for the type checker.
  if (decision.view === "chart" && size !== undefined && drawable && !colorsPending) {
    const { referenceLines: _lines, annotations: _notes, ...options } = cp;
    nextProps = {
      blockId,
      chartType: cp.chartType,
      x,
      // pie / donut: only the first series.
      series: series.map(painted),
      extra,
      options: {
        ...(block.props as Record<string, unknown>),
        ...options,
        ...resolveDisplayOptions(block.props, cp.chartType),
        referenceLines: undefined,
        annotations: undefined,
      } as ChartOptions,
      marks: { ...marks, referenceLines: marks.referenceLines.map(painted) },
      ...(slices !== undefined ? { slices: slices.map(painted) } : {}),
      colorCount,
      ...(toneStyles !== undefined ? { toneStyles } : {}),
      themeColors: Object.fromEntries(
        Object.entries(THEME_COLORS).map(([name, color]) => [name, painted(color)]),
      ) as unknown as ChartThemeColors,
      stacked: cp.stacked,
      rows: sourceRows,
      ...marked.props,
      axisFormat: {
        ...(plan.axes.primary?.format ? { primary: plan.axes.primary.format } : {}),
        ...(plan.axes.secondary?.format ? { secondary: plan.axes.secondary.format } : {}),
      },
      formatNumber,
      width: size.width,
      height: size.height,
      mode,
      target,
      tier,
      animate,
      colorScheme,
      labels: {
        empty: messages.empty,
        noValue: cp.chartType === "heatmap" ? messages.heatmapNoValue : formatNumber(null),
      },
    };
  }

  // What the document asks for and this adapter cannot draw: reported, then drawn without it.
  const usedOptions = [
    ...Object.entries((block.props ?? {}) as Record<string, unknown>)
      .filter(([name, v]) => !NOT_ADAPTER_OPTIONS.has(name) && v !== undefined && v !== false)
      // a type without grid lines ignores `grid`: not a thing the adapter fails to draw
      .filter(
        ([name]) =>
          name !== "grid" || resolveDisplayOptions(block.props, cp.chartType).grid !== undefined,
      )
      .map(([name]) => name),
    // only what is left to draw after the plan
    ...(marks.referenceLines.length > 0 ? ["referenceLines"] : []),
    ...(marks.annotations.length > 0 ? ["annotations"] : []),
  ];
  const unsupported =
    decision.view === "chart"
      ? usedOptions.filter((name) => adapter?.supportsOption?.(name, cp.chartType) === false)
      : [];
  const adapterName = adapter?.name ?? "";
  const unsupportedKey = JSON.stringify(unsupported);
  const report = useAdapterReport(blockId, adapter);
  useEffect(() => {
    for (const name of JSON.parse(unsupportedKey) as string[])
      report(
        OPTION_UNSUPPORTED,
        ["props", name],
        `The chart adapter "${adapterName}" cannot draw the option "${name}".`,
      );
  }, [unsupportedKey, adapterName, report]);
  const reportAdapterError = () =>
    report(
      ADAPTER_ERROR,
      ["props"],
      `The chart adapter "${adapterName}" could not draw this chart.`,
    );
  useEffect(() => {
    if (colorsFailed)
      report(
        ADAPTER_ERROR,
        ["props"],
        `The chart adapter "${adapterName}" could not resolve its colours.`,
      );
  }, [colorsFailed, adapterName, report]);

  // Another set of colours (a series hidden, another scheme) takes one commit to read. Dropping the adapter for it
  // would mount it anew, so the whole previous drawing stays, unless the adapter or the chart type changed.
  // A new assignment is a new draw, also when the box keeps its pixel size.
  const nextKey =
    nextProps === undefined
      ? undefined
      : `${adapters}|${printSize ? "" : measured?.assigned}${drawKey(nextProps, adapter?.component)}`;
  const [kept, setKept] = useState<
    { key: string; adapter: typeof adapter; props: NonNullable<typeof nextProps> } | undefined
  >(undefined);
  if (nextProps !== undefined && nextKey !== undefined) {
    if (kept?.key !== nextKey || kept.adapter !== adapter)
      setKept({ key: nextKey, adapter, props: nextProps });
  } else if (!drawable && kept !== undefined) setKept(undefined);
  const held =
    drawable && colorsPending && kept?.adapter === adapter && kept?.props.chartType === cp.chartType
      ? kept
      : undefined;
  const drawProps = held?.props ?? nextProps;

  const { draw, status: drawnStatus } = useDraw(held?.key ?? nextKey);

  // Whether the drawing has operable marks (operable-marks.ts), which the keyboard trace stands in for.
  const [operableMarks] = useState(createOperableMarks);

  // reportSettled is a fresh closure on most renders: read it through a ref, never as a dependency.
  const reportRef = useRef(reportSettled);
  useEffect(() => {
    reportRef.current = reportSettled;
  });
  // Sends the current status: when it arrives, and again when the frame's raw inputs change. The frame hands out fresh
  // objects (width, data) on re-render and then resets the block to "unsettled" (useBlockSettle compares them with
  // Object.is) although nothing visible changed. No state is set here, so this cannot loop.
  // oxlint-disable react/exhaustive-deps -- the frame's inputs are listed so that the status is sent again for them
  // A kept drawing is not the current one, and neither is a drawing at the size of an earlier assignment: nothing is
  // settled while the colours or the new size are read.
  const status =
    decision.settle ??
    (colorsFailed ? "error" : colorsPending || remeasuring ? undefined : drawnStatus);
  useEffect(() => {
    if (status !== undefined) reportRef.current(status);
  }, [
    data,
    width,
    block.props,
    mode,
    target,
    tier,
    slide,
    hidden,
    colorCount,
    status,
    draw,
    reportSettled,
  ]);
  // oxlint-enable react/exhaustive-deps

  const rootProps = {
    "data-distill-chart": cp.chartType,
    "data-distill-settled": status,
    // A flex column of the frame's full height: the card grows with it and the plot takes what is left (plot-box.tsx).
    // `height: 100%` resolves only when the frame's content area has a definite height (a grid cell that is
    // stretched, `--ds-block-min-height`); in flow, in a report and in print it is auto, so nothing changes there.
    className:
      "ds:flex ds:h-full ds:w-full ds:min-w-0 ds:flex-col ds:[&>section]:min-h-0 ds:[&>section]:flex-1",
    // The measured SVG must not feed into the min-content width of a grid / flex parent.
    style: { contain: "inline-size" } as const,
  };

  // The figure's name lists the series that are drawn: a switched-off series is not in the picture.
  const visibleLabels = seriesLabels.filter((_, i) => !hidden.includes(cp.series[i]?.field ?? ""));
  // On screen the figure's name is the automatic alt text (or `props.alt`); in print it stays the title /
  // description / series names the printed figure always had (a PDF has no alt text, and the label is unchanged).
  // With `legend: "none"` the name is the only text that says what the legend said: the series are appended to a
  // name that is not the automatic one listing them (the title, or `props.alt`), and a pie's slices to any name.
  const figureName = (names: string[]): string => {
    const name =
      target === "print"
        ? (presentText(block.title) ?? presentText(block.description) ?? names.join(", "))
        : chartAltText({
            messages,
            chartType: cp.chartType,
            title: presentText(block.title),
            seriesNames: names,
            rowCount: sourceRows.length,
            alt: cp.alt,
          });
    if (legend !== "none") return name;
    const separator = target === "print" ? ", " : messages.chartAltSeriesSeparator;
    if (isPie) {
      // the legend of a pie named its slices, which no name of a series lists
      const sliceNames = drawnSlices.map((sl) => sl.label);
      return sliceNames.length === 0 ? name : `${name} (${sliceNames.join(separator)})`;
    }
    const listsNames =
      target === "print"
        ? (presentText(block.title) ?? presentText(block.description)) === undefined
        : !cp.alt?.trim();
    return listsNames ? name : `${name} (${names.join(separator)})`;
  };
  // One entry per series; pie / donut: one per drawn slice (never the skipped rows). A single-series
  // cartesian chart has nothing to switch, so it has no legend, except in the all-hidden view: restored
  // state can switch its only series off, and the legend is then the only way back.
  const legendFor = (inAllHiddenView = false): ReactElement | null => {
    if (legend === "none") return null;
    const items: LegendItem[] = isPie
      ? pie.slices.map((sl, i) => ({
          key: `${sl.key}:${i}`,
          name: sl.key,
          label: sl.label,
          detail: sl.percentText,
          color: seriesColor(sl.colorIndex, colorCount),
          // the plot's own style of the slice, not computed again
          cue: { style: slices![i]!.style, line: false },
          hidden: sl.hidden,
        }))
      : cp.series.map((s, i) => ({
          key: `${s.field}:${i}`,
          name: s.field,
          label: seriesLabels[i] ?? s.field,
          color: seriesColor(i, colorCount),
          cue: { style: series[i]?.style ?? {}, line: lines.has(i) },
          hidden: hidden.includes(s.field),
        }));
    if (!isPie && cp.series.length < 2 && !inAllHiddenView) return null;
    return (
      <ChartLegend
        items={items}
        messages={messages}
        onToggle={
          target === "print" ? undefined : (name) => setHiddenSeries(toggleHidden(hidden, name))
        }
      />
    );
  };

  let body: ReactElement;
  if (decision.view === "error") {
    const fallback = (
      <Fallback
        kind={decision.reason === "unsupported" ? "unsupported" : "data-error"}
        // no title: the Card around it already shows it; the retry button's name still carries it
        retryTitle={block.title}
        message={decision.reason === "unsupported" ? messages.unsupportedBlock : messages.error}
        blockId={block.id}
        onRetry={decision.reason === "unsupported" || retry === undefined ? undefined : press}
      />
    );
    // an unsupported type is not a failed block: the error slot is for data
    body =
      decision.reason === "unsupported" ? (
        fallback
      ) : (
        <RetryPressContext.Provider value={press}>
          <ErrorSlot retry={retry}>{fallback}</ErrorSlot>
        </RetryPressContext.Provider>
      );
  } else if (colorsFailed) {
    body = <Fallback kind="render-error" message={messages.error} blockId={block.id} />;
  } else if (decision.view === "empty") {
    body = (
      <EmptySlot>
        <p className="ds:m-0 ds:text-sm ds:wrap-anywhere ds:text-muted-fg">{messages.empty}</p>
      </EmptySlot>
    );
  } else if (decision.view === "all-hidden") {
    body = (
      <div className="ds:flex ds:flex-col ds:gap-2">
        {legendPlacement(tier, placed) === "top" && legendFor(true)}
        <p className="ds:m-0 ds:text-sm ds:text-muted-fg">{messages.allSeriesHidden}</p>
        {legendPlacement(tier, placed) === "bottom" && legendFor(true)}
      </div>
    );
  } else if (decision.view === "too-many-points") {
    body = <p className="ds:m-0 ds:text-sm ds:text-muted-fg">{messages.chartTooManyPoints}</p>;
  } else if (decision.view === "not-loaded") {
    body = <p className="ds:m-0 ds:text-sm ds:text-muted-fg">{messages.chartPrintNotLoaded}</p>;
  } else if (decision.view === "loading" || waitingForMotion) {
    const skeleton = <Skeleton height={printSize?.height ?? drawHeight} />;
    // the slot is for a dataset that is loading, not for the frame before the first drawing
    body =
      decision.view === "loading" ? (
        <LoadingSlot>
          <LoadingStatus
            title={block.title}
            messages={messages}
            height={printSize?.height ?? drawHeight}
          />
        </LoadingSlot>
      ) : (
        skeleton
      );
  } else {
    const placement = legendPlacement(tier, placed);
    const c = cp.centerValue;
    const centre =
      cp.chartType === "donut" && c !== undefined
        ? { value: format.number(c.value, c.format), label: c.label }
        : undefined;
    // Asked of the adapter, not of its component: a missing `component` must throw, into the boundary below.
    const Adapter = adapter?.component as ComponentType<ChartAdapterProps>;
    const figure = (describedBy: string | undefined) => (
      <PlotBox
        label={figureName(isPie ? seriesLabels.slice(0, 1) : visibleLabels)}
        describedBy={describedBy}
        operable={marked.props.onMarkClick !== undefined}
        beside={
          target === "screen" && (
            <TraceInput
              drawing={drawnStatus === "error" ? undefined : drawProps}
              drawingKey={held?.key ?? nextKey}
              drawn={drawnStatus === "success"}
              label={
                presentText(block.title) ??
                figureName(isPie ? seriesLabels.slice(0, 1) : visibleLabels)
              }
              words={{
                noValue: messages.heatmapNoValue,
                separator: messages.chartAltSeriesSeparator,
              }}
            />
          )
        }
        printSize={printSize}
        screenHeight={drawHeight}
        minWidth={minWidth}
        measureRef={setMeasureElement}
      >
        {adapter !== undefined && drawProps !== undefined && draw !== undefined && (
          <AdapterBoundary onThrow={reportAdapterError}>
            <Adapter {...drawProps} onSettled={draw.onSettled} />
          </AdapterBoundary>
        )}
      </PlotBox>
    );
    body = (
      <OperableMarksContext.Provider value={operableMarks}>
        <div className="ds:flex ds:min-h-0 ds:flex-1 ds:flex-col ds:gap-2">
          {placement === "top" && legendFor()}
          {isPie ? (
            <CentredPlot
              printed={target === "print"}
              centre={centre}
              centerValueName={messages.centerValueLabel}
            >
              {figure}
            </CentredPlot>
          ) : (
            figure(undefined)
          )}
          {cp.chartType === "heatmap" && series[0] !== undefined && (
            <HeatmapScale color={series[0].color} />
          )}
          {placement === "bottom" && legendFor()}
          {!isPie && (
            <AnnotationList
              annotations={marks.annotations}
              messages={messages}
              visuallyHidden={!numberedMarks}
            />
          )}
        </div>
      </OperableMarksContext.Provider>
    );
  }

  return (
    <div
      ref={setHost}
      {...rootProps}
      // `ds:relative` holds the sr-only notes (they are absolute). The ring is for the focus a retry puts
      // here: the same keyboard ring as the controls.
      className={[
        rootProps.className,
        (announcement || marked.status !== undefined) && "ds:relative",
        announcement &&
          "ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)",
      ]
        .filter(Boolean)
        .join(" ")}
      onBlur={announcement?.onBlur}
    >
      <PatternDefs patterns={[...patterns.values()]} />
      <Card title={presentText(block.title)} description={presentText(block.description)}>
        {body}
        {marked.status !== undefined && (
          <p aria-live="polite" data-distill-cross-filter-status="" className="ds:sr-only">
            {marked.status}
          </p>
        )}
      </Card>
      {announcement && (
        <span aria-live="polite" className="ds:sr-only">
          {announcement.note}
        </span>
      )}
    </div>
  );
}
