import type { KpiItem } from "@8sk-tty/distill-schema";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { useBlockHeadingLevel } from "../../containers/section-heading.ts";
import type { Messages } from "../../internal/contracts.ts";
import { useBlockEnvironment } from "../../renderer/environment.ts";
import type { BlockComponentProps, Formatters, SettleStatus } from "../../types.ts";
import { Bdi } from "../../ui/bdi.tsx";
import { useBlockDiagnostic } from "../diagnostic-path.ts";
import { presentText } from "../present-text.ts";
import {
  ACHIEVEMENT_FORMAT,
  achievementFill,
  comparisonDirection,
  hasTruncatedComparisons,
  MAX_COMPARISONS,
  pickComparisons,
  SENTIMENT_TEXT_CLASS,
  SPARKLINE_HEIGHT,
  SPARKLINE_WIDTH,
  sparklinePath,
} from "./logic.ts";
import { useBlockClick } from "../../renderer/block-click.ts";
import { ACTIVATABLE, activation, type Activation } from "../../ui/activation.ts";
import { HeaderSlot, useCustomHeader, SettledEmpty } from "../../ui/block-slots.tsx";

interface KpiGridProps {
  items: KpiItem[];
}

const ARROW = { up: "▲", down: "▼" } as const;

/** The trend line: a polyline of the series in the first series colour; no numbers, no axes. */
function Sparkline({ values }: { values: readonly (number | null)[] }) {
  const d = sparklinePath(values);
  if (d === "") return null;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-distill-sparkline
      viewBox={`0 0 ${SPARKLINE_WIDTH} ${SPARKLINE_HEIGHT}`}
      preserveAspectRatio="none"
      className="ds:mt-1.5 ds:block ds:h-6 ds:w-full ds:fill-none ds:stroke-(color:--ds-series-1)"
    >
      <path
        d={d}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function KpiCard({
  item,
  format,
  messages,
  activate,
}: {
  item: KpiItem;
  format: Formatters;
  messages: Messages;
  /** `onBlockClick`: the item is focusable and answers a click and Enter. */
  activate?: Activation | undefined;
}) {
  const comparisons = pickComparisons(item);
  const target = item.target;
  return (
    <li
      {...activate}
      className={`ds:min-w-0 ds:break-inside-avoid ds:rounded-lg ds:border ds:border-solid ds:border-border ds:px-[calc(var(--ds-card-padding)*0.75)] ds:py-[calc(var(--ds-card-padding)*0.625)] ${activate ? ACTIVATABLE : ""}`.trimEnd()}
    >
      <span className="ds:block ds:text-xs ds:text-muted-fg ds:wrap-anywhere">{item.label}</span>
      <span className="ds:block ds:text-(length:--ds-kpi-value-size) ds:leading-tight ds:font-semibold ds:[font-variant-numeric:tabular-nums] ds:wrap-anywhere">
        <Bdi>{format.number(item.value, item.format)}</Bdi>
      </span>
      {comparisons.map((picked, i) => {
        const direction = comparisonDirection(picked.comparison.value);
        return (
          <span
            key={i}
            data-sentiment={picked.sentiment}
            className={`ds:mt-0.5 ds:flex ds:flex-wrap ds:items-baseline ds:gap-x-1.5 ds:text-xs ds:font-semibold ds:[font-variant-numeric:tabular-nums] ${SENTIMENT_TEXT_CLASS[picked.sentiment]}`}
          >
            {picked.comparison.label !== undefined && (
              <span dir="auto" className="ds:font-normal ds:text-muted-fg">
                {picked.comparison.label}
              </span>
            )}
            <span>
              {/* The arrow shows the direction of the change; the colour shows the sentiment. The number carries its own sign. */}
              {direction !== "flat" && (
                <>
                  <span aria-hidden="true" className="ds:me-0.5 ds:text-[0.8em]">
                    {ARROW[direction]}
                  </span>
                  <span className="ds:sr-only">
                    {direction === "up" ? messages.kpiIncrease : messages.kpiDecrease}
                  </span>
                </>
              )}
              <Bdi>{format.number(picked.comparison.value, picked.format)}</Bdi>
            </span>
          </span>
        );
      })}
      {target !== undefined && (
        <span className="ds:mt-1 ds:flex ds:flex-wrap ds:items-baseline ds:gap-x-1.5 ds:text-xs ds:text-muted-fg ds:[font-variant-numeric:tabular-nums]">
          <span dir="auto">{target.label ?? messages.kpiTarget}</span>
          <Bdi>{format.number(target.value, target.format ?? item.format)}</Bdi>
          {target.achievement !== undefined && (
            <span className="ds:ms-auto">
              {messages.kpiAchievement}{" "}
              <Bdi>{format.number(target.achievement, ACHIEVEMENT_FORMAT)}</Bdi>
            </span>
          )}
        </span>
      )}
      {target?.achievement !== undefined && (
        <span
          aria-hidden="true"
          className="ds:mt-1 ds:block ds:h-1.5 ds:overflow-hidden ds:rounded-full ds:bg-(--ds-muted)"
        >
          <span
            data-distill-achievement-bar
            aria-hidden="true"
            style={{
              inlineSize: `${Math.round(achievementFill(target.achievement) * 1000) / 10}%`,
            }}
            className="ds:block ds:h-full ds:rounded-full ds:bg-(--ds-series-1)"
          />
        </span>
      )}
      {item.sparkline !== undefined && <Sparkline values={item.sparkline.values} />}
    </li>
  );
}

function widthKey(width: ReturnType<typeof useBlockEnvironment>["width"]): string {
  return width.kind === "grid" ? `grid:${width.span}` : `flow:${width.width}`;
}

/**
 * The shared Card without its frame: the KPI items have their own border, so an outer border, background
 * and padding would make a double one. Same rules as Card: a title that is empty or only whitespace and
 * an empty description are absent; the section is named by its title when there is one (aria-labelledby; aria-label with a header slot).
 */
function Frameless({
  title,
  description,
  children,
}: {
  title: string | undefined;
  description: string | undefined;
  children: ReactNode;
}) {
  const titleId = useId();
  const Heading = `h${useBlockHeadingLevel()}` as const;
  const hasTitle = title !== undefined && title.trim() !== "";
  const hasDescription = description !== undefined && description.trim() !== "";
  const customHeader = useCustomHeader();
  return (
    <section
      aria-labelledby={hasTitle && !customHeader ? titleId : undefined}
      aria-label={hasTitle && customHeader ? title : undefined}
      data-ds-card=""
      className="ds:flex ds:min-w-0 ds:flex-col ds:gap-[calc(var(--ds-space-unit)*3)]"
    >
      {(hasTitle || hasDescription) && (
        <HeaderSlot>
          <header data-ds-block-title="" className="ds:flex ds:flex-col ds:gap-1">
            {hasTitle && (
              <Heading
                id={titleId}
                className="ds:m-0 ds:text-(length:--ds-h4-size) ds:leading-[var(--ds-heading-line-height,1.375)] ds:font-semibold"
              >
                {title}
              </Heading>
            )}
            {hasDescription && (
              <p className="ds:m-0 ds:text-sm ds:text-(color:--ds-muted-fg)">{description}</p>
            )}
          </header>
        </HeaderSlot>
      )}
      {children}
    </section>
  );
}

export function KpiGrid({
  block,
  mode,
  target,
  tier,
  format,
  reportSettled,
}: BlockComponentProps<KpiGridProps>) {
  const { width, messages } = useBlockEnvironment();
  const items = block.props.items;
  const click = useBlockClick();
  const status: SettleStatus = items.length === 0 ? "empty" : "success";

  // Settlement: after commit, once per input change (never during render: R2 / StrictMode).
  const latest = useRef(reportSettled);
  useEffect(() => {
    latest.current = reportSettled;
  });
  const wKey = widthKey(width);
  useEffect(() => {
    latest.current(status);
  }, [status, items, mode, target, tier, wKey]);

  // One diagnostic per item whose comparisons were cut (reported after commit, never while rendering).
  const diagnose = useBlockDiagnostic(block.id);
  useEffect(() => {
    items.forEach((item, index) => {
      if (!hasTruncatedComparisons(item)) return;
      diagnose({
        code: "kpi_comparisons_truncated",
        field: ["props", "items", index, "comparisons"],
        message: `kpi_grid "${block.id}": item ${index} has ${item.comparisons?.length} comparisons; only the first ${MAX_COMPARISONS} are shown`,
      });
    });
  }, [items, diagnose, block.id]);

  // Narrow box → 2 columns; otherwise as many columns as fit. Classes are literal for the scanner.
  const columns =
    tier === "narrow" ? "ds:grid-cols-2" : "ds:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]";
  // The root carries the page-break rule for the whole block (title included). With no items the
  // title and description stay and the "empty" message follows them.
  return (
    <div className="ds:break-inside-avoid">
      <Frameless title={block.title} description={presentText(block.description)}>
        {items.length === 0 ? (
          <SettledEmpty status={status} className="ds:m-0 ds:text-sm ds:text-muted-fg">
            {messages.empty}
          </SettledEmpty>
        ) : (
          <ul
            // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- markup is frozen: `role="list"` keeps list semantics where `list-style: none` removes them (Safari / VoiceOver)
            role="list"
            data-distill-settled={status}
            className={`ds:m-0 ds:grid ds:list-none ds:gap-[calc(var(--ds-grid-gap)*0.5)] ds:p-0 ${columns}`}
          >
            {items.map((item, i) => (
              <KpiCard
                key={i}
                item={item}
                format={format}
                messages={messages}
                activate={
                  click &&
                  activation((native) =>
                    click({
                      kind: "kpi_item",
                      blockId: block.id,
                      blockType: "kpi_grid",
                      index: i,
                      native,
                    }),
                  )
                }
              />
            ))}
          </ul>
        )}
      </Frameless>
    </div>
  );
}
