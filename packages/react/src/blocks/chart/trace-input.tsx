// The keyboard trace of a chart without operable marks (docs/design/v1/m8.md 3.8): an unseen `<input type="range">`
// beside the `role="img"` figure, one tab stop per chart, whose value text reads the point it stands on. While it has
// the focus the same text lies over the top of the plot, and the figure has the focus ring. The position is state of
// this component alone: the adapter is not told, so tracing draws nothing anew.
import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ChartAdapterProps } from "./adapter.ts";
import { heatmapCellCentre } from "./adapters/heatmap-logic.ts";
import { OperableMarksContext } from "./operable-marks.ts";
import { keptPosition, pageStep, traceUnits, type TraceUnit, type TraceWords } from "./trace.ts";

export function TraceInput(props: {
  /** What the adapter draws; undefined while there is no drawing (loading, empty, failed). */
  drawing: Omit<ChartAdapterProps, "onSettled"> | undefined;
  /** Changes with the drawing: the units are read again then. */
  drawingKey: string | undefined;
  /** The figure has been drawn at least once. */
  drawn: boolean;
  label: string;
  words: TraceWords;
}) {
  const marks = useContext(OperableMarksContext)!;
  const operable = useSyncExternalStore(marks.subscribe, marks.some, () => false);
  // Placed after the figure is drawn: never in the server's HTML, nor for a moment on a chart with operable marks.
  const [ready, setReady] = useState(false);
  if (props.drawn && !ready) setReady(true);
  const placed = ready && !operable && props.drawing !== undefined;
  // oxlint-disable-next-line react/exhaustive-deps -- `drawingKey` covers the drawing, a fresh object on each render
  const units = useMemo(
    () => (placed ? traceUnits(props.drawing!, props.words) : []),
    [placed, props.drawingKey, props.words.noValue, props.words.separator],
  );
  if (units.length === 0) return null;
  return <Trace units={units} label={props.label} colors={props.drawing!.themeColors} />;
}

function Trace({
  units,
  label,
  colors,
}: {
  units: TraceUnit[];
  label: string;
  colors: ChartAdapterProps["themeColors"];
}) {
  const [at, setAt] = useState({ units, index: 0 });
  let index = at.index;
  if (at.units !== units) {
    index = keptPosition(at.units, at.index, units);
    setAt({ units, index });
  }
  const [focused, setFocused] = useState(false);
  // The pointer is over the plot: the drawing's tooltip is what to read, until the position changes again.
  const [pointing, setPointing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const box = input.current?.parentElement;
    if (!box) return;
    const point = () => setPointing(true);
    box.addEventListener("pointermove", point);
    box.addEventListener("pointerdown", point);
    return () => {
      box.removeEventListener("pointermove", point);
      box.removeEventListener("pointerdown", point);
    };
  }, []);

  // A heatmap that scrolls sideways keeps the traced cell in the middle.
  const cell = units[index]?.cell;
  useEffect(() => {
    const scroller = input.current?.parentElement?.querySelector("[data-distill-chart-scroller]");
    if (!focused || !cell || !scroller) return;
    scroller.scrollLeft = heatmapCellCentre(cell, scroller.scrollWidth) - scroller.clientWidth / 2;
  }, [focused, cell?.column, cell?.columns, cell?.axisWidth]);

  const move = (to: number) => {
    setPointing(false);
    setAt({ units, index: Math.max(0, Math.min(units.length - 1, to)) });
  };
  const text = units[index]?.text ?? "";
  return (
    <>
      <input
        ref={input}
        type="range"
        // the figure is always left-to-right, so Right is the next point also on a right-to-left page
        dir="ltr"
        data-distill-chart-trace=""
        aria-label={label}
        aria-valuetext={text}
        min={0}
        max={units.length - 1}
        step={1}
        value={index}
        // `change`, not keys: assistive technology moves a slider without them
        onChange={(event) => move(Number(event.target.value))}
        // the browsers' own steps of PageUp / PageDown differ
        onKeyDown={(event) => {
          // shortcuts are the browser's (as in mark-layer.tsx)
          if (event.ctrlKey || event.metaKey || event.altKey) return;
          const by = event.key === "PageUp" ? 1 : event.key === "PageDown" ? -1 : 0;
          if (by === 0) return;
          event.preventDefault();
          move(index + by * pageStep(units.length));
        }}
        onFocus={() => {
          setPointing(false);
          setFocused(true);
        }}
        onBlur={() => setFocused(false)}
        className="ds:peer ds:pointer-events-none ds:absolute ds:inset-0 ds:m-0 ds:h-full ds:w-full ds:opacity-0"
      />
      <span
        aria-hidden="true"
        data-distill-chart-trace-ring=""
        className="ds:pointer-events-none ds:invisible ds:absolute ds:inset-0 ds:outline-2 ds:outline-offset-2 ds:outline-(color:--ds-ring) ds:peer-focus-visible:visible"
      />
      {focused && !pointing && (
        // said by the input's value text already
        <div
          aria-hidden="true"
          data-distill-chart-trace-text=""
          className="ds:pointer-events-none ds:absolute ds:inset-x-0 ds:top-0 ds:flex ds:justify-center"
        >
          <span
            className="ds:rounded-(--ds-radius) ds:border ds:px-2 ds:py-1 ds:text-xs"
            style={{
              background: colors.card.color,
              color: colors.cardFg.color,
              borderColor: colors.border.color,
            }}
          >
            {text}
          </span>
        </div>
      )}
    </>
  );
}
