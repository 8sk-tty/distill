import { ATTR } from "../../internal/contracts.ts";

/** The part of `window` the Ctrl+P fallback uses (a structural type, so tests can pass a fake). */
export interface PrintWindow {
  addEventListener(type: "beforeprint" | "afterprint", listener: () => void): void;
  removeEventListener(type: "beforeprint" | "afterprint", listener: () => void): void;
  document: { documentElement: { hasAttribute(name: string): boolean } };
  matchMedia?(query: string): {
    addEventListener(type: "change", listener: (event: { matches: boolean }) => void): void;
    removeEventListener(type: "change", listener: (event: { matches: boolean }) => void): void;
  };
}

const noop = () => {};

/**
 * Wires the browser's own print (Ctrl+P) to `set`: true on `beforeprint`, false on `afterprint`.
 * `flush` wraps every change so React commits it before the browser lays the page out.
 *
 *  - While `html[data-distill-printing]` is set, the print is the button print or a target="print"
 *    mount, which have their own print tree: `beforeprint` is ignored then, so the screen tree is
 *    not switched to a second print tree.
 *  - Where `afterprint` never arrives, the print media query turning off restores the screen tree.
 *
 * Returns the cleanup. Without a window (SSR) nothing is attached.
 */
export function attachPrintSnapshot(win: PrintWindow | undefined, set: (active: boolean) => void, flush: (apply: () => void) => void): () => void {
  if (!win) return noop;
  let active = false;
  const change = (next: boolean) => {
    if (active === next) return;
    active = next;
    flush(() => set(next));
  };
  const onBefore = () => {
    if (win.document.documentElement.hasAttribute(ATTR.printing)) return;
    change(true);
  };
  const onAfter = () => change(false);
  const onMedia = (event: { matches: boolean }) => {
    if (!event.matches) change(false);
  };
  win.addEventListener("beforeprint", onBefore);
  win.addEventListener("afterprint", onAfter);
  const media = win.matchMedia?.("print");
  media?.addEventListener("change", onMedia);
  return () => {
    win.removeEventListener("beforeprint", onBefore);
    win.removeEventListener("afterprint", onAfter);
    media?.removeEventListener("change", onMedia);
  };
}
