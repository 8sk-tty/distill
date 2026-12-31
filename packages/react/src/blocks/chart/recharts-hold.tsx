// What the document knows of Recharts being read: it keeps `onReady` back until then, and says so when it fails and no
// chart is there to (docs/design/v1/m10-rc7.md 2.2, 2.4).
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";
import { useLazyPart, useLazyPartState } from "../../lazy/use-lazy-part.ts";
import { useFailableHold, useStandIn } from "../../ready/index.tsx";
import { useRenderContext } from "../../renderer/context.ts";
import { useInternals } from "../../renderer/internals.ts";
import { CHART_DRAWING, rechartsPart } from "./recharts-lazy.ts";

/**
 * Mounted once per readiness wait (`key` = its generation key), so that each wait registers its own hold in the commit
 * that starts it, and tries again after a failure.
 */
export function RechartsHold() {
  const { status } = useLazyPart(rechartsPart);
  const { emit } = useRenderContext();
  const { claimRenderEvent, documentVersion } = useInternals();
  useFailableHold(
    CHART_DRAWING,
    status === "loaded" ? "done" : status === "failed" ? "failed" : "waiting",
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
