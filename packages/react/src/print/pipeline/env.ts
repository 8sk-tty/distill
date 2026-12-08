// Browser implementation of `PrintEnv` (the parts that touch the DOM; exercised by the e2e spec).
import { ATTR } from "../../internal/contracts.ts";
import { PRINT_COPY_ATTR } from "../../renderer/internals.ts";
import type { PrintEnv } from "./controller.ts";
import { acquirePrintingMarker } from "./marker.ts";

/** Upper bound for waiting on the copy; its own readiness timeout normally settles it earlier. */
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

/** The copy's own `data-distill-ready="true"`, then `document.fonts.ready` and two frames (design ch.7). */
export async function waitForCopyReady(container: HTMLElement, signal: AbortSignal, capMs: number = COPY_READY_CAP_MS): Promise<void> {
  // An unreadable document renders no copy: nothing to wait for.
  if (copyOf(container)) {
    await new Promise<void>((resolve) => {
      const isReady = () => copyOf(container)?.getAttribute(ATTR.ready) === "true";
      if (isReady() || signal.aborted) return resolve();
      const done = () => {
        observer.disconnect();
        clearTimeout(cap);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const observer = new MutationObserver(() => isReady() && done());
      observer.observe(container, { attributes: true, attributeFilter: [ATTR.ready], subtree: true, childList: true });
      const cap = setTimeout(done, capMs);
      signal.addEventListener("abort", done, { once: true });
    });
  }
  if (signal.aborted) return;
  await document.fonts?.ready;
  await frame();
  await frame();
}

/** @param setMounted mounts / unmounts the portal (a React state setter of the pipeline hook). */
export function createBrowserEnv(setMounted: (on: boolean) => void): PrintEnv {
  return {
    setMounted,
    acquireMarker: () => acquirePrintingMarker(document.documentElement),
    waitReady: (container, signal) => waitForCopyReady(container, signal),
    print: () => window.print(),
    onAfterPrint: (cb) => {
      window.addEventListener("afterprint", cb);
      return () => window.removeEventListener("afterprint", cb);
    },
    onReturn: (cb) => {
      const armedAt = Date.now();
      const back = () => {
        if (Date.now() - armedAt < RETURN_GRACE_MS) return;
        if (document.visibilityState === "hidden") return;
        cb();
      };
      window.addEventListener("focus", back);
      document.addEventListener("visibilitychange", back);
      return () => {
        window.removeEventListener("focus", back);
        document.removeEventListener("visibilitychange", back);
      };
    },
  };
}
