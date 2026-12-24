// What is being read in the host's `scrollElement` stays where it is when a screen table changes its row
// height (m8.md 3.7). Before the commit, the element at the top edge is noted; after it, the scroll
// element is moved until that element is back there. The position is read from the laid out page, so it
// does not matter how many tables (plain, virtual, loading) changed, or that shorter content has already
// clamped the scroll position. The browser's scroll anchoring is off meanwhile: it would move a second
// time, and it cannot look into a table's horizontal scroll wrapper anyway. The height found as a table
// mounts is not such a change: the browser's anchoring takes the mount as a whole.
import { Component, type ReactNode } from "react";
import { MAX_ROW_HEIGHT_PX } from "./row-height.tsx";

interface Place {
  element: Element;
  /** From the top edge of the scroll element to the top of `element`, in px (negative: above it). */
  offset: number;
  height: number;
}

const places = new WeakMap<HTMLElement, Place>();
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

const topEdge = (scroller: HTMLElement) =>
  scroller.getBoundingClientRect().top + scroller.clientTop;

/** Whether `element` is content that reaches below `line`, and moves with the page. */
function isRead(element: Element, line: number): boolean {
  const rect = element.getBoundingClientRect();
  if (rect.height === 0 || rect.bottom <= line + 1) return false;
  // Columns span the whole table, and the room of the rows that are not drawn is replaced, not moved.
  if (element.tagName === "COLGROUP" || element.hasAttribute("data-distill-spacer")) return false;
  const position = element.ownerDocument.defaultView?.getComputedStyle(element).position;
  return position !== "absolute" && position !== "fixed" && position !== "sticky";
}

/** The first innermost element (down to a table row) of `parent` that is being read at `line`. */
function readIn(parent: Element, line: number): Element | undefined {
  for (const child of (parent.shadowRoot ?? parent).children) {
    // No box of its own, so nothing to measure: what is in it is laid out as if it were not there.
    if (child.ownerDocument.defaultView?.getComputedStyle(child).display === "contents") {
      const inner = readIn(child, line);
      if (inner) return inner;
      continue;
    }
    if (!isRead(child, line)) continue;
    // What is left of a block that has all but scrolled past is not what is being read: keeping it
    // would move what follows by as much as it grows or shrinks.
    if (
      child.hasAttribute("data-distill-block") &&
      child.getBoundingClientRect().bottom - line < MAX_ROW_HEIGHT_PX
    )
      continue;
    if (child.tagName === "TR") return child;
    const inner = (child.shadowRoot ?? child).children.length === 0 ? child : readIn(child, line);
    if (inner) return inner;
  }
  return undefined;
}

/** What is at the top edge of `scroller`, and where. */
function placeIn(scroller: HTMLElement): Place | undefined {
  // At the very top there is nothing to keep; hidden, there is nothing to measure.
  if (scroller.scrollTop <= 0 || scroller.getClientRects().length === 0) return undefined;
  const line = topEdge(scroller);
  const element = readIn(scroller, line);
  if (!element) return undefined;
  const rect = element.getBoundingClientRect();
  return { element, offset: rect.top - line, height: rect.height };
}

/**
 * Puts the noted element back, once per note. Call it from a layout effect of the commit that changed
 * the heights; a row is kept as far into it as it was.
 */
export function restorePlace(scroller: HTMLElement): void {
  const place = places.get(scroller);
  places.delete(scroller);
  if (!place?.element.isConnected) return;
  const rect = place.element.getBoundingClientRect();
  if (rect.height === 0) return;
  const into = -place.offset / place.height;
  const now = rect.top - topEdge(scroller);
  const shift =
    into > 0 ? now + Math.min(Math.round(into * rect.height), rect.height - 1) : now - place.offset;
  if (shift !== 0) scroller.scrollTop += shift;
}

/** The host's scroll element where it pages the tables, and so is scrolled by their heights. */
export const pagedBy = (tier: string, scrollElement: HTMLElement | null | undefined) =>
  tier === "narrow" ? (scrollElement ?? undefined) : undefined;

interface KeepReadingProps {
  rowHeight: number;
  /** `useRowHeightProbe`: this height is the one found at mount, and nothing is noted for it. */
  atMount: boolean;
  /** The host's scroll element, where the table is paged by it (narrow tier). */
  scroller: HTMLElement | undefined;
  children: ReactNode;
}

/** A class, because only `getSnapshotBeforeUpdate` sees the page before the commit. */
export class KeepReading extends Component<KeepReadingProps> {
  override getSnapshotBeforeUpdate(previous: KeepReadingProps): null {
    const { rowHeight, atMount, scroller } = this.props;
    if (scroller && !atMount && previous.rowHeight !== rowHeight) {
      // With nothing found the browser's anchoring stays on: it is all there is then.
      const place = placeIn(scroller);
      if (place) {
        holdAnchoring(scroller);
        places.set(scroller, place);
      }
    }
    return null;
  }

  override componentDidUpdate(): void {
    if (this.props.scroller) restorePlace(this.props.scroller);
  }

  override render(): ReactNode {
    return this.props.children;
  }
}
