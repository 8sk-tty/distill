// Virtual rows: which indexes to draw, for both scroll paths (the block's own inner scroller, or the
// host's `scrollElement`), and asking the data layer for them. No markup here.
import { useVirtualizer, type Range } from "@tanstack/react-virtual";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { OVERSCAN_ROWS } from "../../internal/constants.ts";
import { extractRowIndexes, requestRangeFor, requestRows } from "./logic.ts";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const rangeExtractor = (range: Range) => extractRowIndexes(range);

/** Rows to draw when the block scrolls its rows itself, in an element of a fixed max height. */
export function useInnerScrollRows(options: {
  count: number;
  rowHeight: number;
  scrollerRef: { current: HTMLElement | null };
  /** Height of what sits above row 0 inside the same scroll element (the sticky header). */
  scrollMargin: number;
  /** Viewport height assumed before the scroller is measured. */
  initialHeight: number;
}): number[] {
  const { count, rowHeight, scrollerRef, scrollMargin, initialHeight } = options;
  // oxlint-disable-next-line react/incompatible-library -- TanStack Virtual returns functions that cannot be memoized; React Compiler is not used here
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scrollerRef.current,
    estimateSize: () => rowHeight,
    overscan: OVERSCAN_ROWS,
    rangeExtractor,
    scrollMargin,
    initialRect: { width: 0, height: initialHeight },
  });
  return virtualizer.getVirtualItems().map((item) => item.index);
}

/** Offset of the first body row inside the host's `scrollElement`. */
function useScrollMargin(
  bodyRef: { current: HTMLElement | null },
  scrollElement: HTMLElement,
): number {
  const [margin, setMargin] = useState(0);
  const measureRef = useRef<() => void>(() => {});
  // Re-measured after every commit (cheap, guarded: state only changes with the value).
  useIsoLayoutEffect(() => {
    measureRef.current = () => {
      const body = bodyRef.current;
      if (!body) return;
      const top = body.getBoundingClientRect().top;
      const next =
        top -
        scrollElement.getBoundingClientRect().top -
        scrollElement.clientTop +
        scrollElement.scrollTop;
      setMargin((prev) => (Math.abs(prev - next) < 1 ? prev : Math.round(next)));
    };
    measureRef.current();
  });
  // Window resize and layout changes around the table. A scroll element's own scroll never changes
  // the margin (it is measured relative to its content), so there is no scroll listener.
  useEffect(() => {
    const measure = () => measureRef.current();
    window.addEventListener("resize", measure);
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(document.body);
    observer?.observe(scrollElement);
    if (scrollElement.firstElementChild) observer?.observe(scrollElement.firstElementChild);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [scrollElement]);
  return margin;
}

/** Rows to draw when the host's `scrollElement` scrolls the page the block is on. */
export function useHostScrollRows(options: {
  count: number;
  rowHeight: number;
  scrollElement: HTMLElement;
  /** The element that holds row 0. */
  bodyRef: { current: HTMLElement | null };
}): number[] {
  const { count, rowHeight, scrollElement, bodyRef } = options;
  const scrollMargin = useScrollMargin(bodyRef, scrollElement);
  // oxlint-disable-next-line react/incompatible-library -- TanStack Virtual returns functions that cannot be memoized; React Compiler is not used here
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scrollElement,
    estimateSize: () => rowHeight,
    overscan: OVERSCAN_ROWS,
    rangeExtractor,
    scrollMargin,
  });
  return virtualizer.getVirtualItems().map((item) => item.index);
}

export interface RangeRequest {
  source: { total: number; ensureRange(start: number, end: number): void };
  /** Changes when rows must be asked for again (status, sort). */
  requestKey: string;
  /** Called with every range handed to `ensureRange`. */
  onRange?: ((range: [number, number]) => void) | undefined;
}

/** Asks the data layer for the rendered rows, from an effect, whenever the range changes. */
export function useRangeRequest(props: RangeRequest, indexes: readonly number[]) {
  const latest = useRef({ props, indexes });
  useEffect(() => {
    latest.current = { props, indexes };
  });
  const range = requestRangeFor(indexes, props.source.total);
  const start = range?.[0];
  const end = range?.[1];
  useEffect(() => {
    if (start === undefined || end === undefined) return;
    const { props: p, indexes: i } = latest.current;
    const asked = requestRows(p.source.ensureRange, i, p.source.total);
    if (asked) p.onRange?.(asked);
  }, [start, end, props.requestKey]);
}
