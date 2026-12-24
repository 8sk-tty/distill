// The box a chart is drawn in, owned by the Renderer whatever the adapter (docs/design/v1/m6.md 3.1): the `role="img"`
// figure and the size it gives the adapter. Print has a fixed A4 size. On screen the box grows into the room the frame
// gives the block (m3.md 3.16: the frame's content area is `flex: 1; min-height: 0`, the grid cell sets
// `--ds-block-min-height`) and never gets below the tier's own height, so in flow, in a report or on a narrow screen it
// is exactly that height. The box is measured on the client: a server render has the figure and its name, but no plot.
// A drawing that must not get narrower than `minWidth` (a heatmap) sits in a scroll container around the figure.
// On screen a box around both holds what lies beside the figure (the keyboard trace).
import { useState, type CSSProperties, type ReactNode } from "react";
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";
import { FOCUS } from "../table/parts.tsx";

export interface PlotSize {
  width: number;
  height: number;
}

/** The style of the figure box: fixed in print; on screen, grows from `screenHeight` and is the positioning context. */
export function plotBoxStyle(printSize: PlotSize | undefined, screenHeight: number): CSSProperties {
  if (printSize !== undefined) return { width: printSize.width, height: printSize.height };
  return { position: "relative", width: "100%", flex: "1 1 auto", minHeight: screenHeight };
}

/**
 * The content size of an element in whole CSS px, followed with a `ResizeObserver`. Undefined until both sides are
 * above 0; a later collapse to 0 (a hidden section) keeps the last size, so the plot is not remounted.
 *
 * `assigned` names the size the element is given. When it changes, the element is measured again in the same commit,
 * and the result carries the `assigned` it was read under: until then the size is the one of the earlier assignment.
 */
export function useMeasuredSize(
  element: HTMLElement | null,
  assigned: string,
): (PlotSize & { assigned: string }) | undefined {
  const [size, setSize] = useState<(PlotSize & { assigned: string }) | undefined>(undefined);
  useIsomorphicLayoutEffect(() => {
    if (element === null) {
      setSize(undefined);
      return;
    }
    const measure = () => {
      const width = Math.round(element.clientWidth);
      const height = Math.round(element.clientHeight);
      setSize((prev) => {
        // collapsed: the last size stands, also for the new assignment (or the chart would never settle)
        const next = width > 0 && height > 0 ? { width, height } : prev;
        if (next === undefined) return prev;
        return prev?.width === next.width &&
          prev.height === next.height &&
          prev.assigned === assigned
          ? prev
          : { width: next.width, height: next.height, assigned };
      });
    };
    measure();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, assigned]);
  return size;
}

export function PlotBox(props: {
  label: string;
  describedBy?: string | undefined;
  /** The marks can be operated, so the figure must not hide what is in it from a screen reader. */
  operable?: boolean | undefined;
  printSize: PlotSize | undefined;
  screenHeight: number;
  /**
   * Screen only: the narrowest the drawing may be; the figure scrolls below it. Defined or not for the whole life of
   * the box (a change would mount the drawing anew).
   */
  minWidth?: number | undefined;
  /** Screen only: the element whose size is the drawing's (`useMeasuredSize`). */
  measureRef: (element: HTMLDivElement | null) => void;
  /** The drawing: nothing on screen until the size is known. */
  children: ReactNode;
  /** Screen only: what lies beside the figure and over it, outside `role="img"` (trace-input.tsx). */
  beside?: ReactNode;
}) {
  const { printSize, minWidth } = props;
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const room = useMeasuredSize(scroller, "");
  const figure = (
    // dir="ltr": Recharts does not mirror under an rtl page (S1 probe), so the interior is pinned left-to-right
    // (m3.md 7-2a fallback); the title, the legend and the notes keep the root direction.
    // role="img" wraps the plot only: the legend (real text) stays outside so it is not made presentational. With
    // operable marks it is a group, since the children of an img are presentational.
    <div
      dir="ltr"
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- markup is frozen: a `div` with a role wraps the SVG plot; `<img>` cannot contain it
      role={props.operable ? "group" : "img"}
      aria-label={props.label}
      aria-describedby={props.describedBy}
      data-distill-chart-plot=""
      style={{
        ...plotBoxStyle(printSize, props.screenHeight),
        ...(printSize === undefined && minWidth !== undefined ? { minWidth } : {}),
      }}
    >
      {printSize ? (
        props.children
      ) : (
        // Absolute, and the drawing hangs from a zero-size box, so the measured chart never adds to the box's own
        // height (it would only ever grow).
        <div ref={props.measureRef} style={{ position: "absolute", inset: 0 }}>
          <div style={{ width: 0, height: 0, overflow: "visible" }}>{props.children}</div>
        </div>
      )}
    </div>
  );
  if (printSize !== undefined) return figure;
  // The box what lies beside the figure is placed against: it grows as the figure does.
  const boxed = (content: ReactNode) => (
    <div
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        flex: "1 1 auto",
        minWidth: 0,
      }}
    >
      {content}
      {props.beside}
    </div>
  );
  if (minWidth === undefined) return boxed(figure);
  // It takes the focus only when there is something to scroll to, so that the keyboard can.
  const scrolls = room !== undefined && minWidth > room.width;
  return boxed(
    <div
      ref={setScroller}
      dir="ltr"
      data-distill-chart-scroller=""
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroll container the keyboard must reach (WCAG 2.1.1)
      tabIndex={scrolls ? 0 : undefined}
      role={scrolls ? "group" : undefined}
      aria-label={scrolls ? props.label : undefined}
      className={FOCUS}
      style={{
        display: "flex",
        flexDirection: "column",
        flex: "1 1 auto",
        minWidth: 0,
        overflowX: "auto",
      }}
    >
      {figure}
    </div>,
  );
}
