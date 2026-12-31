// What the document knows of Recharts being read: it keeps `onReady` back until then, and says so when it fails and no
// chart is there to (docs/design/v1/m10-rc7.md 2.2, 2.4).
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";
import { useLazyPart, useLazyPartState } from "../../lazy/use-lazy-part.ts";
import { useFailableHold, useStandIn } from "../../ready/index.tsx";
import { useRenderContext } from "../../renderer/context.ts";
import { useInternals } from "../../renderer/internals.ts";
import { deckPart } from "../../slides/deck-lazy.ts";
import { CHART_DRAWING, rechartsPart } from "./recharts-lazy.ts";

/**
 * Mounted once per readiness wait (`key` = its generation key), so that each wait registers its own hold in the commit
 * that starts it, and tries again after a failure. A Ctrl+P snapshot is a wait of its own, but cannot use what it would
 * ask for. Slides whose deck could not be read draw no chart, so nothing waits for Recharts until a later attempt.
 */
export function RechartsHold() {
  const { claimRenderEvent, documentVersion, dataPurpose } = useInternals();
  const { status } = useLazyPart(rechartsPart, dataPurpose !== "snapshot");
  const deck = useLazyPartState(deckPart);
  const { emit, mode } = useRenderContext();
  const unused = mode === "slides" && deck.status === "failed";
  useFailableHold(
    CHART_DRAWING,
    status === "loaded" || unused ? "done" : status === "failed" ? "failed" : "waiting",
    () => {
      if (!claimRenderEvent(documentVersion, CHART_DRAWING)) return;
      emit({
        kind: "diagnostics",
        diagnostics: [
          {
            code: "chart_adapter_error",
            severity: "warning",
            category: "semantic",
            path: ["root"],
            message:
              "The code that draws charts could not be loaded, so the charts of this document cannot be shown.",
          },
        ],
      });
    },
  );
  return null;
}

/** Beside the fallback of a chart whose Recharts could not be read: draws the chart once a later attempt brought it. */
export function RetryOnceLoaded({ retry }: { retry(): void }) {
  const { status } = useLazyPartState(rechartsPart);
  useStandIn(CHART_DRAWING, false);
  // before the browser paints: the chart is pending again before a waiting `onReady` can go out
  useIsomorphicLayoutEffect(() => {
    if (status === "loaded") retry();
  }, [status, retry]);
  return null;
}
