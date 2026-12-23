// Virtual rows: which indexes to draw, for both scroll paths (the block's own inner scroller, or the
// host's `scrollElement`), asking the data layer for them, and keeping the focus in the list when the focused
// entry is unmounted. No markup here.
import { useVirtualizer, type Range, type Virtualizer } from "@tanstack/react-virtual";
import {
  Component,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { OVERSCAN_ROWS } from "../../internal/constants.ts";
import type { EntryList } from "./display-rows.ts";
import { extractRowIndexes, requestRangeFor, requestRows } from "./logic.ts";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const rangeExtractor = (range: Range) => extractRowIndexes(range);

/**
 * What to draw of the entry list: the indexes of the entries, and the height of what is not drawn on each
 * side (two spacer rows). The spacers come from the virtualizer's own measurements, not `index * rowHeight`,
 * because an open row detail is measured and is not as high as a row.
 */
export interface VirtualWindow {
  /** Indexes into the entry list. */
  indexes: number[];
  before: number;
  after: number;
  /** Ref callback of a row whose height is measured (the open detail); it needs `data-index`. */
  measure: (element: HTMLElement | null) => void;
}

/** Room a row detail is assumed to take before it is measured, in rows. */
const DETAIL_ESTIMATE_ROWS = 3;

/** Size of an entry before it is measured: a row is `rowHeight`, a heading `headingHeight` (default the same), a detail a few rows. */
const estimateFor =
  (list: EntryList, rowHeight: number, headingHeight: number) => (index: number) => {
    const kind = list.at(index).kind;
    if (kind === "detail") return rowHeight * DETAIL_ESTIMATE_ROWS;
    return kind === "heading" ? headingHeight : rowHeight;
  };

/**
 * The two functions the virtualizer reads entries through. TanStack rebuilds the measurements of ALL
 * entries (one `list.at()` each) whenever `getItemKey` changes identity, so they are kept stable while
 * the list is: a scroll frame re-renders without touching 100 000 entries.
 */
function useEntryFunctions(list: EntryList, rowHeight: number, headingHeight: number) {
  return useMemo(
    () => ({
      estimateSize: estimateFor(list, rowHeight, headingHeight),
      getItemKey: (index: number) => list.keyAt(index),
    }),
    [list, rowHeight, headingHeight],
  );
}

function windowOf(virtualizer: Virtualizer<HTMLElement, Element>, margin: number): VirtualWindow {
  const items = virtualizer.getVirtualItems();
  const first = items[0];
  const last = items.at(-1);
  return {
    indexes: items.map((item) => item.index),
    before: first ? Math.max(0, first.start - margin) : 0,
    after: last ? Math.max(0, virtualizer.getTotalSize() - (last.end - margin)) : 0,
    measure: (element) => virtualizer.measureElement(element),
  };
}

/** Rows to draw when the block scrolls its rows itself, in an element of a fixed max height. */
export function useInnerScrollRows(options: {
  list: EntryList;
  rowHeight: number;
  /** Height of a group heading when it is not a row's (the card view). */
  headingHeight?: number;
  scrollerRef: { current: HTMLElement | null };
  /** Height of what sits above row 0 inside the same scroll element (the sticky header). */
  scrollMargin: number;
  /** Viewport height assumed before the scroller is measured. */
  initialHeight: number;
}): VirtualWindow {
  const {
    list,
    rowHeight,
    headingHeight = rowHeight,
    scrollerRef,
    scrollMargin,
    initialHeight,
  } = options;
  const { estimateSize, getItemKey } = useEntryFunctions(list, rowHeight, headingHeight);
  // oxlint-disable-next-line react/incompatible-library -- TanStack Virtual returns functions that cannot be memoized; React Compiler is not used here
  const virtualizer = useVirtualizer({
    count: list.count,
    getScrollElement: () => scrollerRef.current,
    estimateSize,
    getItemKey,
    overscan: OVERSCAN_ROWS,
    rangeExtractor,
    scrollMargin,
    initialRect: { width: 0, height: initialHeight },
  });
  return windowOf(virtualizer, scrollMargin);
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
  list: EntryList;
  rowHeight: number;
  /** Height of a group heading when it is not a row's (the card view). */
  headingHeight?: number;
  scrollElement: HTMLElement;
  /** The element that holds row 0. */
  bodyRef: { current: HTMLElement | null };
}): VirtualWindow {
  const { list, rowHeight, headingHeight = rowHeight, scrollElement, bodyRef } = options;
  const scrollMargin = useScrollMargin(bodyRef, scrollElement);
  const { estimateSize, getItemKey } = useEntryFunctions(list, rowHeight, headingHeight);
  // oxlint-disable-next-line react/incompatible-library -- TanStack Virtual returns functions that cannot be memoized; React Compiler is not used here
  const virtualizer = useVirtualizer({
    count: list.count,
    getScrollElement: () => scrollElement,
    estimateSize,
    getItemKey,
    overscan: OVERSCAN_ROWS,
    rangeExtractor,
    scrollMargin,
  });
  return windowOf(virtualizer, scrollMargin);
}

export interface RangeRequest {
  source: { total: number; ensureRange(start: number, end: number): void };
  /** Changes when rows must be asked for again (status, sort). */
  requestKey: string;
  /** Called with every range handed to `ensureRange`. */
  onRange?: ((range: [number, number]) => void) | undefined;
}

/**
 * Asks the data layer for the rendered rows, from an effect, whenever the range changes. `indexes` are
 * DATA indexes (`EntryList.dataIndexAt` of the drawn entries): headings and details are not rows.
 */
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

interface FocusHandOverProps {
  /** Holds the entries of the list. */
  within: RefObject<HTMLElement | null>;
  /** `onBlockClick` is given: rows and cards are focusable. */
  enabled: boolean;
  children: ReactNode;
}

/**
 * A virtual list unmounts what scrolls out. When that takes the focused element with it, the focus goes to
 * the list's scroll region (the list itself for cards in a host `scrollElement`, which have none), not to
 * `body`, where PageDown no longer scrolls. The entry is not kept rendered instead: the drawn entries stay
 * one contiguous run, which the DOM row cap, the spacer heights and the range request rely on.
 * A class, because only `getSnapshotBeforeUpdate` sees the focus before the removal.
 */
export class FocusHandOver extends Component<FocusHandOverProps> {
  override getSnapshotBeforeUpdate(): Element | null {
    const list = this.props.within.current;
    if (!this.props.enabled || !list) return null;
    const active = (list.getRootNode() as Document | ShadowRoot).activeElement;
    return list.contains(active) ? active : null;
  }

  override componentDidUpdate(_props: unknown, _state: unknown, focused?: Element | null): void {
    const list = this.props.within.current;
    if (!focused || focused.isConnected || !list) return;
    const target = list.closest<HTMLElement>("[data-distill-table-scroller]") ?? list;
    if (!target.hasAttribute("tabindex")) {
      target.setAttribute("tabindex", "-1");
      target.addEventListener("blur", () => target.removeAttribute("tabindex"), { once: true });
    }
    target.focus({ preventScroll: true });
  }

  override render(): ReactNode {
    return this.props.children;
  }
}
