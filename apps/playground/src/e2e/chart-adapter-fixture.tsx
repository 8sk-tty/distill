// A second chart adapter for e2e/tests/m6-chart-adapter.spec.ts: plain SVG, written only against the public types,
// given to the Renderer with the `chartAdapters` prop. `?fakeAdapter=` picks the variant:
//   svg          draws bar, pie and heatmap
//   canvas       the same with `needsResolvedColor`, filled with the resolved colours
//   throw        throws while it draws a bar chart
//   unsupported  `supportsOption` says no to the reference lines
// `window.__swapAdapters(variant)` gives the Renderer another list after the page has loaded.
import type { ChartAdapter, ChartAdapterProps } from "@8sk-tty/distill";
import { useEffect, useState } from "react";

export interface FakeDraw {
  blockId: string;
  marks: ChartAdapterProps["marks"];
  slices: ChartAdapterProps["slices"];
  onSettled: ChartAdapterProps["onSettled"];
}

declare global {
  interface Window {
    __fakeAdapter?: { renders: FakeDraw[]; settled: string[] };
    __swapAdapters?: (variant: string) => void;
  }
}

const record = () => (window.__fakeAdapter ??= { renders: [], settled: [] });

function Draw(props: ChartAdapterProps & { resolved: boolean }) {
  const { blockId, onSettled, slices, series, rows, x, marks, width, height, resolved } = props;
  record().renders.push({ blockId, marks, slices, onSettled });
  useEffect(() => {
    onSettled("success");
    record().settled.push(blockId);
  }, [onSettled, blockId]);
  const fill = (c: { color: string; resolvedColor?: string }) =>
    resolved ? c.resolvedColor : c.color;
  const shown = series.filter((s) => !s.hidden);
  const step = width / Math.max(rows.length, 1);
  return (
    <svg
      width={width}
      height={height}
      data-fake-adapter={props.chartType}
      data-target={props.target}
      data-color-scheme={props.colorScheme}
      data-bg={props.themeColors.bg.resolvedColor ?? ""}
    >
      <text x={0} y={12}>
        {x.label}
      </text>
      {series.map((s, i) => (
        <text key={s.key} data-fake-series="" x={0} y={26 + i * 14}>
          {s.label}
        </text>
      ))}
      {rows.map((row, r) => (
        <text key={`x${r}`} data-fake-category="" x={r * step} y={height - 2}>
          {x.format(row[x.key] ?? null)}
        </text>
      ))}
      {slices
        ? slices
            .filter((s) => !s.hidden)
            .map((s, i) => (
              <rect
                key={s.key}
                data-fake-mark=""
                data-row-index={s.rowIndex}
                data-label={s.label}
                x={i * 30}
                y={height / 2}
                width={24}
                height={24}
                fill={fill(s)}
              />
            ))
        : shown.map((s, i) =>
            rows.map((_, r) => (
              <rect
                key={`${s.key}${r}`}
                data-fake-mark=""
                data-row-index={r}
                x={r * step + i * 8}
                y={height / 2}
                width={6}
                height={24}
                fill={fill(s)}
              />
            )),
          )}
      {marks.referenceLines.map((line) => (
        <line
          key={line.index}
          data-fake-reference=""
          x1={0}
          x2={width}
          y1={height / 3}
          y2={height / 3}
          stroke={fill(line)}
        />
      ))}
    </svg>
  );
}

const Svg = (props: ChartAdapterProps) => <Draw {...props} resolved={false} />;
const Canvas = (props: ChartAdapterProps) => <Draw {...props} resolved />;
function Throwing(): never {
  throw new Error("fake adapter: cannot draw");
}

const drawn = (type: string) => type === "bar" || type === "pie" || type === "heatmap";

const VARIANTS: Record<string, ChartAdapter> = {
  svg: { name: "e2e-svg", supports: drawn, component: Svg },
  canvas: { name: "e2e-canvas", supports: drawn, needsResolvedColor: true, component: Canvas },
  throw: { name: "e2e-throw", supports: (type) => type === "bar", component: Throwing },
  unsupported: {
    name: "e2e-unsupported",
    supports: drawn,
    supportsOption: (name) => name !== "referenceLines",
    component: Svg,
  },
};

export function fakeAdapters(variant: string | null): readonly ChartAdapter[] {
  const adapter = VARIANTS[variant ?? ""];
  return adapter ? [adapter] : [];
}

/** `initial` until a spec calls `window.__swapAdapters`. */
export function useSwappableAdapters(initial: readonly ChartAdapter[]): readonly ChartAdapter[] {
  const [adapters, setAdapters] = useState(initial);
  useEffect(() => {
    window.__swapAdapters = (variant) => setAdapters(fakeAdapters(variant));
  }, []);
  return adapters;
}
