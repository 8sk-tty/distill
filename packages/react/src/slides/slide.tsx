// One slide at its own size, 1280×720 (m4.md 3.4): title area, the planned blocks, footer band.
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { presentText } from "../blocks/present-text.ts";
import type { SlideScope } from "../internal/contracts.ts";
import { BlockFrame } from "../renderer/block-frame.tsx";
import { BlockNotes, useBlockNotes } from "../renderer/block-notes.tsx";
import { useRenderContext } from "../renderer/context.ts";
import { SlideScopeContext } from "../renderer/slide-scope.ts";
import { useSlidesDeck } from "./context.ts";
import { SlideHeading } from "./heading.tsx";
import {
  BLOCK_TITLE_PX,
  CARD_CHROME_PX,
  CONTENT_WIDTH_PX,
  GAP_PX,
  TITLE_AREA_PX,
} from "./plan/constants.ts";
import type { PlannedItem, PlannedSlide, SlidePlan } from "./plan/index.ts";
import { areaHeight } from "./plan/paginate.ts";
import { overflowAfterRender } from "./plan/plan.ts";
import { slidePrintStyle } from "./print/index.tsx";
import { spanFor } from "./span.ts";
import { slideTitle } from "./titles.ts";

export const SLIDE_WIDTH_PX = 1280;
export const SLIDE_HEIGHT_PX = 720;
const SIDE_PX = 56;
const EDGE_PX = 40;
const BAND_PX = 32;

/** Slides of a plan whose overflow was reported: a slide is drawn again on every visit. */
const reported = new WeakMap<SlidePlan, Set<number>>();

const isChart = (node: BlockNode): boolean => node.status === "ok" && node.block.type === "chart";

/**
 * One planned item. A chart's size is that of its plot, so what the frame adds around the plot is
 * read from the DOM and taken off the planned height.
 */
function Item({
  item,
  onHeight,
}: {
  item: PlannedItem;
  onHeight(item: PlannedItem, height: number): void;
}): ReactNode {
  const { node, table } = item;
  const body = useRef<HTMLDivElement>(null);
  const chart = isChart(node);
  const [chrome, setChrome] = useState(
    () =>
      CARD_CHROME_PX + (node.status === "ok" && presentText(node.block.title) ? BLOCK_TITLE_PX : 0),
  );
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const read = () => {
      // Layout sizes: the stage is scaled on screen.
      const height = el.offsetHeight;
      const plot = chart ? el.querySelector<HTMLElement>("[data-distill-chart-plot]") : null;
      if (plot && plot.offsetHeight > 0) setChrome(height - plot.offsetHeight);
      onHeight(item, height);
    };
    read();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [item, chart, onHeight]);

  const start = table?.start;
  const end = table?.end;
  const last = table?.last ?? true;
  const height = chart ? Math.max(1, item.height - chrome) : undefined;
  const width = chart ? item.width - CARD_CHROME_PX : undefined;
  // The same object for the same input: the chart's settle token reads it.
  const scope = useMemo<SlideScope | undefined>(() => {
    if (start !== undefined && end !== undefined) return { rows: [start, end], last };
    if (height !== undefined && width !== undefined) return { height, width, last: true };
    return undefined;
  }, [start, end, last, height, width]);
  const lookup = useCallback((n: BlockNode) => (n === node ? scope : undefined), [node, scope]);

  return (
    <div
      data-distill-slide-item=""
      style={{ position: "absolute", left: item.x, top: item.y, width: item.width }}
    >
      <div ref={body} style={{ display: "flow-root" }}>
        <SlideScopeContext.Provider value={lookup}>
          <BlockFrame node={node} width={{ kind: "grid", span: spanFor(item.width) }} />
        </SlideScopeContext.Provider>
      </div>
    </div>
  );
}

function Notes({ node }: { node: OkBlockNode }): ReactNode {
  return useBlockNotes(node).notes;
}

interface Placed {
  node: OkBlockNode;
  left: number;
  right: number;
  /** The row the wrapper is drawn above (headings) or below (notes). */
  edge: number;
}

