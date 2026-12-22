import { useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BlockEnvironmentContext } from "../../renderer/environment.ts";
import { CARD_CHROME_PX } from "../../slides/plan/constants.ts";
import { Chart } from "./index.tsx";

/**
 * The chart on a slide: the normal chart, which takes its plot size from `BlockEnvironment.slide`.
 * A chart inside a container gets no size from the slide, and a printed chart is a fixed number of
 * pixels, so in print it reads the width of its own cell.
 */
export function ChartSlide(props: Parameters<typeof Chart>[0]): ReactNode {
  const env = useContext(BlockEnvironmentContext);
  const box = useRef<HTMLDivElement>(null);
  const [own, setOwn] = useState<number>();
  const unsized = props.target === "print" && env !== null && env.slide?.width === undefined;

  useLayoutEffect(() => {
    // The layout width: the stage may be scaled.
    const width = box.current?.offsetWidth ?? 0;
    if (unsized && width > CARD_CHROME_PX) setOwn(width - CARD_CHROME_PX);
  }, [unsized]);

  const sized = useMemo(
    () =>
      env === null || own === undefined || env.slide?.width !== undefined
        ? env
        : { ...env, slide: { ...env.slide, last: true, width: own } },
    [env, own],
  );
  return (
    <div ref={box}>
      <BlockEnvironmentContext.Provider value={sized}>
        <Chart {...props} />
      </BlockEnvironmentContext.Provider>
    </div>
  );
}

/** What the registry mounts for `chart`. */
export function ChartByMode(props: Parameters<typeof Chart>[0]): ReactNode {
  return props.mode === "slides" ? <ChartSlide {...props} /> : <Chart {...props} />;
}
