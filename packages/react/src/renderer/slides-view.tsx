import type { BlockNode } from "@8sk-tty/distill-schema";
import { useContext, useEffect, useMemo, type ReactNode } from "react";
import { ChartAdaptersContext } from "../blocks/chart/registry.ts";
import { CHART_DRAWING } from "../blocks/chart/recharts-lazy.ts";
import { useLazyPart, useLazyPartState } from "../lazy/use-lazy-part.ts";
import { normalizeTimeout, type SharedHold, useSharedHold, useStandIn } from "../ready/index.tsx";
import { deadlineFor } from "../slides/deadline.ts";
import { deckPart } from "../slides/deck-lazy.ts";
import { SlidesFrame } from "../slides/frame.tsx";
import { useRenderContext } from "./context.ts";
import { SettlingFallback } from "./fallbacks.tsx";
import { useInternals } from "./internals.ts";
import { buildGenerationKey } from "./stability.ts";

/** The hold of the slides, and the claim of their one render error. Not a node path, so it is no block's key. */
const SLIDES = "slides:plan";

/**
 * mode="slides", in place of the root frames of `RendererBody`: the planned deck (slides/**), once it is read. What must
 * not start over when it arrives lives here: the one hold on `onReady`, and the clock of the measuring.
 */
export function SlidesView(_props: { nodes: readonly BlockNode[] }): ReactNode {
  const { mode, state, target, tier } = useRenderContext();
  const { documentVersion, readyTimeout } = useInternals();
  const adapters = useContext(ChartAdaptersContext);
  const deck = useLazyPartState(deckPart);
  const hold = useSharedHold(SLIDES);
  // The renderer's ready timeout restarts with its generation, so the waits of all the measuring passes together must
  // end before it does, the time the deck took to arrive included.
  const generation = buildGenerationKey({
    version: documentVersion,
    mode,
    target,
    state,
    tier,
    adapters,
  });
  const deadline = useMemo(
    () => deadlineFor(normalizeTimeout(readyTimeout)),
    // oxlint-disable-next-line react/exhaustive-deps -- `generation` is what restarts the clock
    [generation],
  );
  if (deck.status !== "loaded") {
    // Another document is another attempt after a failure; a filter is not.
    return <NoDeck key={documentVersion} hold={hold} />;
  }
  const Deck = deck.part;
  return <Deck deadline={deadline} hold={hold} />;
}

/** Until the deck is read, and when it cannot be. */
function NoDeck({ hold }: { hold: SharedHold }): ReactNode {
  const { document, emit, messages } = useRenderContext();
  const { claimRenderEvent, documentVersion } = useInternals();
  // Ctrl+P draws this same component again, so it asks for nothing; the copy of the print button is another attempt.
  const deck = useLazyPart(deckPart);
  const failed = deck.status === "failed";
  // Runs after the effect of the fallback, which counts as the error from then on.
  useEffect(() => hold.set(!failed), [hold, failed]);
  // No chart is drawn without the deck: whatever becomes of Recharts, it is the slides that are missing.
  useStandIn(CHART_DRAWING, !failed);
  if (!failed) return <SlidesFrame />;
  const { root } = document;
  const blockId = root.status === "ok" ? root.block.id : (root.id ?? root.path);
  return (
    <SettlingFallback
      settleKey={SLIDES}
      kind="render-error"
      title={root.status === "ok" ? root.block.title : root.title}
      message={messages.error}
      blockId={blockId}
      onShown={() => {
        if (claimRenderEvent(documentVersion, SLIDES))
          emit({ kind: "render", blockId, error: deck.error });
      }}
    />
  );
}
