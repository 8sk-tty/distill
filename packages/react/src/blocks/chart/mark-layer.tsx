// The operable marks of a chart (design v1/m5.md 3.1, 3.4). Every drawing of the built-in adapter wraps each of its
// marks (bar, dot, slice, cell, ...) in `<Mark>`; `<MarkLayer>` around the drawing turns a click, a tap or a key on a
// mark into `onMarkClick`, keeps one mark in the tab order (arrows move between them) and gives the focus back to the
// mark that shows the same datum when the drawing is made anew. Recharts' own `onClick` is not used: it has no
// keyboard and no focus. Where points lie close, the layer also says which one is meant (`useAimedMark`), so that the
// tooltip describes the point a click selects.
import type { Row } from "@8sk-tty/distill-schema";
import {
  createContext,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { ChartAdapterProps } from "./adapter.ts";
import { OperableMarksContext } from "./operable-marks.ts";

interface MarkContextValue {
  props: ChartAdapterProps;
  /** The values of `selectedField` that are selected. */
  selected: ReadonlySet<string> | undefined;
  /** The id of the mark in the tab order. */
  current: string | undefined;
}

const MarkContext = createContext<MarkContextValue | undefined>(undefined);

/** Apart from `MarkContext`, so that moving the pointer redraws the tooltip and not every mark. */
const AimContext = createContext<string | undefined>(undefined);

/** The id of the point mark under the pointer, or of the nearest one where several targets overlap. */
export const useAimedMark = (): string | undefined => useContext(AimContext);

/** The row each mark's `<g>` shows. A property of the element, not an attribute: rows are not written into the DOM. */
const ROWS = new WeakMap<Element, Readonly<Row>>();

const sameRow = (a: Readonly<Row>, b: Readonly<Row>): boolean => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.is(a[key], b[key]));
};

/**
 * The marks that show this datum: the same series and the same row, value for value (rows of one category differ).
 * An update can move a series to another index. When no mark matches and one series drew this column when the focus
 * was recorded and one draws it now (`alone`), the column says which series it is. Of two series on one column neither
 * stands for the other, whether the other one has since left or has only now come.
 */
const showing = (
  marks: SVGGElement[],
  { field, series, row }: { field: string | null; series: string | null; row: Readonly<Row> },
  alone = false,
) => {
  const same = marks.filter((mark) => {
    const other = ROWS.get(mark);
    return mark.getAttribute("data-field") === field && other !== undefined && sameRow(row, other);
  });
  const exact = same.filter((mark) => mark.getAttribute("data-series") === series);
  return exact.length === 0 && alone ? same : exact;
};

/**
 * The focused mark, kept by what it shows; `nth` tells apart rows that are equal in every column, `alone` says that
 * one series drew its column. Recorded when a mark is focused, and again when a mark keeps the focus through a redraw.
 */
interface Focused {
  id: string;
  field: string | null;
  series: string | null;
  row: Readonly<Row> | undefined;
  nth: number;
  alone: boolean;
}

const ARROWS: Record<string, readonly [line: number, at: number]> = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};

const MARK = "[data-distill-mark]";
const idOf = (mark: Element) => mark.getAttribute("data-distill-mark") ?? "";
const markOf = (target: EventTarget) => (target as Element).closest<SVGGElement>(MARK);

/** Is exactly one series, a hidden one counted, drawn from this column? */
const drawnByOne = (series: ChartAdapterProps["series"], field: string | null): boolean =>
  series.filter((s) => s.key === field).length === 1;

function record(
  mark: SVGGElement,
  marks: SVGGElement[],
  drawn: ChartAdapterProps["series"],
): Focused {
  const field = mark.getAttribute("data-field");
  const series = mark.getAttribute("data-series");
  const row = ROWS.get(mark);
  const nth = row === undefined ? 0 : showing(marks, { field, series, row }).indexOf(mark);
  return { id: idOf(mark), field, series, row, nth, alone: drawnByOne(drawn, field) };
}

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

/**
 * The point mark a click at (x, y) means. Inside the drawn shape of exactly one point it is that one; on no shape or
 * on several, the one with the nearest centre among those whose targets lie under the pointer.
 */
