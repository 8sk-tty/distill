// Virtual rows: which indexes to draw, for both scroll paths (the block's own inner scroller, or the
// host's `scrollElement`), asking the data layer for them, and keeping the focus in the list when the focused
// entry is unmounted; and keeping the position when the row height changes. No markup here.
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

type Virtual = Virtualizer<HTMLElement, Element>;

/** A place in the list: an entry, and how far into it (0 to 1). */
interface Spot {
  index: number;
  into: number;
}

/** The place at `line`, in the virtualizer's coordinates. */
function spotAt(virtualizer: Virtual, line: number): Spot | undefined {
  const item = virtualizer.getVirtualItemForOffset(line);
  return item && { index: item.index, into: (line - item.start) / item.size };
}

/** Where `spot` is now, in the virtualizer's coordinates. */
function lineOf(virtualizer: Virtual, spot: Spot): number {
  virtualizer.getTotalSize(); // brings the measurements up to date
  const item = virtualizer.measurementsCache[spot.index];
  if (!item) return 0;
  return item.start + Math.min(Math.round(spot.into * item.size), item.size - 1);
}

/** Writes the kept position to the real scroll element; `false` when it cannot yet (hidden). */
type Write = () => boolean;
/** Puts the virtualizer, which now has the new row height, where its rows are to be drawn. */
type Place = (virtualizer: Virtual) => Write;

/**
 * Keeps the position when the row height changes (m8.md 3.7). `capture` runs in the render that brings
 * a new height, while the virtualizer still holds the old measurements. The place is applied to the
 * virtualizer before the rows are chosen, so that the same rows are drawn (no other range is asked for,
 * an open detail and the focused row stay), and to the scroll element after the commit.
 */
function useKeptPosition(
  rowHeight: number,
  capture: ((virtualizer: Virtual, previous: number) => Place | undefined) | undefined,
): (virtualizer: Virtual) => void {
  const held = useRef<Virtual | null>(null);
  const drawn = useRef(rowHeight);
  const pending = useRef<Place | undefined>(undefined);
  const write = useRef<Write | undefined>(undefined);
  if (rowHeight !== drawn.current) {
    if (held.current) pending.current = capture?.(held.current, drawn.current);
    drawn.current = rowHeight;
  }
  useIsoLayoutEffect(() => {
    if (write.current?.()) pending.current = undefined;
  });
  return (virtualizer) => {
    held.current = virtualizer;
    write.current = pending.current?.(virtualizer);
  };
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
  /** Keep the row under the sticky header when `rowHeight` changes (the screen table). */
  keepPosition?: boolean;
}): VirtualWindow {
  const {
    list,
    rowHeight,
    headingHeight = rowHeight,
    scrollerRef,
    scrollMargin,
    initialHeight,
    keepPosition,
  } = options;
  const { estimateSize, getItemKey } = useEntryFunctions(list, rowHeight, headingHeight);
  const keep = useKeptPosition(
    rowHeight,
    keepPosition
      ? (old, previous) => {
          const rect = old.scrollRect;
          const spot = spotAt(old, (old.scrollOffset ?? 0) + scrollMargin);
          if (!spot) return undefined;
          return (next) => {
            const target = lineOf(next, spot) - scrollMargin;
            next.scrollOffset = target;
            // The region holds as many rows as before: assume its new height until it is measured.
            if (rect && rect.height > scrollMargin) {
              const body = ((rect.height - scrollMargin) * rowHeight) / previous;
              next.scrollRect = { width: rect.width, height: scrollMargin + body };
            }
            return () => {
              const element = scrollerRef.current;
              if (!element || element.clientHeight === 0) return false;
              element.scrollTop = target;
              next.scrollOffset = element.scrollTop;
              return true;
            };
          };
        }
      : undefined,
  );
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
  keep(virtualizer);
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
  /** Keep the first visible row when `rowHeight` changes (the screen table). */
  keepPosition?: boolean;
}): VirtualWindow {
  const { list, rowHeight, headingHeight = rowHeight, scrollElement, bodyRef } = options;
  const { keepPosition } = options;
  const scrollMargin = useScrollMargin(bodyRef, scrollElement);
  const { estimateSize, getItemKey } = useEntryFunctions(list, rowHeight, headingHeight);
  // The scroll position moves by how far this table's rows moved, so that several tables in one scroll
  // add up. It is measured in the DOM: `scrollMargin` is stale while a table above is changing too.
  const keep = useKeptPosition(
    rowHeight,
    keepPosition
      ? (old) => {
          const body = bodyRef.current;
          if (!body || body.getClientRects().length === 0) return undefined;
          // How far above the top of the scroll element row 0 is.
          const above =
            scrollElement.getBoundingClientRect().top +
            scrollElement.clientTop -
            body.getBoundingClientRect().top;
          // The table starts below the top: none of it that moves is above.
          if (above <= 0) return undefined;
          const margin = old.options.scrollMargin;
          const total = old.getTotalSize();
          const spot = above < total ? spotAt(old, margin + above) : undefined;
          return (next) => {
            const shift = spot ? lineOf(next, spot) - margin - above : next.getTotalSize() - total;
            next.scrollOffset = scrollElement.scrollTop + shift;
            return () => {
              scrollElement.scrollTop += shift;
              next.scrollOffset = scrollElement.scrollTop;
              return true;
            };
          };
        }
      : undefined,
  );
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
  keep(virtualizer);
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
  /** The row height, where it can change: the focus is then handed over also without `onBlockClick`. */
  rowHeight?: number;
  /** A host scroll element whose own scroll anchoring would move it a second time. */
  unanchored?: HTMLElement;
  children: ReactNode;
}

/** The `overflow-anchor` to put back, per element being held. */
const anchoring = new WeakMap<HTMLElement, string>();

/** Turns scroll anchoring off on `element` until the change now being committed has been laid out. */
function holdAnchoring(element: HTMLElement): void {
  if (anchoring.has(element)) return;
  anchoring.set(element, element.style.overflowAnchor);
  element.style.overflowAnchor = "none";
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      element.style.overflowAnchor = anchoring.get(element) ?? "";
      anchoring.delete(element);
    }),
  );
}

/**
 * A virtual list unmounts what scrolls out. When that takes the focused element with it, the focus goes to
 * the list's scroll region (the list itself for cards in a host `scrollElement`, which have none), not to
 * `body`, where PageDown no longer scrolls. The entry is not kept rendered instead: the drawn entries stay
 * one contiguous run, which the DOM row cap, the spacer heights and the range request rely on.
 * A class, because only `getSnapshotBeforeUpdate` sees the focus before the removal.
 */
export class FocusHandOver extends Component<FocusHandOverProps> {
  override getSnapshotBeforeUpdate(previous: FocusHandOverProps): Element | null {
    const resized = previous.rowHeight !== this.props.rowHeight;
    if (resized && this.props.unanchored) holdAnchoring(this.props.unanchored);
    const list = this.props.within.current;
    if (!(this.props.enabled || resized) || !list) return null;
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
