import { useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { BlockEnvironmentContext } from "../../renderer/environment.ts";
import { CARD_CHROME_PX } from "../../slides/plan/constants.ts";
import { Chart } from "./index.tsx";
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";

/**
 * The chart on a slide: the normal chart, which takes its plot size from `BlockEnvironment.slide`.
 * A chart inside a container gets no size from the slide, and a printed chart is a fixed number of
 * pixels, so in print it reads the width of its own cell and mounts once that is known (the frame
 * cannot see this width, so the chart must not settle at another one first).
 */
export function ChartSlide(props: Parameters<typeof Chart>[0]): ReactNode {
  const env = useContext(BlockEnvironmentContext);
  const box = useRef<HTMLDivElement>(null);
  // undefined: not read yet; null: there is no layout to read.
  const [own, setOwn] = useState<number | null>();
  const unsized = props.target === "print" && env !== null && env.slide?.width === undefined;

  // `env` is remade with its frame, so a new plan, which can resize the cell, reads it again.
  useIsomorphicLayoutEffect(() => {
    if (!unsized) return;
    // The layout width: the stage may be scaled.
    const width = box.current?.offsetWidth ?? 0;
    setOwn(width > CARD_CHROME_PX ? width - CARD_CHROME_PX : null);
  }, [unsized, env]);

  const sized = useMemo(
    () =>
      env === null || typeof own !== "number" || env.slide?.width !== undefined
        ? env
        : { ...env, slide: { ...env.slide, last: true, width: own } },
    [env, own],
  );
  return (
    <div ref={box}>
      <BlockEnvironmentContext.Provider value={sized}>
        {unsized && own === undefined ? null : <Chart {...props} />}
      </BlockEnvironmentContext.Provider>
    </div>
  );
}

/** What the registry mounts for `chart`. */
export function ChartByMode(props: Parameters<typeof Chart>[0]): ReactNode {
  return props.mode === "slides" ? <ChartSlide {...props} /> : <Chart {...props} />;
}
