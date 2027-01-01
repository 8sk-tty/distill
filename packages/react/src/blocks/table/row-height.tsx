// The row height of the screen table, from the public CSS variable `--distill-row-height` (m8.md 3.7).
// An invisible element takes the variable as its `height`: the browser resolves the units and throws
// invalid values away, which reading the variable itself would not do. One reading serves the loading
// view and the rows. Print, slides and cards do not draw it, and keep their heights.
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";

export const MIN_ROW_HEIGHT_PX = 28;
export const MAX_ROW_HEIGHT_PX = 80;

/**
 * The computed `height` of the probe as a row height: whole pixels within the range, or `undefined`
 * for "not set" (no variable, an invalid value, `0`, or a percentage, which stays unresolved).
 */
export function parseRowHeight(computed: string): number | undefined {
  if (!/^\d+(\.\d+)?px$/.test(computed)) return undefined;
  const value = Number.parseFloat(computed);
  if (value <= 0) return undefined;
  return Math.min(MAX_ROW_HEIGHT_PX, Math.max(MIN_ROW_HEIGHT_PX, Math.round(value)));
}

// Inline, so that a host's `*` rules cannot change what is measured.
const RESET = { margin: 0, padding: 0, border: 0, minHeight: 0, maxHeight: "none" } as const;
// `span`s, so that the markup around them reads as before.
const BOX: CSSProperties = {
  display: "block",
  position: "relative",
  height: 0,
  overflow: "hidden",
  visibility: "hidden",
  ...RESET,
  transition: "none",
};
const PROBE: CSSProperties = {
  display: "block",
  position: "absolute",
  width: 1,
  height: "var(--distill-row-height)",
  ...RESET,
  transition: "none",
};

/**
 * `height` is the variable's row height where `probe` is drawn, or `undefined` when it is not set (the
 * density's height then applies) and before the first layout (server rendering, hydration). It is read
 * before the first paint and again whenever the probe changes size. `atMount`: `height` is what the
 * first of those readings found, so going to it is part of the mount and not a change on the page.
 */
export function useRowHeightProbe(): {
  height: number | undefined;
  atMount: boolean;
  probe: ReactNode;
} {
  const [node, ref] = useState<HTMLElement | null>(null);
  const [{ height, atMount }, setReading] = useState<{
    height: number | undefined;
    atMount: boolean;
  }>({ height: undefined, atMount: false });
  const hasRead = useRef(false);
  useIsomorphicLayoutEffect(() => {
    if (!node) return;
    const read = () => {
      // Hidden, the probe's height is not computed: the last reading stays. (A DOM that lays nothing out
      // may have no rects to ask for.)
      if (node.getClientRects?.().length === 0) return;
      const style = node.ownerDocument.defaultView?.getComputedStyle(node);
      const next = parseRowHeight(style?.height ?? "");
      const first = !hasRead.current;
      hasRead.current = true;
      setReading((last) => (last.height === next ? last : { height: next, atMount: first }));
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  const probe = (
    <span aria-hidden="true" style={BOX}>
      <span ref={ref} style={PROBE} />
    </span>
  );
  return { height, atMount, probe };
}
