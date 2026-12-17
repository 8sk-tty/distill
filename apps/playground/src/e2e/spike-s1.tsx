// M3 spike S1 (design m3.md 5): what does plain Recharts do under `dir="rtl"`, outside blocks/chart?
// A throwaway probe, not product code. e2e/tests/spike-s1.spec.ts measures it and records the verdict.
//   /spike-s1.html?kind=bar|line|area|pie|donut|combo|dual&variant=plain|mirrored|ltr-inside&dir=rtl|ltr
//     plain       the chart as written for LTR, only the surrounding box has dir (what a first RTL release would be)
//     mirrored    the same chart with the by-hand mirroring Recharts offers: XAxis reversed, YAxis orientation="right",
//                 legend aligned to the start
//     ltr-inside  the design's fallback (m3.md 7-2a): the chart's own box is dir="ltr" inside the rtl figure
// The playground does not list recharts (and must not: no new dependency), see the loader below.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Types only (erased): the playground has no recharts of its own, so the runtime copy comes from the dependency optimizer.
import type * as RechartsTypes from "../../../../packages/react/node_modules/recharts";

// e2e.html pulls Distill's source in, and with it recharts, so the dev server has pre-bundled it by the time this page is
// opened (the scan covers every *.html of the root). Loading that copy by URL needs no import map, no alias and no
// vite.config.ts change. Same React as the rest of the app.
const RECHARTS_URL: string = "/node_modules/.vite/deps/recharts.js";
const {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  Tooltip,
  XAxis,
  YAxis,
} = (await import(/* @vite-ignore */ RECHARTS_URL)) as typeof RechartsTypes;

const params = new URLSearchParams(location.search);
const kind = params.get("kind") ?? "bar";
const variantParam = params.get("variant");
const variant =
  variantParam === "mirrored" || variantParam === "ltr-inside" ? variantParam : "plain";
const dir = params.get("dir") === "ltr" ? "ltr" : "rtl";

const W = 640;
const H = 360;
const COLORS = ["#1f6feb", "#d1242f", "#1a7f37"];
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو"];
const DATA = MONTHS.map((month, i) => ({
  month,
  sales: 120 + i * 35,
  cost: 90 + ((i * 53) % 70),
  rate: 12 + i * 3,
}));

const mirrored = variant === "mirrored";
const xAxis = <XAxis dataKey="month" reversed={mirrored} />;
const yAxis = <YAxis orientation={mirrored ? "right" : "left"} width={56} />;
const legend = <Legend align={mirrored ? "right" : "left"} />;
const common = {
  width: W,
  height: H,
  data: DATA,
  margin: { top: 8, right: 8, bottom: 8, left: 8 },
};

function Chart() {
  switch (kind) {
    case "line":
      return (
        <LineChart {...common}>
          <CartesianGrid />
          {xAxis}
          {yAxis}
          <Tooltip />
          {legend}
          <Line dataKey="sales" stroke={COLORS[0]} isAnimationActive={false} />
          <Line dataKey="cost" stroke={COLORS[1]} isAnimationActive={false} />
        </LineChart>
      );
    case "area":
      return (
        <AreaChart {...common}>
          <CartesianGrid />
          {xAxis}
          {yAxis}
          <Tooltip />
          {legend}
          <Area dataKey="sales" stroke={COLORS[0]} fill={COLORS[0]} isAnimationActive={false} />
          <Area dataKey="cost" stroke={COLORS[1]} fill={COLORS[1]} isAnimationActive={false} />
        </AreaChart>
      );
    case "pie":
    case "donut":
      return (
        <PieChart width={W} height={H}>
          <Tooltip />
          {legend}
          <Pie
            data={DATA}
            dataKey="sales"
            nameKey="month"
            innerRadius={kind === "donut" ? 60 : 0}
            outerRadius={110}
            label
            isAnimationActive={false}
          />
        </PieChart>
      );
    case "combo":
      return (
        <ComposedChart {...common}>
          <CartesianGrid />
          {xAxis}
          {yAxis}
          <Tooltip />
          {legend}
          <Bar dataKey="sales" fill={COLORS[0]} isAnimationActive={false} />
          <Line dataKey="cost" stroke={COLORS[1]} isAnimationActive={false} />
        </ComposedChart>
      );
    case "dual":
      return (
        <ComposedChart {...common}>
          <CartesianGrid />
          {xAxis}
          <YAxis yAxisId="primary" orientation={mirrored ? "right" : "left"} width={56} />
          <YAxis yAxisId="secondary" orientation={mirrored ? "left" : "right"} width={56} />
          <Tooltip />
          {legend}
          <Bar yAxisId="primary" dataKey="sales" fill={COLORS[0]} isAnimationActive={false} />
          <Line yAxisId="secondary" dataKey="rate" stroke={COLORS[2]} isAnimationActive={false} />
        </ComposedChart>
      );
    default:
      return (
        <BarChart {...common}>
          <CartesianGrid />
          {xAxis}
          {yAxis}
          <Tooltip />
          {legend}
          <Bar dataKey="sales" fill={COLORS[0]} isAnimationActive={false} />
          <Bar dataKey="cost" fill={COLORS[1]} isAnimationActive={false} />
        </BarChart>
      );
  }
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <div
      data-testid="figure"
      data-kind={kind}
      data-variant={variant}
      dir={dir}
      style={{ width: W, height: H, position: "relative", margin: 24 }}
    >
      {variant === "ltr-inside" ? (
        <div dir="ltr" data-testid="chart-box">
          <Chart />
        </div>
      ) : (
        <Chart />
      )}
    </div>
  </StrictMode>,
);
