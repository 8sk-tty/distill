// The drawing half of the built-in adapter, read after the first load (docs/design/v1/m10-rc7.md 2.1): Recharts is
// more than a third of the package, and a document without charts never needs it.
import { createLazyPart } from "../../lazy/lazy-part.ts";

export const rechartsPart = createLazyPart("chart drawing", async () => {
  const { RechartsChart } = await import("./recharts-chart.tsx");
  return RechartsChart;
});