function nearestPoint(box: Element, clicked: SVGGElement, x: number, y: number): SVGGElement {
  if (!clicked.querySelector(`[${POINT_HIT}]`)) return clicked;
  const distance = (mark: Element) => {
    const hit = mark.querySelector(`[${POINT_HIT}]`)?.getBoundingClientRect();
    return hit ? Math.hypot(hit.x + hit.width / 2 - x, hit.y + hit.height / 2 - y) : Infinity;
  };
  const under = new Set<SVGGElement>([clicked]);
  const shapes = new Set<SVGGElement>();
  for (const element of (box.getRootNode() as Document | ShadowRoot).elementsFromPoint(x, y)) {
    const mark = markOf(element);
    if (!mark || !box.contains(mark)) continue;
    under.add(mark);
    if (!element.hasAttribute(POINT_HIT)) shapes.add(mark);
  }
  if (shapes.size === 1) return [...shapes][0]!;
  const among = [...(shapes.size > 1 ? shapes : under)];
  return among.reduce((best, mark) => (distance(mark) < distance(best) ? mark : best));
}

export type Growth = "up" | "down" | "none";

/**
 * Which way the box of a thin bar may grow: away from the baseline, and never over a segment stacked before it.
 * `before` are the values of those segments, which Recharts adds up in order. (Segments stacked after it are drawn
 * over its box.) There are no horizontal bars.
 */
export function hitGrowth(value: number, before: readonly number[]): Growth {
  let sum = 0;
  let low = 0;
  let high = 0;
  for (const earlier of before) {
    sum += earlier;
    low = Math.min(low, sum);
    high = Math.max(high, sum);
  }
  const up = sum + Math.max(0, value) >= high;
  const down = sum + Math.min(0, value) <= low;
  if (value < 0) return down ? "down" : up ? "up" : "none";
  return up ? "up" : down ? "down" : "none";
}

/** Where a bar of this place and size takes clicks, its own rectangle included. */
export function hitBox(
  bar: {
    x?: number | undefined;
    y?: number | undefined;
    width?: number | undefined;
    height?: number | undefined;
  },
  growth: Growth,
) {
  const { x = 0, y = 0, width = 0, height = 0 } = bar;
  const top = Math.min(y, y + height);
  const tall = Math.abs(height);
  const extra = growth === "none" ? 0 : Math.max(0, HIT - tall);
  return {
    x,
    y: growth === "up" ? top - extra : top,
    width: Math.max(0, width),
    height: tall + extra,
  };
}

/**
 * The mark an arrow goes to. Up and down go to the next line that has marks, to its mark in the closest column, so no
 * line is passed over. Left and right go along the line, and past its end to the closest line of the next column.
 * Together they reach every mark from every other, however sparse the places are. With one line, up and down are left
 * and right.
 */
