import type { Column } from "@8sk-tty/distill-schema";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { flushSync } from "react-dom";
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";
import { allColumnsOf } from "../../data/columns.ts";
import { useBlockEnvironment } from "../../renderer/environment.ts";
import { useBlockDiagnostic } from "../diagnostic-path.ts";
import type { BlockComponentProps, SettleStatus } from "../../types.ts";
import { Card, Fallback, Skeleton } from "../../ui/index.tsx";
import { presentText } from "../present-text.ts";
import { AnnotationList } from "./annotation-list.tsx";
import { CartesianPlot } from "./cartesian.tsx";
import { chartAltText } from "./alt.ts";
import { ChartLegend, type LegendItem } from "./legend.tsx";
import { isAllHidden, toggleHidden } from "./legend-logic.ts";
import { PiePlot } from "./pie.tsx";
import { buildPieSlices, pieSkippedDiagnostic, pieStateDiagnostics } from "./pie-logic.ts";
import { annotationUnmatchedDiagnostics, planMarks, planSeries, type AxisId } from "./plan.ts";
import {
  decideChartView,
  isInteractionMutation,
  isPainted,
  legendPlacement,
  measureZoomedAxisWidths,
  printChartSize,
  slidesPrintChartSize,
  readChartProps,
  screenChartHeight,
  seriesColor,
  seriesColorCount,
  seriesLabel,
  shouldAnimate,
  toChartRows,
  withLineStacks,
  type PaintedChartType,
  type SupportedChartType,
} from "./logic.ts";

/**
 * The chart counts as final once its DOM has not changed for this long: longer than a layout pass
 * (the Y axis re-measures its labels right after mounting) and than the gap between animation frames.
 */
const QUIET_MS = 150;
/** If the animation frame has not run this long after it was queued (hidden tab), check anyway. */
const RAF_FALLBACK_MS = 100;

/** Keeps the previous array while its elements are identical (data layers may hand out a new array every render). */
function useStableArray<T>(next: readonly T[]): readonly T[] {
  const ref = useRef(next);
  const prev = ref.current;
  if (prev !== next && (prev.length !== next.length || prev.some((v, i) => !Object.is(v, next[i]))))
    ref.current = next;
  return ref.current;
}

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

const Y_AXIS_IDS = ["primary", "secondary"] as const;

/**
 * An explicit width per y axis for a printed chart that is zoomed out; an axis without an entry stays automatic.
 * It is applied as soon as the tick labels appear (a mutation observer, so before the browser lays
 * out a Ctrl+P page), and the change restarts the settle timer, so readiness waits for it.
 */
function useZoomedAxisWidths(
  plotRef: React.RefObject<HTMLDivElement | null>,
  token: object,
  enabled: boolean,
): Partial<Record<AxisId, number>> | undefined {
  const [axes, setAxes] = useState<
    { token: object; widths: Partial<Record<AxisId, number>> } | undefined
  >(undefined);
  useIsomorphicLayoutEffect(() => {
    const plot = plotRef.current;
    if (!enabled || !plot) return;
    let applied = "";
    const correct = (apply: (change: () => void) => void) => {
      const widths = measureZoomedAxisWidths(plot, Y_AXIS_IDS);
      const key = JSON.stringify(widths);
      if (key === "{}" || key === applied) return;
      applied = key;
      apply(() => setAxes({ token, widths }));
    };
    const observer = new MutationObserver(() => correct(flushSync));
    observer.observe(plot, { subtree: true, childList: true, characterData: true });
    correct((change) => change());
    return () => observer.disconnect();
  }, [plotRef, token, enabled]);
  return axes?.token === token ? axes.widths : undefined;
}

type Settled = { token: object; status: SettleStatus };

