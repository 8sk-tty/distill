// The built-in chart adapter (docs/design/v1/m6.md 3.1): Recharts, drawn from the adapter props alone. It plans the
// series and axes (`plan.ts`), draws the cartesian or the pie plot or one of the plots of `adapters/`, and owns the detection of "the drawing has
// stopped", which reads Recharts' own DOM. `onSettled` is one function per draw, so it is also the draw's token.
import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";
import type { ChartAdapter, ChartAdapterProps } from "./adapter.ts";
import type { Drawing } from "./adapters/drawing.ts";
import { funnelDrawing } from "./adapters/funnel.tsx";
import { waterfallDrawing } from "./adapters/waterfall.tsx";
import { scatterDrawing } from "./adapters/scatter.tsx";
import { heatmapDrawing } from "./adapters/heatmap.tsx";
import { CartesianPlot } from "./cartesian.tsx";
import { MarkLayer, wrapsMarks } from "./mark-layer.tsx";
import {
  isInteractionMutation,
  isPainted,
  measureZoomedAxisWidths,
  toChartRows,
  withLineStacks,
  type PaintedChartType,
} from "./logic.ts";
import { PieDrawing } from "./pie.tsx";
import { planSeries, type AxisId, type SeriesPlan } from "./plan.ts";
import { rechartsSupports } from "./registry.ts";

/**
 * The chart counts as final once its DOM has not changed for this long: longer than a layout pass
 * (the Y axis re-measures its labels right after mounting) and than the gap between animation frames.
 */
const QUIET_MS = 150;
/** If the animation frame has not run this long after it was queued (hidden tab), check anyway. */
const RAF_FALLBACK_MS = 100;

const Y_AXIS_IDS = ["primary", "secondary"] as const;

/** The chart types that are neither a plan of bar / line / area series nor a pie. */
const DRAWINGS: Partial<Record<string, (p: ChartAdapterProps, plan: SeriesPlan) => Drawing>> = {
  heatmap: heatmapDrawing,
  scatter: scatterDrawing,
  waterfall: waterfallDrawing,
  funnel: funnelDrawing,
};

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

/**
 * What a drawing shows, apart from its size. Recharts replays its animation whenever the chart re-renders for any
 * reason, so it is on only for the first paint of each of these (with each set of rows). A new size alone is not
 * one: a resize does not animate again.
 */
export function drawingKey(p: ChartAdapterProps, tier: ChartAdapterProps["tier"]): string {
  return JSON.stringify([
    p.chartType,
    p.options,
    p.stacked,
    p.mode,
    p.target,
    tier,
    p.series.map((s) => [s.key, s.label, s.color, s.hidden, s.style]),
    p.slices?.map((s) => [s.key, s.colorIndex, s.hidden, s.style]),
    p.toneStyles,
  ]);
}

