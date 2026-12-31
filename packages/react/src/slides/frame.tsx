// What stands in place of the slides until the deck is read: on the server always, in the browser for the first moments
// of mode="slides". The markup is that of a deck without a plan (deck.tsx), so that nothing moves when the deck takes over.
import { useMemo, type ReactNode } from "react";
import { RenderContext, useRenderContext } from "../renderer/context.ts";
import { Skeleton } from "../ui/skeleton.tsx";
import { shownTree } from "./plan/shown.ts";
import { PrepareChartColors } from "./prepare-chart-colors.tsx";
import { SlidesPrintMount } from "./print/index.tsx";

export function SlidesFrame(): ReactNode {
  const outer = useRenderContext();
  const { document, state, target } = outer;
  // As in the deck: the colours are prepared for the charts that are shown.
  const root = shownTree(document.root, state.filters);
  const ctx = useMemo(
    () =>
      root === undefined || root === document.root
        ? outer
        : { ...outer, document: { ...document, root } },
    [outer, document, root],
  );
  return (
    <RenderContext.Provider value={ctx}>
      <div data-distill-slides={0} aria-busy>
        <SlidesPrintMount planned={false} />
        {target !== "print" && <PrepareChartColors />}
        <Skeleton height={320} />
      </div>
    </RenderContext.Provider>
  );
}
