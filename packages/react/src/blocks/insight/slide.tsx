import type { ReactNode } from "react";
import { Insight } from "./index.tsx";

/** The insight on a slide. A stub: the normal rendering. `BlockEnvironment.slide` says which part. */
export function InsightSlide(props: Parameters<typeof Insight>[0]): ReactNode {
  return <Insight {...props} />;
}

/** What the registry mounts for `insight`. */
export function InsightByMode(props: Parameters<typeof Insight>[0]): ReactNode {
  return props.mode === "slides" ? <InsightSlide {...props} /> : <Insight {...props} />;
}
