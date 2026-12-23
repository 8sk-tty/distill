// The operable marks of a chart (design v1/m5.md 3.1, 3.4). Every drawing of the built-in adapter wraps each of its
// marks (bar, dot, slice, cell, ...) in `<Mark>`; `<MarkLayer>` around the drawing turns a click, a tap or a key on a
// mark into `onMarkClick`, keeps one mark in the tab order (arrows move between them) and gives the focus back to the
// same mark when the drawing is made anew. Recharts' own `onClick` is not used: it has no keyboard and no focus.
import type { Row } from "@8sk-tty/distill-schema";
import {
  createContext,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ChartAdapterProps } from "./adapter.ts";

interface MarkContextValue {
  props: ChartAdapterProps;
  /** The values of `selectedField` that are selected. */
  selected: ReadonlySet<string> | undefined;
  /** The id of the mark in the tab order. */
  current: string | undefined;
}

const MarkContext = createContext<MarkContextValue | undefined>(undefined);

const ARROWS: Record<string, readonly [line: number, at: number]> = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};

const MARK = "[data-distill-mark]";
const idOf = (mark: Element) => mark.getAttribute("data-distill-mark") ?? "";
const markOf = (target: EventTarget) => (target as Element).closest<SVGGElement>(MARK);

/** Should the marks of a drawing be wrapped at all? Without a handler and a selection it stays as Recharts draws it. */
export const wrapsMarks = (p: ChartAdapterProps): boolean =>
  p.onMarkClick !== undefined || p.selectedValues !== undefined;

/** The least height of a bar that can be clicked: zero and very thin ones get an unseen box this tall. */
const HIT = 8;

/**
 * Marks the unseen circle that gives a point its 24 px target. Those of close points overlap, so a click goes to the
 * point whose centre is nearest to the pointer, not to the one drawn last.
 */
const POINT_HIT = "data-distill-point-hit";

/** The point mark a click at (x, y) means: only those whose targets lie under the pointer are compared. */
function nearestPoint(box: Element, clicked: SVGGElement, x: number, y: number): SVGGElement {
  if (!clicked.querySelector(`[${POINT_HIT}]`)) return clicked;
  const distance = (mark: Element) => {
    const hit = mark.querySelector(`[${POINT_HIT}]`)?.getBoundingClientRect();
    return hit ? Math.hypot(hit.x + hit.width / 2 - x, hit.y + hit.height / 2 - y) : Infinity;
  };
  let best = clicked;
  let least = distance(clicked);
  for (const element of (box.getRootNode() as Document | ShadowRoot).elementsFromPoint(x, y)) {
    const mark = markOf(element);
    if (!mark || mark === best || !box.contains(mark)) continue;
    const d = distance(mark);
    if (d < least) [best, least] = [mark, d];
  }
  return best;
}

/** Where a bar of this place and size takes clicks, its own rectangle included. */
export function hitBox(bar: {
  x?: number | undefined;
  y?: number | undefined;
  width?: number | undefined;
  height?: number | undefined;
}) {
  const { x = 0, y = 0, width = 0, height = 0 } = bar;
  const top = Math.min(y, y + height);
  const tall = Math.abs(height);
  return {
    x,
    y: top - Math.max(0, HIT - tall),
    width: Math.max(0, width),
    height: Math.max(HIT, tall),
  };
}

/** The nearest mark in the direction of the arrow: along the series, or (with several lines) across them. */
function neighbour(all: SVGGElement[], from: Element, [dl, da]: readonly [number, number]) {
  const n = (el: Element, name: string) => Number(el.getAttribute(name));
  const oneLine = new Set(all.map((el) => n(el, "data-line"))).size < 2;
  const axis = dl !== 0 && !oneLine ? "data-line" : "data-at";
  const other = axis === "data-line" ? "data-at" : "data-line";
  const dir = dl !== 0 ? dl : da;
  return all
    .filter((el) => n(el, other) === n(from, other) && (n(el, axis) - n(from, axis)) * dir > 0)
    .sort((a, b) => (n(a, axis) - n(b, axis)) * dir)[0];
}

