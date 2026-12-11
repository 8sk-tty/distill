import type { Column, Format } from "@8sk-tty/distill-schema";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { flushSync } from "react-dom";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";
import { useBlockEnvironment } from "../../renderer/environment.ts";
import type { BlockComponentProps, Formatters, SettleStatus, Tier } from "../../types.ts";
import { Card, Fallback, Skeleton } from "../../ui/index.tsx";
import { presentText } from "../present-text.ts";
import {
  decideChartView,
  isInteractionMutation,
  isPainted,
  legendPlacement,
  maxVisibleTicks,
  printChartSize,
  screenChartHeight,
  seriesColor,
  seriesLabel,
  shouldAnimate,
  thinValues,
  toFiniteNumber,
  STACK_PREFIX,
  stackDataKey,
  toChartRows,
  uniqueTickValues,
  withLineStack,
  X_KEY,
  xFormatterKind,
  zoomedAxisWidth,
  type ChartRow,
  type SupportedChartType,
} from "./logic.ts";

/** Length of the dashboard animation. */
const ANIMATION_MS = 300;
/**
 * The chart counts as final once its DOM has not changed for this long: longer than a layout pass
 * (the Y axis re-measures its labels right after mounting) and than the gap between animation frames.
 */
const QUIET_MS = 150;
/** If the animation frame has not run this long after it was queued (hidden tab), check anyway. */
const RAF_FALLBACK_MS = 100;

// Theme tokens (theme.css): axis text, grid lines and tooltip cursor. SVG props take the variable string.
const MUTED = "var(--ds-muted-fg)";
const GRID = "var(--ds-border)";
const CURSOR_FILL = "var(--ds-muted)";
const TICK = { fill: MUTED, fontSize: 12 } as const;

interface ChartProps {
  chartType: string;
  x: string;
  series: { field: string; label?: string | undefined; format?: Format | undefined }[];
  stacked: boolean;
}

