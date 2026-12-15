import type { Column } from "@8sk-tty/distill-schema";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { flushSync } from "react-dom";
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";
import { useBlockEnvironment } from "../../renderer/environment.ts";
import type { BlockComponentProps, SettleStatus } from "../../types.ts";
import { Card, Fallback, Skeleton } from "../../ui/index.tsx";
import { presentText } from "../present-text.ts";
import { CartesianPlot } from "./cartesian.tsx";
import { ChartLegend } from "./legend.tsx";
import {
  decideChartView,
  isInteractionMutation,
  isPainted,
  legendPlacement,
  measureZoomedAxisWidth,
  printChartSize,
  readChartProps,
  screenChartHeight,
  seriesColor,
  seriesLabel,
  shouldAnimate,
  toChartRows,
  withLineStack,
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

/**
 * An explicit y-axis width for a printed chart that is zoomed out; undefined leaves it automatic.
 * It is applied as soon as the tick labels appear (a mutation observer, so before the browser lays
 * out a Ctrl+P page), and the change restarts the settle timer, so readiness waits for it.
 */
function useZoomedAxisWidth(
  plotRef: React.RefObject<HTMLDivElement | null>,
  token: object,
  enabled: boolean,
): number | undefined {
  const [axis, setAxis] = useState<{ token: object; width: number } | undefined>(undefined);
  useIsomorphicLayoutEffect(() => {
    const plot = plotRef.current;
    if (!enabled || !plot) return;
    let applied: number | undefined;
    const correct = (apply: (change: () => void) => void) => {
      const ticks = plot.querySelectorAll<SVGTextElement>(".recharts-yAxis-tick-labels text");
      const width = measureZoomedAxisWidth(ticks);
      if (width === undefined || width === applied) return;
      applied = width;
      apply(() => setAxis({ token, width }));
    };
    const observer = new MutationObserver(() => correct(flushSync));
    observer.observe(plot, { subtree: true, childList: true, characterData: true });
    correct((change) => change());
    return () => observer.disconnect();
  }, [plotRef, token, enabled]);
  return axis?.token === token ? axis.width : undefined;
}

type Settled = { token: object; status: SettleStatus };

export function Chart(props: BlockComponentProps<unknown>) {
  const { block, data, mode, target, tier, format, reportSettled } = props;
  const { width, messages } = useBlockEnvironment();
  const cp = readChartProps(block.props);
  const decision = decideChartView({ chartType: cp.chartType, data });
  const chartType = cp.chartType as SupportedChartType;

  const columns = useStableArray<Column>(data?.columns ?? []);
  const sourceRows = useStableArray(data !== undefined && data.kind !== "ref" ? data.rows : []);
  const fields = cp.series.map((s) => s.field);
  const stackLine = cp.stacked && cp.chartType === "line";
  // oxlint-disable react/exhaustive-deps, react/use-memo -- `fields.join(...)` is a stable value key for the series list (a fresh array on every render)
  const chartRows = useMemo(() => {
    const rows = toChartRows(sourceRows, cp.x, fields);
    return stackLine ? withLineStack(rows, fields) : rows;
  }, [sourceRows, cp.x, fields.join("\u0000"), stackLine]);
  // oxlint-enable react/exhaustive-deps, react/use-memo
  // A series without any value draws no geometry (and may render no group), so only series with data are probed.
  const seriesWithPoints = fields.filter((f) => chartRows.some((r) => r[f] !== null)).length;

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
      widthKey,
      mode,
      target,
      tier,
      animate,
      sourceRows,
      columns,
    ],
  );

  const [settled, setSettled] = useState<Settled | undefined>(undefined);
  const [animationOffFor, setAnimationOff] = useState<object | undefined>(undefined);
  const plotRef = useRef<HTMLDivElement>(null);
  const yAxisWidth = useZoomedAxisWidth(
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
      if (!isPainted(plot, chartType, seriesWithPoints, seriesWithPoints > 0)) return schedule(); // not in the DOM yet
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
    className: "ds:w-full ds:min-w-0",
    // The measured SVG must not feed into the min-content width of a grid / flex parent.
    style: { contain: "inline-size" } as const,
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
  } else if (decision.view === "loading" || waitingForMotion) {
    body = (
      <Skeleton
        height={target === "print" ? printChartSize(width).height : screenChartHeight(tier)}
      />
    );
  } else {
    const labels = cp.series.map((s) => seriesLabel(s, columns));
    const legend = (
      <ChartLegend
        items={cp.series.map((s, i) => ({
          key: `${s.field}:${i}`,
          label: labels[i] ?? s.field,
          color: seriesColor(i),
        }))}
      />
    );
    const placement = legendPlacement(tier);
    const plot = (
      <CartesianPlot
        chartType={chartType}
        cp={cp}
        columns={columns}
        rows={chartRows}
        stackLine={stackLine}
        labels={labels}
        format={format}
        tier={tier}
        // Recharts replays its animation whenever the chart re-renders for any reason, so the animation
        // is only on for the first paint of each input set (see the settle effect).
        animate={animate && animationOffFor !== token}
        printSize={target === "print" ? printChartSize(width) : undefined}
        screenHeight={screenChartHeight(tier)}
        label={presentText(block.title) ?? presentText(block.description) ?? labels.join(", ")}
        plotRef={plotRef}
        yAxisWidth={yAxisWidth}
      />
    );
    body = (
      <div className="ds:flex ds:flex-col ds:gap-2">
        {placement === "top" && legend}
        {plot}
        {placement === "bottom" && legend}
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