export function neighbour(
  all: SVGGElement[],
  from: Element,
  [dl, da]: readonly [number, number],
): SVGGElement | undefined {
  const n = (el: Element, name: string) => Number(el.getAttribute(name));
  const oneLine = new Set(all.map((el) => n(el, "data-line"))).size < 2;
  const across = dl !== 0 && !oneLine;
  const axis = across ? "data-line" : "data-at";
  const other = across ? "data-at" : "data-line";
  const dir = dl !== 0 ? dl : da;
  const beyond = all.filter((el) => (n(el, axis) - n(from, axis)) * dir > 0);
  const step = (el: Element) => (n(el, axis) - n(from, axis)) * dir;
  const aside = (el: Element) => Math.abs(n(el, other) - n(from, other));
  const along = across ? [] : beyond.filter((el) => aside(el) === 0);
  return (along.length > 0 ? along : beyond).sort(
    (a, b) => step(a) - step(b) || aside(a) - aside(b),
  )[0];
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
  // an id names a row by its index, so an aim holds only for the rows it was taken from
  const [aimed, setAimed] = useState<{ id: string; rows: readonly Row[] } | undefined>(undefined);
  const focused = useRef<Focused | undefined>(undefined);
  const armed = useRef<string | undefined>(undefined);
  const pointer = useRef<string | undefined>(undefined);
  const operable = props.onMarkClick !== undefined;
  const report = useContext(OperableMarksContext)?.report;
  useEffect(() => (operable ? report?.() : undefined), [operable, report]);

  // the series of the drawing in the DOM, for the observer below
  const series = useRef(props.series);
  useLayoutEffect(() => {
    series.current = props.series;
  });

  // with other rows the next tap on a mark is a first tap again
  useLayoutEffect(() => {
    armed.current = undefined;
  }, [props.rows]);

  // The drawing comes and goes under this box (Recharts draws after layout, and again on a new size or new data).
  useEffect(() => {
    const box = boxRef.current;
    if (!box || !operable || typeof MutationObserver !== "function") return;
    const restore = () => {
      const marks = [...box.querySelectorAll<SVGGElement>(MARK)];
      const kept = focused.current;
      if (kept?.row !== undefined) {
        const alone = kept.alone && drawnByOne(series.current, kept.field);
        const again = showing(marks, { ...kept, row: kept.row }, alone)[kept.nth];
        // only when the focus fell to the page, not when the user put it somewhere else
        const root = box.getRootNode() as Document | ShadowRoot;
        const active = root.activeElement as SVGGElement | null;
        if (again && (active === null || (active as Element) === box.ownerDocument.body)) {
          again.focus({ preventScroll: true });
          // its `onFocus` puts the tab stop on it; the fallback below would move it to the first mark. A mark in a
          // hidden or inert part of the page takes no focus, and then the fallback has to see to the tab stop.
          if (root.activeElement === again) return;
        } else if (active && marks.includes(active)) {
          // it stayed through the redraw, which sends no focus event, though what is around it may have changed
          focused.current = record(active, marks, series.current);
          setCurrent(focused.current.id);
          return;
        }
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
      if (e === own) return;
      focused.current = undefined;
      // a tap elsewhere: the next tap on a mark only shows the tooltip again
      if (e.type === "pointerdown") armed.current = undefined;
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
  const content = (
    <MarkContext.Provider value={context}>
      <AimContext.Provider value={aimed?.rows === props.rows ? aimed.id : undefined}>
        {children}
      </AimContext.Provider>
    </MarkContext.Provider>
  );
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
  const aim = (e: {
    target: EventTarget;
    currentTarget: Element;
    clientX: number;
    clientY: number;
  }) => {
    const mark = markOf(e.target);
    if (!mark?.querySelector(`[${POINT_HIT}]`)) return;
    const id = idOf(nearestPoint(e.currentTarget, mark, e.clientX, e.clientY));
    // the same object while nothing changes, so that a moving pointer redraws nothing
    setAimed((was) => (was?.id === id && was.rows === props.rows ? was : { id, rows: props.rows }));
  };
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- delegated handlers for the buttons inside
    <div
      ref={boxRef}
      style={style}
      onFocus={(e) => {
        const mark = markOf(e.target);
        if (!mark) return;
        const all = [...e.currentTarget.querySelectorAll<SVGGElement>(MARK)];
        focused.current = record(mark, all, props.series);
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
          if (left.isConnected && focused.current?.id === idOf(left)) focused.current = undefined;
        });
      }}
      onPointerDown={(e) => {
        pointer.current = e.pointerType;
        aim(e);
      }}
      onPointerMove={aim}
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
        // with a modifier the key is the browser's or the system's (history back, a new tab)
        if (!mark || e.altKey || e.ctrlKey || e.metaKey) return;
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
  "ds:cursor-pointer ds:hover:brightness-110 ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)";

/** The id of a mark: what `useAimedMark` gives, and what a map of mark data (a tooltip's lines) is keyed by. */
export const markId = (field: string, series: number, rowIndex: number): string =>
  `${field}:${series}:${rowIndex}`;

/**
 * One mark: the row `rowIndex` of the series `props.series[series]`, which draws the column `field` (several series may
 * draw one column). `line` and `at` are its place for the arrow keys; where the lines are not the series (a heatmap's
 * grid rows), `series` is given apart. `label` is its accessible name; left out it is the category, the series and the
 * value.
 */
export function Mark({
  rowIndex,
  field,
  line = 0,
  series = line,
  at = rowIndex,
  label,
  children,
}: {
  rowIndex: number;
  field: string;
  line?: number;
  series?: number;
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
  const id = markId(field, series, rowIndex);
  const drawn = props.series[series];
  const name =
    label ??
    `${props.x.format(row[props.x.key] ?? null)}, ${drawn?.label ?? field} ${drawn?.format(row[field] ?? null) ?? ""}`;
  return (
    <g
      ref={(element) => {
        if (element) ROWS.set(element, row);
      }}
      opacity={on ? undefined : 0.35}
      data-distill-mark={id}
      data-row={rowIndex}
      data-field={field}
      data-series={series}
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