/** `block.props` is validated by the schema parser; stay defensive because the type here is `unknown`. */
function readChartProps(raw: unknown): ChartProps {
  const p = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    chartType: typeof p.chartType === "string" ? p.chartType : "",
    x: typeof p.x === "string" ? p.x : "",
    series: Array.isArray(p.series) ? (p.series as ChartProps["series"]) : [],
    stacked: p.stacked === true,
  };
}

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
      const width = zoomedAxisWidth(
        Array.from(ticks, (tick) => ({
          layout: tick.getBBox?.().width ?? 0,
          painted: tick.getBoundingClientRect().width,
        })),
      );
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
      <ul
        data-distill-chart-legend=""
        className="ds:m-0 ds:flex ds:list-none ds:flex-wrap ds:gap-x-4 ds:gap-y-1 ds:p-0 ds:text-sm ds:text-muted-fg"
      >
        {cp.series.map((s, i) => (
          <li key={`${s.field}:${i}`} className="ds:inline-flex ds:items-center ds:gap-1.5">
            <span
              aria-hidden="true"
              style={{ width: 10, height: 10, borderRadius: 2, background: seriesColor(i) }}
            />
            {labels[i]}
          </li>
        ))}
      </ul>
    );
    const placement = legendPlacement(tier);
    const plot = (
      <PlotArea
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

interface PlotAreaProps {
  chartType: SupportedChartType;
  cp: ChartProps;
  columns: readonly Column[];
  rows: ChartRow[];
  /** stacked line: the lines are drawn from the cumulative values (own values stay in the rows). */
  stackLine: boolean;
  labels: string[];
  format: Formatters;
  tier: Tier;
  animate: boolean;
  /** Set only for target="print": the chart then has this fixed size. */
  printSize: { width: number; height: number } | undefined;
  screenHeight: number;
  label: string;
  plotRef: React.RefObject<HTMLDivElement | null>;
  yAxisWidth: number | undefined;
}

function PlotArea(p: PlotAreaProps) {
  const { cp, columns, rows, format, tier, animate, printSize } = p;
  const xColumn = columns.find((c) => c.key === cp.x);
  const kind = xFormatterKind(xColumn?.type);
  const formatX = (v: unknown): string => {
    if (v === null || v === undefined || v === "") return format.number(null);
    switch (kind) {
      case "date":
        return format.date(String(v), xColumn?.format);
      case "datetime":
        return format.datetime(String(v), xColumn?.format);
      case "number": {
        const n = toFiniteNumber(v);
        return n === undefined ? String(v) : format.number(n, xColumn?.format);
      }
      default:
        return String(v);
    }
  };
  const seriesFormat = (field: string): Format | undefined => {
    const s = cp.series.find((x) => x.field === field);
    return s?.format ?? columns.find((c) => c.key === field)?.format;
  };
  const formatValue = (v: unknown, field: string) =>
    format.number(typeof v === "number" ? v : null, seriesFormat(field));
  // The Y axis has one scale, so it uses the format of the first series.
  const yField = cp.series[0]?.field ?? "";

  const maxTicks = maxVisibleTicks(tier);
  const xTicks =
    maxTicks === undefined
      ? undefined
      : thinValues(uniqueTickValues(rows.map((r) => r[X_KEY] as string | number | null)), maxTicks);

  const chartProps = {
    data: rows,
    margin: { top: 8, right: 20, bottom: 0, left: 0 },
    accessibilityLayer: false,
  } as const;
  const stackId = cp.stacked ? "stack" : undefined;
  const common = { isAnimationActive: animate, animationDuration: ANIMATION_MS } as const;

  const children = [
    <CartesianGrid key="grid" vertical={false} stroke={GRID} />,
    <XAxis
      key="x"
      dataKey={X_KEY}
      tick={TICK}
      tickLine={false}
      axisLine={{ stroke: GRID }}
      tickFormatter={formatX}
      {...(xTicks !== undefined
        ? { ticks: xTicks, interval: 0 }
        : { interval: "preserveStartEnd" as const })}
    />,
    <YAxis
      key="y"
      width={p.yAxisWidth ?? "auto"}
      tick={TICK}
      tickLine={false}
      axisLine={false}
      tickFormatter={(v: unknown) => formatValue(v, yField)}
    />,
    // No hover/focus tooltip in print; on narrow screens it opens on tap (click), not hover.
    ...(printSize === undefined
      ? [
          <Tooltip
            key="tooltip"
            trigger={tier === "narrow" ? "click" : "hover"}
            isAnimationActive={false}
            labelFormatter={formatX}
            formatter={(value, _name, item) => {
              // Each series shows its OWN value: for a stacked line the plotted value is the cumulative one.
              const key = String(item.dataKey);
              const field = key.startsWith(STACK_PREFIX) ? key.slice(STACK_PREFIX.length) : key;
              const own = (item.payload as ChartRow | undefined)?.[field];
              return formatValue(own ?? value, field);
            }}
            contentStyle={{
              background: "var(--ds-card)",
              color: "var(--ds-card-fg)",
              border: `1px solid ${GRID}`,
              borderRadius: "var(--ds-radius)",
              fontSize: 12,
            }}
            labelStyle={{ color: "var(--ds-card-fg)" }}
            itemStyle={{ color: "var(--ds-card-fg)" }}
            cursor={{ fill: CURSOR_FILL, stroke: GRID }}
          />,
        ]
      : []),
    ...cp.series.map((s, i) => {
      const color = seriesColor(i);
      const name = p.labels[i];
      const key = `${s.field}:${i}`;
      if (p.chartType === "bar")
        return (
          <Bar
            key={key}
            dataKey={s.field}
            name={name}
            fill={color}
            stackId={stackId}
            maxBarSize={48}
            {...common}
          />
        );
      if (p.chartType === "line")
        return (
          <Line
            key={key}
            dataKey={p.stackLine ? stackDataKey(s.field) : s.field}
            name={name}
            type="monotone"
            stroke={color}
            strokeWidth={2}
            dot={{ r: 3, fill: color, stroke: color }}
            activeDot={{ r: 5, fill: color, stroke: "var(--ds-card)" }}
            {...common}
          />
        );
      return (
        <Area
          key={key}
          dataKey={s.field}
          name={name}
          type="monotone"
          stroke={color}
          fill={color}
          fillOpacity={0.25}
          stackId={stackId}
          activeDot={{ r: 5, fill: color, stroke: "var(--ds-card)" }}
          {...common}
        />
      );
    }),
  ];

  const chart = (size?: { width: number; height: number }) => {
    const sized = size ? { ...chartProps, width: size.width, height: size.height } : chartProps;
    if (p.chartType === "bar") return <BarChart {...sized}>{children}</BarChart>;
    if (p.chartType === "line") return <LineChart {...sized}>{children}</LineChart>;
    return <AreaChart {...sized}>{children}</AreaChart>;
  };

  return (
    // role="img" wraps the plot only: the legend (real text) stays outside so it is not made presentational.
    <div
      ref={p.plotRef}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- markup is frozen: a `div` with `role="img"` wraps the SVG plot; `<img>` cannot contain it
      role="img"
      aria-label={p.label}
      data-distill-chart-plot=""
      style={
        printSize
          ? { width: printSize.width, height: printSize.height }
          : { width: "100%", height: p.screenHeight }
      }
    >
      {printSize ? (
        chart(printSize)
      ) : (
        <ResponsiveContainer width="100%" height={p.screenHeight}>
          {chart()}
        </ResponsiveContainer>
      )}
    </div>
  );
}