/** The drawing's own box, with the delegated handlers of its marks. */
export function MarkLayer({
  props,
  boxRef,
  style,
  children,
}: {
  props: ChartAdapterProps;
  boxRef: RefObject<HTMLDivElement | null>;
  style: CSSProperties;
  children: ReactNode;
}) {
  const [current, setCurrent] = useState<string | undefined>(undefined);
  const focused = useRef<string | undefined>(undefined);
  const armed = useRef<string | undefined>(undefined);
  const pointer = useRef<string | undefined>(undefined);
  const operable = props.onMarkClick !== undefined;

  // The drawing comes and goes under this box (Recharts draws after layout, and again on a new size or new data).
  useEffect(() => {
    const box = boxRef.current;
    if (!box || !operable || typeof MutationObserver !== "function") return;
    const restore = () => {
      const marks = [...box.querySelectorAll<SVGGElement>(MARK)];
      if (focused.current !== undefined) {
        const again = marks.find((m) => idOf(m) === focused.current);
        // only when the focus fell to the page, not when the user put it somewhere else
        const root = box.getRootNode() as Document | ShadowRoot;
        const lost = root.activeElement === null || root.activeElement === box.ownerDocument.body;
        if (again && lost) again.focus({ preventScroll: true });
      }
      if (marks.length > 0 && !marks.some((m) => m.getAttribute("tabindex") === "0"))
        setCurrent(idOf(marks[0]!));
    };
    const observer = new MutationObserver(restore);
    observer.observe(box, { subtree: true, childList: true });
    restore();
    // A removed mark keeps its id so that it can take the focus back. Once the user presses or focuses something
    // outside the chart that is over. The box sees its own events first, so what it has not seen is outside; the
    // shadow root is listened to as well, as focus moving inside it does not reach the document.
    let own: Event | undefined;
    const mine = (e: Event) => {
      own = e;
    };
    const forget = (e: Event) => {
      if (e !== own) focused.current = undefined;
    };
    const outer = new Set<Node>([box.ownerDocument, box.getRootNode()]);
    const types = ["pointerdown", "focusin"];
    for (const type of types) {
      box.addEventListener(type, mine, true);
      for (const node of outer) node.addEventListener(type, forget);
    }
    return () => {
      observer.disconnect();
      for (const type of types) {
        box.removeEventListener(type, mine, true);
        for (const node of outer) node.removeEventListener(type, forget);
      }
    };
  }, [boxRef, operable]);

  const context: MarkContextValue = {
    props,
    selected: props.selectedValues && new Set(props.selectedValues),
    current,
  };
  const content = <MarkContext.Provider value={context}>{children}</MarkContext.Provider>;
  if (!operable)
    return (
      <div ref={boxRef} style={style}>
        {content}
      </div>
    );

  const activate = (mark: Element, native: MouseEvent | KeyboardEvent) => {
    const row = props.rows[Number(mark.getAttribute("data-row"))];
    const field = mark.getAttribute("data-field");
    if (row && field !== null) props.onMarkClick?.({ row, field, native });
  };
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- delegated handlers for the buttons inside
    <div
      ref={boxRef}
      style={style}
      onFocus={(e) => {
        const mark = markOf(e.target);
        if (!mark) return;
        focused.current = idOf(mark);
        setCurrent(idOf(mark));
        // a mouse click focuses what is inside the mark (a pie slice's own path has a tabIndex)
        if ((e.target as Element) !== mark) mark.focus({ preventScroll: true });
      }}
      onBlur={(e) => {
        const left = markOf(e.target);
        // focus moving from the inside of a mark to the mark itself leaves nothing
        if (!left || left.contains(e.relatedTarget as Node | null)) return;
        // a mark that is removed takes the focus with it: only a mark that is still there was left. Moving to
        // another mark has stored that one's id by then, which stays.
        queueMicrotask(() => {
          if (left.isConnected && focused.current === idOf(left)) focused.current = undefined;
        });
      }}
      onPointerDown={(e) => {
        pointer.current = e.pointerType;
      }}
      onClick={(e) => {
        let mark = markOf(e.target);
        const touch = pointer.current === "touch";
        pointer.current = undefined;
        if (!mark) {
          armed.current = undefined;
          return;
        }
        // `detail` is 0 for a click made without a pointer (a screen reader's), which means the mark itself
        if (e.detail > 0) {
          const nearest = nearestPoint(e.currentTarget, mark, e.clientX, e.clientY);
          if (nearest !== mark) {
            mark = nearest;
            mark.focus({ preventScroll: true });
          }
        }
        const id = idOf(mark);
        setCurrent(id);
        // touch: the first tap only shows the tooltip, the second on the same mark acts
        if (touch && armed.current !== id) {
          armed.current = id;
          return;
        }
        armed.current = undefined;
        activate(mark, e.nativeEvent);
      }}
      onKeyDown={(e) => {
        pointer.current = undefined;
        const mark = markOf(e.target);
        if (!mark) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (!e.repeat) activate(mark, e.nativeEvent);
          return;
        }
        const step = ARROWS[e.key];
        if (!step) return;
        e.preventDefault();
        const all = [...e.currentTarget.querySelectorAll<SVGGElement>(MARK)];
        neighbour(all, mark, step)?.focus();
      }}
    >
      {content}
    </div>
  );
}

const MARK_CLASS =
  "ds:cursor-pointer ds:hover:brightness-110 ds:focus-visible:outline-2 ds:focus-visible:outline-(color:--ds-ring)";

/**
 * One mark: the row `rowIndex` in the series of column `field`. `line` and `at` are its place for the arrow keys.
 * `label` is its accessible name; left out it is the category, the series and the value.
 */
export function Mark({
  rowIndex,
  field,
  line = 0,
  at = rowIndex,
  label,
  children,
}: {
  rowIndex: number;
  field: string;
  line?: number;
  at?: number;
  label?: string | undefined;
  children: ReactNode;
}) {
  const context = useContext(MarkContext);
  const row: Readonly<Row> | undefined = context?.props.rows[rowIndex];
  if (context === undefined || row === undefined) return <>{children}</>;
  const { props, selected, current } = context;
  const value = row[props.selectedField ?? props.x.key];
  const on =
    selected === undefined ||
    (value !== null && value !== undefined && selected.has(String(value)));
  if (props.onMarkClick === undefined) return <g opacity={on ? undefined : 0.35}>{children}</g>;
  const id = `${field}:${rowIndex}`;
  const series = props.series.find((s) => s.key === field);
  const name =
    label ??
    `${props.x.format(row[props.x.key] ?? null)}, ${series?.label ?? field} ${series?.format(row[field] ?? null) ?? ""}`;
  return (
    <g
      opacity={on ? undefined : 0.35}
      data-distill-mark={id}
      data-row={rowIndex}
      data-field={field}
      data-line={line}
      data-at={at}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an SVG shape cannot be inside a <button>
      role="button"
      tabIndex={current === id ? 0 : -1}
      aria-label={name}
      aria-pressed={props.toggles ? selected !== undefined && on : undefined}
      className={MARK_CLASS}
    >
      {children}
    </g>
  );
}