export function Chart(props: BlockComponentProps<unknown>) {
  const { block, data, mode, target, tier, format, reportSettled } = props;
  const { width, messages, hiddenSeries, setHiddenSeries, palette, slide } = useBlockEnvironment();
  const cp = readChartProps(block.props);
  const chartType = cp.chartType as SupportedChartType;
  const isPie = cp.chartType === "pie" || cp.chartType === "donut";
  const colorCount = seriesColorCount(palette);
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
  const hidden = useStableArray<string>(hiddenSeries);
  const visibleFields = fields.filter((f) => !hidden.includes(f));
  // Which Recharts chart, series, axes and stacks are drawn (plan.ts); pie / donut do not use it.
  const plan = planSeries({ cp, hidden, columns });
  // oxlint-disable react/exhaustive-deps, react/use-memo -- `.join(...)` / `JSON.stringify` are stable value keys for the series list and the stack groups (fresh arrays on every render)
  const chartRows = useMemo(() => {
    const rows = toChartRows(sourceRows, cp.x, fields);
    // A stacked line adds up the lines that are drawn on its axis, so switching one off re-stacks the rest.
    return withLineStacks(rows, plan.lineStackGroups);
  }, [sourceRows, cp.x, fields.join("\u0000"), JSON.stringify(plan.lineStackGroups)]);
  // oxlint-enable react/exhaustive-deps, react/use-memo
  // A series without any value draws no geometry (and may render no group), so only series with data are probed.
  const seriesWithPoints = visibleFields.filter((f) => chartRows.some((r) => r[f] !== null)).length;
  // Reference lines and annotations that are drawn, and the annotations that match nothing (pie / donut have none).
  const marks = isPie
    ? { referenceLines: [], annotations: [], unmatched: [] }
    : planMarks({ cp, series: plan, rows: chartRows });
  // A narrow screen draws numbers in the figure and the text in a list below it; print and wider tiers draw the text.
  const numberedMarks = tier === "narrow" && target !== "print";

  // pie / donut: one slice per row with a value above 0 (the rest is not drawn); the legend lists these.
  const pieSeries = cp.series[0];
  const pie =
    isPie && pieSeries !== undefined
      ? buildPieSlices({
          columns,
          rows: sourceRows,
          x: cp.x,
          field: pieSeries.field,
          percentField: cp.percentField,
          hidden,
          format,
          valueFormat: pieSeries.format,
          colorCount,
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
  // Everything is switched off: the figure gives way to a message. A pie / donut with no slice at all (no
  // row has a value above 0) has nothing switched off, so it is an empty chart, not an all-hidden one.
  const allHidden = isPie
    ? pie.slices.length > 0 && drawnSlices.length === 0
    : isAllHidden(fields, hidden);
  const decision = decideChartView({
    chartType: cp.chartType,
    data,
    allHidden,
    nothingToDraw: isPie && pie.slices.length === 0,
  });
  // Two more reports from the rows, same path and same rules as `chart_value_skipped` (an effect, one per value and
  // document):
  // - a pie / donut `hiddenSeries[blockId]` value that is no slice key (`renderer/state.ts` cannot know the keys: they
  //   come from the rows): `series_state_invalid`;
  // - an annotation that matches no row or no value of its series: `chart_annotation_unmatched`.
  // Neither is reported before the chart has rows to compare with (a loading dataset has none, and an empty one has
  // none either: `planMarks` returns no `unmatched` without rows, `pieStateDiagnostics` no report without keys).
  const rowsKnown = decision.view !== "loading" && decision.view !== "error";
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
  // What the settle check waits for: one Recharts group per drawn series (pie / donut: the one pie group).
  const paintedGroups = isPie ? (drawnSlices.length > 0 ? 1 : 0) : seriesWithPoints;
  // Which groups they are: the plain chart's own kind, or any of bar / line / area for a composed chart.
  const paintedType: PaintedChartType = isPie ? chartType : plan.kind;

  // Motion: only a dashboard on screen can animate, and only once the preference is known.
  const reducedMotion = useReducedMotion();
  const needsMotionPreference = mode === "dashboard" && target === "screen";
  const waitingForMotion =
    decision.view === "chart" && needsMotionPreference && reducedMotion === undefined;
  const animate = shouldAnimate({ mode, target, reducedMotion: reducedMotion ?? true });

  // Everything the painted output depends on, as primitives / stable identities (the data layer
  // and the frame hand out fresh objects on every render; those must not restart settling).
  const widthKey = width.kind === "flow" ? `flow:${width.width}` : `grid:${width.span}`;
  const propsKey = JSON.stringify(cp);
  const token = useMemo(
    () => ({}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      decision.view,
      waitingForMotion,
      propsKey,
      hidden,
      colorCount,
      widthKey,
      mode,
      target,
      tier,
      animate,
      sourceRows,
      columns,
      screenHeight,
      printWidth,
      printHeight,
    ],
  );

  const [settled, setSettled] = useState<Settled | undefined>(undefined);
  const [animationOffFor, setAnimationOff] = useState<object | undefined>(undefined);
  const plotRef = useRef<HTMLDivElement>(null);
  const yAxisWidths = useZoomedAxisWidths(
    plotRef,
    token,
    target === "print" && decision.view === "chart" && !waitingForMotion,
  );
  // reportSettled is a fresh closure on most renders: read it through a ref, never as a dependency.
  const reportRef = useRef(reportSettled);
  useEffect(() => {
    reportRef.current = reportSettled;
  });

  // Settle: always from an effect, again whenever the inputs change, never before the paint.
  // "Painted" is not enough: Recharts re-lays out after its first paint (the Y axis measures its
  // tick labels) and an animated series keeps rewriting its geometry. So the chart settles
  // "success" once it is painted AND its subtree has been quiet for QUIET_MS, checked in a frame.
  // Recharts also replays its animation on any re-render (even the one that shows
  // data-distill-settled), so an animated chart first turns the animation off, waits for quiet
  // again, and only then reports.
  // oxlint-disable react/exhaustive-deps -- the settle effect runs once per `token` (one per set of rendering inputs); everything else is read when it runs
  useEffect(() => {
    if (decision.settle !== undefined) {
      reportRef.current(decision.settle);
      return;
    }
    // loading / waiting for the motion preference: not on screen as a chart yet, so nothing to report.
    if (decision.view !== "chart" || waitingForMotion) return;
    const plot = plotRef.current;
    if (!plot) return;
    let cancelled = false;
    let done = false;
    let animationOff = !animate;
    let frame = 0;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
    let quietTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (status: SettleStatus) => {
      if (cancelled || done) return;
      done = true;
      setSettled({ token, status });
      reportRef.current(status);
    };
    const check = () => {
      if (cancelled || done) return;
      if (!isPainted(plot, paintedType, paintedGroups, paintedGroups > 0)) return schedule(); // not in the DOM yet
      if (!animationOff) {
        animationOff = true;
        setAnimationOff(token);
        return schedule(); // the re-render may touch the SVG once more: wait for quiet again
      }
      finish("success");
    };
    const schedule = () => {
      if (quietTimer !== undefined) clearTimeout(quietTimer);
      quietTimer = setTimeout(() => {
        // Check in a frame, but race it with a short timer: rAF never runs in a hidden tab, including a
        // tab that became hidden after the frame was queued (a PDF run, a background tab).
        const run = () => {
          cancelAnimationFrame(frame);
          if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
          check();
        };
        frame = requestAnimationFrame(run);
        fallbackTimer = setTimeout(run, RAF_FALLBACK_MS);
      }, QUIET_MS);
    };
    // Pointer-driven changes (tooltip box, cursor, active dot) are not "the chart still moving".
    const observer = new MutationObserver((records) => {
      if (records.some((r) => !isInteractionMutation(r))) schedule();
    });
    observer.observe(plot, {
      subtree: true,
      attributes: true,
      childList: true,
      characterData: true,
    });
    // No self-timeout: a good chart never becomes a permanent error because it was slow to go quiet;
    // readyTimeout is the only backstop.
    schedule();
    return () => {
      cancelled = true;
      observer.disconnect();
      cancelAnimationFrame(frame);
      if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
      if (quietTimer !== undefined) clearTimeout(quietTimer);
    };
  }, [token]);
  // oxlint-enable react/exhaustive-deps

  // Carry-over (contract: useBlockSettle compares the frame's raw inputs with Object.is). The
  // frame hands out fresh objects (width, data) on re-render; the readiness then resets this
  // block to "unsettled" although nothing visible changed (our token did not). Re-send the
  // current status for exactly those raw inputs, with the CURRENT reporter. `settled` / `token` are
  // deps so it also re-sends right after setSettled. No state is set here, so this cannot loop.
  // oxlint-disable react/exhaustive-deps -- `decision.settle` is derived from the listed inputs
  useEffect(() => {
    if (decision.settle !== undefined) reportRef.current(decision.settle);
    else if (settled !== undefined && settled.token === token) reportRef.current(settled.status);
  }, [data, width, block.props, mode, target, tier, settled, token, reportSettled]);
  // oxlint-enable react/exhaustive-deps

  const settledAttr = decision.settle ?? (settled?.token === token ? settled.status : undefined);
  const rootProps = {
    "data-distill-chart": chartType,
    "data-distill-settled": settledAttr,
    // A flex column of the frame's full height: the card grows with it and the plot takes what is left (plot-box.tsx).
    // `height: 100%` resolves only when the frame's content area has a definite height (a grid cell that is
    // stretched, `--ds-block-min-height`); in flow, in a report and in print it is auto, so nothing changes there.
    className:
      "ds:flex ds:h-full ds:w-full ds:min-w-0 ds:flex-col ds:[&>section]:min-h-0 ds:[&>section]:flex-1",
    // The measured SVG must not feed into the min-content width of a grid / flex parent.
    style: { contain: "inline-size" } as const,
  };

  const seriesLabels = cp.series.map((s) => seriesLabel(s, columns));
  // The figure's name lists the series that are drawn: a switched-off series is not in the picture.
  const visibleLabels = seriesLabels.filter((_, i) => !hidden.includes(cp.series[i]?.field ?? ""));
  // On screen the figure's name is the automatic alt text (or `props.alt`); in print it stays the title /
  // description / series names the printed figure always had (a PDF has no alt text, and the label is unchanged).
  const figureName = (names: string[]): string =>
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
  // One entry per series; pie / donut: one per drawn slice (never the skipped rows). A single-series
  // cartesian chart has nothing to switch, so it has no legend, except in the all-hidden view: restored
  // state can switch its only series off, and the legend is then the only way back.
  const legendFor = (inAllHiddenView = false): ReactElement | null => {
    const items: LegendItem[] = isPie
      ? pie.slices.map((sl, i) => ({
          key: `${sl.key}:${i}`,
          name: sl.key,
          label: sl.label,
          detail: sl.percentText,
          color: seriesColor(sl.colorIndex, colorCount),
          hidden: sl.hidden,
        }))
      : cp.series.map((s, i) => ({
          key: `${s.field}:${i}`,
          name: s.field,
          label: seriesLabels[i] ?? s.field,
          color: seriesColor(i, colorCount),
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
    body = (
      <Fallback
        kind={decision.reason === "unsupported" ? "unsupported" : "data-error"}
        // no title: the Card around it already shows it
        message={decision.reason === "unsupported" ? messages.unsupportedBlock : messages.error}
        blockId={block.id}
      />
    );
  } else if (decision.view === "empty") {
    body = <p className="ds:m-0 ds:text-sm ds:text-muted-fg">{messages.empty}</p>;
  } else if (decision.view === "all-hidden") {
    body = (
      <div className="ds:flex ds:flex-col ds:gap-2">
        {legendPlacement(tier) === "top" && legendFor(true)}
        <p className="ds:m-0 ds:text-sm ds:text-muted-fg">{messages.allSeriesHidden}</p>
        {legendPlacement(tier) === "bottom" && legendFor(true)}
      </div>
    );
  } else if (decision.view === "loading" || waitingForMotion) {
    body = <Skeleton height={printSize?.height ?? screenHeight} />;
  } else {
    const common = {
      cp,
      format,
      tier,
      // Recharts replays its animation whenever the chart re-renders for any reason, so the animation
      // is only on for the first paint of each input set (see the settle effect).
      animate: animate && animationOffFor !== token,
      printSize,
      screenHeight,
      plotRef,
      colorCount,
    };
    const placement = legendPlacement(tier);
    let plot: ReactElement;
    if (isPie) {
      plot = (
        <PiePlot
          {...common}
          chartType={chartType as "pie" | "donut"}
          drawn={drawnSlices}
          label={figureName(seriesLabels.slice(0, 1))}
          centerValueName={messages.centerValueLabel}
        />
      );
    } else {
      plot = (
        <CartesianPlot
          {...common}
          plan={plan}
          marks={marks}
          numberedMarks={numberedMarks}
          columns={columns}
          rows={chartRows}
          labels={seriesLabels}
          label={figureName(visibleLabels)}
          yAxisWidths={yAxisWidths}
        />
      );
    }
    body = (
      <div className="ds:flex ds:min-h-0 ds:flex-1 ds:flex-col ds:gap-2">
        {placement === "top" && legendFor()}
        {plot}
        {placement === "bottom" && legendFor()}
        {!isPie && (
          <AnnotationList
            annotations={marks.annotations}
            messages={messages}
            visuallyHidden={!numberedMarks}
          />
        )}
      </div>
    );
  }

  return (
    <div {...rootProps}>
      <Card title={block.title} description={presentText(block.description)}>
        {body}
      </Card>
    </div>
  );
}
