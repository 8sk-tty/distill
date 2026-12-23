// Ctrl+P leaves no time to read colours: a chart mounted by it has only the light readings prepared
// before. Where charts are not mounted yet (another slide, a replica of a `repeat` not scrolled into
// view), a hidden probe prepares them on screen.
import { useContext, useState, type ReactNode } from "react";
import { useRenderContext } from "../../renderer/context.ts";
import { useInternals } from "../../renderer/internals.ts";
import { resolveRootTheme } from "../../theme/index.ts";
import { THEME_COLORS, TONE_COLOR } from "./colors.ts";
import { seriesColor, seriesColorCount } from "./logic.ts";
import { rechartsAdapter } from "./recharts-adapter.tsx";
import { ChartAdaptersContext, selectChartAdapter } from "./registry.ts";
import { useChartColors } from "./use-chart-colors.ts";

/** Renders nothing but a hidden probe, and only when a chart of one of `types` needs colours read. */
export function ChartColorProbe({ types }: { types: readonly string[] }): ReactNode {
  const { palette } = useRenderContext();
  const adapters = useContext(ChartAdaptersContext);
  const resolved = types.some(
    (type) =>
      type === "heatmap" ||
      selectChartAdapter(adapters, rechartsAdapter, type)?.needsResolvedColor === true,
  );
  return resolved ? <Probe palette={palette} /> : null;
}

function Probe({ palette }: { palette: readonly string[] | undefined }): ReactNode {
  const themeInput = useInternals()?.themeInput;
  const [host, setHost] = useState<HTMLSpanElement | null>(null);
  const count = seriesColorCount(palette);
  const colors = [
    ...new Set([
      ...Array.from({ length: count }, (_, i) => seriesColor(i, count)),
      ...Object.values(THEME_COLORS).map((t) => t.color),
      ...Object.values(TONE_COLOR),
    ]),
  ];
  useChartColors({
    host,
    setting: themeInput && resolveRootTheme({ ...themeInput, target: "screen" }).colorScheme,
    print: false,
    snapshot: false,
    colors,
    themeKey: JSON.stringify([themeInput, palette]),
    printStyle: themeInput ? resolveRootTheme({ ...themeInput, target: "print" }).style : {},
    prepare: colors,
  });
  return <span ref={setHost} hidden />;
}