/** A wrapper listed by several items is drawn once, over all of them. */
function spread(
  items: readonly PlannedItem[],
  pick: (item: PlannedItem) => readonly OkBlockNode[],
  edge: (item: PlannedItem) => number,
  combine: (a: number, b: number) => number,
): Placed[] {
  const placed = new Map<OkBlockNode, Placed>();
  for (const item of items)
    for (const node of pick(item)) {
      const at = placed.get(node);
      if (!at)
        placed.set(node, { node, left: item.x, right: item.x + item.width, edge: edge(item) });
      else {
        at.left = Math.min(at.left, item.x);
        at.right = Math.max(at.right, item.x + item.width);
        at.edge = combine(at.edge, edge(item));
      }
    }
  return [...placed.values()];
}

/** Wrappers that share their bounds stack in one box. */
function stacked(placed: readonly Placed[]): Placed[][] {
  const groups = new Map<string, Placed[]>();
  for (const p of placed) {
    const key = `${p.left}:${p.right}:${p.edge}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  return [...groups.values()];
}

const isSwitch = (node: OkBlockNode) => node.block.type === "switch";

function Content({
  slide,
  height,
  onOverflow,
}: {
  slide: PlannedSlide;
  height: number;
  onOverflow(diagnostics: SlidePlan["diagnostics"], clipped: boolean): void;
}): ReactNode {
  const { plan } = useSlidesDeck();
  const heights = useRef(new Map<PlannedItem, number>());
  const onHeight = useCallback(
    (item: PlannedItem, measured: number) => {
      heights.current.set(item, measured);
      if (!slide.items.every((i) => heights.current.has(i))) return;
      const after = overflowAfterRender(
        { slides: [slide], diagnostics: plan.diagnostics },
        (i) => heights.current.get(i) ?? i.height,
      );
      onOverflow(after, after.length > 0 || slide.items.some((i) => i.overflow));
    },
    [slide, plan, onOverflow],
  );
  const headings = stacked(
    spread(
      slide.items,
      (i) => i.headings,
      (i) => i.y - i.headingHeight,
      Math.min,
    ),
  );
  // A switch's notes are one item's own; container and section notes are shared.
  const notes = stacked(
    spread(
      slide.items,
      (i) => i.footers.filter((f) => !isSwitch(f)),
      (i) => i.y + i.height + i.footerHeight,
      Math.max,
    ),
  );
  return (
    <>
      {headings.map((group) => (
        <div
          key={group[0]!.node.path}
          style={{
            position: "absolute",
            left: group[0]!.left,
            width: group[0]!.right - group[0]!.left,
            top: group[0]!.edge,
          }}
        >
          {group.map((p) => (
            <SlideHeading key={p.node.path} section={p.node} />
          ))}
        </div>
      ))}
      {slide.items.map((item) => (
        <Item key={item.node.path} item={item} onHeight={onHeight} />
      ))}
      {slide.items.map((item) =>
        item.footers.some(isSwitch) ? (
          <div
            key={"s:" + item.node.path}
            style={{
              position: "absolute",
              left: item.x,
              width: item.width,
              top: item.y + item.height,
            }}
          >
            {item.footers.filter(isSwitch).map((f) => (
              <Notes key={f.path} node={f} />
            ))}
          </div>
        ) : null,
      )}
      {notes.map((group) => (
        // Anchored by its bottom edge: the planned footer height ends there.
        <div
          key={"n:" + group[0]!.node.path}
          style={{
            position: "absolute",
            left: group[0]!.left,
            width: group[0]!.right - group[0]!.left,
            bottom: height - Math.min(height, group[0]!.edge),
          }}
        >
          {group.map((p) => (
            <Notes key={p.node.path} node={p.node} />
          ))}
        </div>
      ))}
    </>
  );
}

/** The header of a cover: the content area of a cover slide starts with it. */
function CoverHeader({ slide }: { slide: PlannedSlide }): ReactNode {
  const { document, formatters, messages } = useRenderContext();
  const { meta } = document;
  const { period, author, subtitle, confidentiality } = meta;
  const section = slide.section;
  const lines = [
    presentText(subtitle),
    period && `${formatters.date(period.from)} – ${formatters.date(period.to)}`,
    presentText(author),
    presentText(confidentiality),
  ].filter((line): line is string => Boolean(line));
  const bare = slide.items.length === 0;
  return (
    <div
      className="ds:text-center"
      style={{
        position: "absolute",
        left: 0,
        width: CONTENT_WIDTH_PX,
        top: bare ? "50%" : 0,
        transform: bare ? "translateY(-50%)" : undefined,
      }}
    >
      <h2 className="ds:m-0 ds:text-5xl ds:leading-tight ds:font-bold">
        {presentText(section?.block.title) ?? meta.title}
      </h2>
      {lines.map((line) => (
        <p key={line} className="ds:m-0 ds:text-xl ds:leading-8 ds:text-muted-fg">
          {line}
        </p>
      ))}
      {bare && section && (
        <BlockNotes
          source={presentText(section.block.source)}
          footnote={presentText(section.block.footnote)}
          messages={messages}
        />
      )}
    </div>
  );
}

/** Slide `index` of the deck around it. */
export function Slide({ index }: { index: number }): ReactNode {
  const { document, messages, report, target, presenting } = useRenderContext();
  const { plan, count, numbers } = useSlidesDeck();
  const slide = plan.slides[index]!;
  const [clipped, setClipped] = useState(false);
  const onOverflow = useCallback(
    (diagnostics: SlidePlan["diagnostics"], now: boolean) => {
      const done = reported.get(plan) ?? new Set<number>();
      reported.set(plan, done);
      if (!done.has(index) && diagnostics.length > 0) {
        done.add(index);
        for (const d of diagnostics) report(d);
      }
      setClipped(now);
    },
    [plan, index, report],
  );
  const title = slideTitle(slide, numbers, messages);
  const cover = !slide.titleArea;
  const height = areaHeight(slide.titleArea);
  return (
    <div
      data-distill-slide={index}
      data-distill-slide-title={title ?? ""}
      className="ds:bg-bg ds:text-fg"
      style={{
        position: "relative",
        width: SLIDE_WIDTH_PX,
        height: SLIDE_HEIGHT_PX,
        overflow: "hidden",
        ...slidePrintStyle(index),
      }}
    >
      {!cover && title !== undefined && (
        <h2
          className="ds:m-0 ds:truncate ds:text-3xl ds:font-bold"
          style={{
            position: "absolute",
            left: SIDE_PX,
            top: EDGE_PX,
            width: CONTENT_WIDTH_PX,
            lineHeight: `${TITLE_AREA_PX - GAP_PX}px`,
          }}
        >
          {title}
        </h2>
      )}
      <div
        style={{
          position: "absolute",
          left: SIDE_PX,
          top: EDGE_PX + (cover ? 0 : TITLE_AREA_PX),
          width: CONTENT_WIDTH_PX,
          height,
          overflow: "hidden",
        }}
      >
        {cover && <CoverHeader slide={slide} />}
        <Content slide={slide} height={height} onOverflow={onOverflow} />
      </div>
      {clipped && target === "screen" && !presenting && (
        <p
          data-distill-slide-overflow=""
          className="ds:m-0 ds:rounded ds:border ds:border-border ds:bg-card ds:px-2 ds:text-sm"
          style={{ position: "absolute", right: SIDE_PX, bottom: EDGE_PX + BAND_PX }}
        >
          {messages.slideOverflow}
        </p>
      )}
      <div
        className="ds:text-sm ds:text-muted-fg"
        style={{
          position: "absolute",
          left: SIDE_PX,
          bottom: EDGE_PX,
          width: CONTENT_WIDTH_PX,
          height: BAND_PX,
          display: "grid",
          gridTemplateColumns: "1fr auto 1fr",
          alignItems: "end",
          columnGap: GAP_PX,
        }}
      >
        <span className="ds:truncate">{document.meta.title}</span>
        <span>{presentText(document.meta.confidentiality)}</span>
        <span data-distill-slide-page="" className="ds:text-end">
          {index + 1} / {count}
        </span>
      </div>
    </div>
  );
}
