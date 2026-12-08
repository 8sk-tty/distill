import { ATTR } from "../../internal/contracts.ts";

/** What the marker writes to (`document.documentElement`; a fake in tests). */
export interface MarkerTarget {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

const counts = new WeakMap<MarkerTarget, number>();

/**
 * Holds `html[data-distill-printing]`. Several holders can overlap (a button print while a
 * `target="print"` tree is mounted, or two renderers): the attribute is set by the first and
 * cleared by the last release. The returned release is idempotent.
 */
export function acquirePrintingMarker(root: MarkerTarget): () => void {
  const n = counts.get(root) ?? 0;
  counts.set(root, n + 1);
  if (n === 0) root.setAttribute(ATTR.printing, "");
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (counts.get(root) ?? 1) - 1;
    counts.set(root, left);
    if (left <= 0) root.removeAttribute(ATTR.printing);
  };
}
