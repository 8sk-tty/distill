// The box a chart is drawn in (cartesian and pie / donut share it): the `role="img"` figure that holds the SVG, and how
// it takes its size. Print has a fixed A4 size. On screen the box grows into the room the frame gives the block
// (m3.md 3.16: the frame's content area is `flex: 1; min-height: 0`, the grid cell sets `--ds-block-min-height`) and
// never gets below the tier's own height, so in flow, in a report or on a narrow screen it is exactly that height.
import type { CSSProperties, ReactElement, RefObject } from "react";
import { ResponsiveContainer } from "recharts";

export interface PlotSize {
  width: number;
  height: number;
}

/** The style of the figure box: fixed in print; on screen, grows from `screenHeight` and is the positioning context. */
export function plotBoxStyle(printSize: PlotSize | undefined, screenHeight: number): CSSProperties {
  if (printSize !== undefined) return { width: printSize.width, height: printSize.height };
  return { position: "relative", width: "100%", flex: "1 1 auto", minHeight: screenHeight };
}

export function PlotBox(props: {
  plotRef: RefObject<HTMLDivElement | null>;
  label: string;
  describedBy?: string | undefined;
  printSize: PlotSize | undefined;
  screenHeight: number;
  /** The Recharts chart; print gives its fixed size, screen none (the container measures the box). */
  chart: (size?: PlotSize) => ReactElement;
}) {
  const { printSize } = props;
  return (
    // dir="ltr": Recharts does not mirror under an rtl page (S1 probe), so the interior is pinned left-to-right
    // (m3.md 7-2a fallback); the title, the legend and the notes keep the root direction.
    // role="img" wraps the plot only: the legend (real text) stays outside so it is not made presentational.
    <div
      ref={props.plotRef}
      dir="ltr"
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- markup is frozen: a `div` with `role="img"` wraps the SVG plot; `<img>` cannot contain it
      role="img"
      aria-label={props.label}
      aria-describedby={props.describedBy}
      data-distill-chart-plot=""
      style={plotBoxStyle(printSize, props.screenHeight)}
    >
      {printSize ? (
        props.chart(printSize)
      ) : (
        // Absolute, so the measured chart never adds to the box's own height (it would only ever grow).
        <div style={{ position: "absolute", inset: 0 }}>
          <ResponsiveContainer width="100%" height="100%">
            {props.chart()}
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
