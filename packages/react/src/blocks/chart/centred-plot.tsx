// The wrapper of a pie / donut plot: the donut's centre value is formatted and drawn by the Renderer, outside the
// figure (docs/design/v1/m6.md 3.1).
import { useId, type ReactNode } from "react";

export function CentredPlot(props: {
  printed: boolean;
  /** The text in the middle of a donut; undefined: a pie, or no centerValue. */
  centre: { value: string; label: string | undefined } | undefined;
  /** What a screen reader hears for a centre value that has no label of its own (`messages.centerValueLabel`). */
  centerValueName: string;
  /** The figure; `describedBy` links the centre value back to it. */
  children: (describedBy: string | undefined) => ReactNode;
}) {
  const centreId = useId();
  const { centre } = props;
  return (
    // The centre value is a sibling of the figure: text inside `role="img"` would be flattened into its name.
    // On screen this box grows with the figure (see plot-box.tsx), so the centre stays over the middle of the pie.
    <div
      style={
        props.printed
          ? { position: "relative" }
          : { position: "relative", display: "flex", flexDirection: "column", flex: "1 1 auto" }
      }
    >
      {/* The figure is pinned left-to-right (m3.md 7-2a fallback, see PlotBox). The centre value below is centred, so
          it keeps the root direction like the legend. */}
      {props.children(centre !== undefined ? centreId : undefined)}
      {centre !== undefined && (
        <div
          id={centreId}
          data-distill-chart-center=""
          className="ds:pointer-events-none ds:absolute ds:inset-0 ds:flex ds:flex-col ds:items-center ds:justify-center ds:text-center"
        >
          {/* With a label, the label says what the number is; without one, the number is named for a screen reader. */}
          {centre.label === undefined && (
            <span className="ds:sr-only">{props.centerValueName}</span>
          )}
          <span className="ds:text-xl ds:font-semibold ds:text-(color:--ds-card-fg)">
            {centre.value}
          </span>
          {centre.label !== undefined && (
            <span className="ds:text-xs ds:text-muted-fg">{centre.label}</span>
          )}
        </div>
      )}
    </div>
  );
}
