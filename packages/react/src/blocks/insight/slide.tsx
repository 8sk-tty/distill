import { useMemo, type ReactNode } from "react";
import { Insight } from "./index.tsx";

type Props = Parameters<typeof Insight>[0];

/**
 * The insight on a slide: the summary only (m4.md 3.4). Highlights and concerns are read in the
 * speaker notes, and the refs have nothing to reveal on a slide.
 */
export function InsightSlide(props: Props): ReactNode {
  // Memoized: the block's identity is part of the settle inputs and of the refs line.
  const block = useMemo(
    () => ({
      ...props.block,
      props: { ...props.block.props, highlights: undefined, concerns: undefined, refs: undefined },
    }),
    [props.block],
  );
  return <Insight {...props} block={block as Props["block"]} />;
}

/** What the registry mounts for `insight`. */
export function InsightByMode(props: Props): ReactNode {
  return props.mode === "slides" ? <InsightSlide {...props} /> : <Insight {...props} />;
}
