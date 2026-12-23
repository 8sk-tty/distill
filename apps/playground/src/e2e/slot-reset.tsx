// One slot wrapper (`BlockHeaderSlot`) in a browser, where error boundaries run: when a slot that threw gets
// another chance. No block renders the wrappers through <DistillRenderer> yet, so the page gives the wrapper the
// contexts itself. Spec: e2e/tests/slot-reset.spec.ts.
// URL: /slot-reset.html (a dev-server page like bare-blocks.html; it is not in the build's inputs).
// `?inline=1`: the slot is a new, always-throwing component on every render, and `emit` re-renders the host.
// `window.__slot` counts the slot's render attempts and the `{kind:"render"}` events; `broken` makes `Flaky` throw.
import { type ReactNode, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import type { RenderContextValue } from "../../../../packages/react/src/internal/contracts.ts";
import { createRenderEventGuard } from "../../../../packages/react/src/renderer/boundary-state.ts";
import { RenderContext } from "../../../../packages/react/src/renderer/context.ts";
import {
  InternalsContext,
  type RendererInternals,
} from "../../../../packages/react/src/renderer/internals.ts";
import { BlockHeaderSlot, SlotsContext } from "../../../../packages/react/src/renderer/slots.tsx";
import type { BlockHeaderSlotProps } from "../../../../packages/react/src/types.ts";

declare global {
  interface Window {
    __slot: { attempts: number; events: number; broken: boolean };
  }
}
window.__slot = { attempts: 0, events: 0, broken: true };

const countAttempt = () => {
  window.__slot.attempts += 1;
};
const countEvent = () => {
  window.__slot.events += 1;
};

/** Throws while `window.__slot.broken` is set: a retry after clearing the flag shows it. */
function Flaky({ tier, mode }: BlockHeaderSlotProps): ReactNode {
  countAttempt();
  if (window.__slot.broken) throw new Error("e2e: flaky slot");
  return <p data-testid="custom">{`flaky ${tier} ${mode}`}</p>;
}

function Other(): ReactNode {
  return <p data-testid="custom">other</p>;
}

const guard = createRenderEventGuard();
const inlineSlot = new URLSearchParams(location.search).get("inline") === "1";

function Host() {
  const [swapped, setSwapped] = useState(false);
  const [tier, setTier] = useState<"wide" | "narrow">("wide");
  const [mode, setMode] = useState<"dashboard" | "report">("dashboard");
  const [documentVersion, setDocumentVersion] = useState(1);
  const [renders, setRenders] = useState(0);
  const rerender = () => setRenders((n) => n + 1);

  // A component declared in the render body: a new identity every time.
  const Inline = (): ReactNode => {
    countAttempt();
    throw new Error("e2e: inline slot");
  };
  const blockHeader = inlineSlot ? Inline : swapped ? Other : Flaky;

  // The wrapper reads only these fields of the two contexts.
  const render = {
    mode,
    tier,
    target: "screen",
    report: () => {},
    emit: () => {
      countEvent();
      rerender();
    },
  } as unknown as RenderContextValue;
  const internals = {
    documentVersion,
    claimRenderEvent: guard.claim,
  } as unknown as RendererInternals;

  return (
    <RenderContext.Provider value={render}>
      <InternalsContext.Provider value={internals}>
        <button type="button" onClick={() => setSwapped(true)}>
          swap
        </button>
        <button type="button" onClick={rerender}>
          rerender
        </button>
        <button type="button" onClick={() => setTier("narrow")}>
          tier
        </button>
        <button type="button" onClick={() => setMode("report")}>
          mode
        </button>
        <button type="button" onClick={() => setDocumentVersion((v) => v + 1)}>
          document
        </button>
        <output data-testid="renders">{renders}</output>
        <SlotsContext.Provider value={{ blockHeader }}>
          <BlockHeaderSlot block={{ id: "b1", type: "kpi" }} headingLevel={3}>
            <h3 data-testid="default">default heading</h3>
          </BlockHeaderSlot>
        </SlotsContext.Provider>
      </InternalsContext.Provider>
    </RenderContext.Provider>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <Host />
  </StrictMode>,
);