export function RechartsChart(p: ChartAdapterProps) {
  const { chartType, series, rows, width, height, tier, onSettled } = p;
  const isPie = chartType === "pie" || chartType === "donut";
  const printed = p.target === "print";

  const plan = planSeries({
    cp: {
      chartType,
      stacked: p.stacked,
      series: p.options.series ?? series.map((s) => ({ field: s.key })),
      axes: p.options.axes ?? {},
    },
    hidden: series.filter((s) => s.hidden).map((s) => s.key),
    // The formats come resolved in `axisFormat` and each series' `format`; no column is read.
    columns: [],
  });
  const chartRows = withLineStacks(
    toChartRows(
      rows,
      p.x.key,
      series.map((s) => s.key),
    ),
    plan.lineStackGroups,
  );
  const drawn = (p.slices ?? []).filter((s) => !s.hidden);
  const drawing = DRAWINGS[chartType]?.(p, plan);
  // A series without any value draws no geometry (and may render no group), so only series with data are probed.
  const paintedGroups = drawing
    ? drawing.groups
    : isPie
      ? drawn.length > 0
        ? 1
        : 0
      : series.filter((s) => !s.hidden && chartRows.some((r) => r[s.key] !== null)).length;
  // Which groups they are: the plain chart's own kind, or any of bar / line / area for a composed chart.
  const paintedType: PaintedChartType =
    drawing || isPie ? (chartType as PaintedChartType) : plan.kind;

  const selected = new Set(p.selectedValues);
  const selectedKey = p.selectedField ?? p.x.key;
  const selectedRows = new Set(
    rows.flatMap((row, i) => {
      const value = row[selectedKey];
      return value !== null && value !== undefined && selected.has(String(value)) ? [i] : [];
    }),
  );

  const valuesKey = drawingKey(p, tier);
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- a restart key: the memo body reads none of the inputs
  const values = useMemo(() => ({}), [valuesKey, rows]);
  const [animationOffFor, setAnimationOff] = useState<object | undefined>(undefined);

  const plotRef = useRef<HTMLDivElement>(null);
  const yAxisWidths = useZoomedAxisWidths(plotRef, onSettled, printed);

  // Settle: the chart is final once it is painted AND its subtree has been quiet for QUIET_MS (checked in a frame).
  // "Painted" is not enough: Recharts re-lays out after its first paint (the Y axis measures its tick labels) and an
  // animated series keeps rewriting its geometry. An animated chart first turns the animation off (the re-render
  // would replay it), waits for quiet again, and only then reports.
  // oxlint-disable react/exhaustive-deps -- once per draw (`onSettled`); everything else is read when the draw starts
  useEffect(() => {
    if (rows.length === 0) {
      onSettled("empty");
      return;
    }
    const plot = plotRef.current;
    if (!plot) {
      onSettled("error");
      return;
    }
    let done = false;
    let animationOff = !p.animate || animationOffFor === values;
    let frame = 0;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
    let quietTimer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      if (done) return;
      if (!isPainted(plot, paintedType, paintedGroups, paintedGroups > 0)) return schedule(); // not in the DOM yet
      if (!animationOff) {
        animationOff = true;
        setAnimationOff(values);
        return schedule(); // the re-render may touch the SVG once more: wait for quiet again
      }
      done = true;
      onSettled("success");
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
      done = true;
      observer.disconnect();
      cancelAnimationFrame(frame);
      if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
      if (quietTimer !== undefined) clearTimeout(quietTimer);
    };
  }, [onSettled]);
  // oxlint-enable react/exhaustive-deps

  const animate = p.animate && animationOffFor !== values;
  const size = { width, height };
  return (
    <MarkLayer props={p} boxRef={plotRef} style={size}>
      {drawing ? (
        drawing.render({ animate, yAxisWidths })
      ) : isPie ? (
        <PieDrawing
          chartType={chartType as "pie" | "donut"}
          slices={drawn}
          tier={tier}
          animate={animate}
          size={size}
          printed={printed}
          themeColors={p.themeColors}
          labelled={p.options.dataLabels === true}
          field={series[0]?.key}
          wraps={wrapsMarks(p)}
        />
      ) : (
        <CartesianPlot
          x={p.x}
          series={series}
          plan={plan}
          marks={p.marks}
          rows={chartRows}
          axisFormat={p.axisFormat}
          formatNumber={p.formatNumber}
          themeColors={p.themeColors}
          dataLabels={p.options.dataLabels}
          grid={p.options.grid}
          tier={tier}
          animate={animate}
          size={size}
          yAxisWidths={yAxisWidths}
          printed={printed}
          wraps={wrapsMarks(p)}
          operable={p.onMarkClick !== undefined}
          selectedRows={selectedRows}
        />
      )}
    </MarkLayer>
  );
}

export const rechartsAdapter: ChartAdapter = {
  name: "recharts",
  supports: rechartsSupports,
  // Heatmap and funnel have no place for a reference line or an annotation.
  supportsOption: (name, chartType) =>
    (chartType !== "heatmap" && chartType !== "funnel") ||
    (name !== "referenceLines" && name !== "annotations"),
  component: RechartsChart,
};
