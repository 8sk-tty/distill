// Browser implementation of `PrintEnv` (the parts that touch the DOM; exercised by the e2e spec).
import { ATTR } from "../../internal/contracts.ts";
import { PRINT_COPY_ATTR } from "../../renderer/internals.ts";
import type { PrintEnv } from "./controller.ts";
import { acquirePrintingMarker } from "./marker.ts";
import { waitForSettledCopy, type CopyProbe } from "./ready-wait.ts";
import { armReturnFallback } from "./return-gate.ts";

/** Upper bound for waiting on the copy (all rounds together); its own readiness timeout normally settles it earlier. */
export const COPY_READY_CAP_MS = 60_000;
/** Focus / visibility events right after window.print() returns are the dialog opening, not the user returning. */
export const RETURN_GRACE_MS = 500;
const FRAME_FALLBACK_MS = 100;

function copyOf(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[${PRINT_COPY_ATTR}]`);
}

function frame(): Promise<void> {
  return new Promise((resolve) => {
    // rAF is paused in a hidden tab: do not wait for it forever.
    const timer = setTimeout(resolve, FRAME_FALLBACK_MS);
    requestAnimationFrame(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function domProbe(container: HTMLElement): CopyProbe {
  return {
    hasCopy: () => copyOf(container) !== null,
    isReady: () => copyOf(container)?.getAttribute(ATTR.ready) === "true",
    now: () => performance.now(),
    waitChange: (ms, signal) =>
      new Promise<void>((resolve) => {
        const done = () => {
          observer.disconnect();
          clearTimeout(timer);
          signal.removeEventListener("abort", done);
          resolve();
        };
        const observer = new MutationObserver(done);
        observer.observe(container, { attributes: true, attributeFilter: [ATTR.ready], subtree: true, childList: true });
        const timer = setTimeout(done, ms);
        if (signal.aborted) done();
        else signal.addEventListener("abort", done, { once: true });
      }),
    settle: async (signal) => {
      await document.fonts?.ready;
      if (signal.aborted) return;
      await frame();
      await frame();
    },
  };
}

/** The copy's own `data-distill-ready="true"`, then `document.fonts.ready` and two frames (design ch.7). */
export function waitForCopyReady(container: HTMLElement, signal: AbortSignal, capMs: number = COPY_READY_CAP_MS): Promise<boolean> {
  return waitForSettledCopy(domProbe(container), signal, capMs);
}

/** The "user is back" fallback over the browser's own events: window focus and tab visibility, after a grace period. Shared by the button pipeline and the Ctrl+P snapshot. */
export function armBrowserReturn(cb: () => void): () => void {
  return armReturnFallback(cb, {
    graceMs: RETURN_GRACE_MS,
    isVisible: () => document.visibilityState !== "hidden",
    listen: (handler) => {
      window.addEventListener("focus", handler);
      document.addEventListener("visibilitychange", handler);
      return () => {
        window.removeEventListener("focus", handler);
        document.removeEventListener("visibilitychange", handler);
      };
    },
  });
}

/**
 * @param setMounted mounts / unmounts the portal (a React state setter of the pipeline hook).
 * @param canPrint whether there is a print tree to render at all (false for an unreadable document).
 */
export function createBrowserEnv(setMounted: (on: boolean) => void, canPrint: () => boolean): PrintEnv {
  return {
    canPrint,
    setMounted,
    acquireMarker: () => acquirePrintingMarker(document.documentElement),
    waitReady: (container, signal) => waitForCopyReady(container, signal),
    print: () => window.print(),
    onAfterPrint: (cb) => {
      window.addEventListener("afterprint", cb);
      return () => window.removeEventListener("afterprint", cb);
    },
    onReturn: armBrowserReturn,
  };
}
