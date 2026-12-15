// The HTML legend above / below the figure (m3.md 3.10). On screen every entry is a toggle button that
// switches its series (or pie slice) off and on; in print it is plain text and a switched-off entry carries
// the hidden mark. Split out of `index.tsx` (M3 T3a).
import type { ReactElement } from "react";
import { interpolate } from "../../i18n/index.ts";
import type { Messages } from "../../i18n/messages-type.ts";

export interface LegendItem {
  /** React key. */
  key: string;
  /**
   * The name stored in `hiddenSeries`: a series field, or for pie / donut the slice key (`PieSlice.key`): the category
   * as a string, with "#<row index>" appended to a category that repeats, so a duplicate is toggled on its own.
   */
  name: string;
  label: string;
  /**
   * Text after the label (pie / donut: the share from `percentField`, so print, which has no tooltip, shows it too).
   * It is part of the toggle button's name.
   */
  detail?: string | undefined;
  /** CSS colour of the swatch. */
  color: string;
  hidden: boolean;
}

const ITEM = "ds:inline-flex ds:items-center ds:gap-1.5";
const BUTTON =
  "ds:m-0 ds:inline-flex ds:min-h-[44px] ds:min-w-[44px] ds:cursor-pointer ds:items-center ds:gap-1.5 ds:rounded-(--ds-radius) ds:border-0 ds:bg-transparent ds:px-2 ds:text-sm ds:text-muted-fg ds:[font:inherit] ds:hover:bg-(--ds-muted) ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)";

function Swatch({ color, hidden }: { color: string; hidden: boolean }): ReactElement {
  // A switched-off entry shows a hollow swatch, so the state is not carried by colour alone.
  return (
    <span
      aria-hidden="true"
      style={{
        width: 10,
        height: 10,
        borderRadius: 2,
        flex: "none",
        background: hidden ? "transparent" : color,
        boxShadow: hidden ? `inset 0 0 0 1.5px ${color}` : undefined,
      }}
    />
  );
}

// A switched-off name is struck through. Only the print legend is also faded: on screen the text must keep its
// contrast (WCAG 1.4.3), the strike-through, the hollow swatch and aria-pressed carry the state there.
const hiddenOnScreen = { textDecoration: "line-through" } as const;
const hiddenInPrint = { textDecoration: "line-through", opacity: 0.65 } as const;

/**
 * `onToggle` set: one toggle button per entry (`aria-pressed` is true while the entry is shown).
 * `onToggle` absent (print): plain text; a hidden entry is faded and followed by `seriesHidden` in its own element.
 */
export function ChartLegend(props: {
  items: readonly LegendItem[];
  messages: Messages;
  onToggle?: ((name: string) => void) | undefined;
}): ReactElement {
  const { items, messages, onToggle } = props;
  return (
    <ul
      aria-label={messages.legendLabel}
      data-distill-chart-legend=""
      className="ds:m-0 ds:flex ds:list-none ds:flex-wrap ds:gap-x-2 ds:gap-y-1 ds:p-0 ds:text-sm ds:text-muted-fg"
    >
      {items.map((item) =>
        onToggle === undefined ? (
          <li key={item.key} className={ITEM} data-distill-legend-entry="">
            <Swatch color={item.color} hidden={item.hidden} />
            <span style={item.hidden ? hiddenInPrint : undefined}>{item.label}</span>
            {item.detail !== undefined && (
              <span data-distill-legend-detail="" style={item.hidden ? hiddenInPrint : undefined}>
                {item.detail}
              </span>
            )}
            {item.hidden && <span data-distill-legend-hidden="">{messages.seriesHidden}</span>}
          </li>
        ) : (
          <li key={item.key} className="ds:inline-flex">
            <button
              type="button"
              data-distill-legend-item=""
              aria-pressed={!item.hidden}
              aria-label={interpolate(messages.legendToggle, {
                name: item.detail === undefined ? item.label : `${item.label} ${item.detail}`,
              })}
              className={BUTTON}
              onClick={() => onToggle(item.name)}
            >
              <Swatch color={item.color} hidden={item.hidden} />
              <span style={item.hidden ? hiddenOnScreen : undefined}>{item.label}</span>
              {item.detail !== undefined && (
                <span
                  data-distill-legend-detail=""
                  style={item.hidden ? hiddenOnScreen : undefined}
                >
                  {item.detail}
                </span>
              )}
            </button>
          </li>
        ),
      )}
    </ul>
  );
}
