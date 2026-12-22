import type { ReactNode } from "react";
import { Chart } from "./index.tsx";

/** The chart on a slide. A stub: the normal rendering. `BlockEnvironment.slide` says which part. */
export function ChartSlide(props: Parameters<typeof Chart>[0]): ReactNode {
  return <Chart {...props} />;
}

/** What the registry mounts for `chart`. */
export function ChartByMode(props: Parameters<typeof Chart>[0]): ReactNode {
  return props.mode === "slides" ? <ChartSlide {...props} /> : <Chart {...props} />;
}
