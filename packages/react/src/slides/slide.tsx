// One slide at its own size, 1280×720 (m4.md 3.4): title area, the planned blocks, footer band.
import { highest, lowest } from "./plan/extrema.ts";
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import { useCallback, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { presentText } from "../blocks/present-text.ts";
import type { SlideScope } from "../internal/contracts.ts";
import { BlockFrame } from "../renderer/block-frame.tsx";
import { useBlockNotes } from "../renderer/block-notes.tsx";
import { useRenderContext } from "../renderer/context.ts";
import { SlideScopeContext, SlideWidthContext } from "../renderer/slide-scope.ts";
import { useSlidesDeck } from "./context.ts";
import { SlideHeading } from "./heading.tsx";
import {
  BLOCK_TITLE_PX,
  CARD_CHROME_PX,
  CHART_HEIGHT_PX,
  CONTENT_WIDTH_PX,
  GAP_PX,
  SWITCH_CONTROL_PX,
  TITLE_AREA_PX,
} from "./plan/constants.ts";
import { REPEAT_COLUMNS } from "./plan/rows.ts";
import { withoutReplica } from "../renderer/replica.tsx";
import type { Frame, PlannedItem, PlannedSlide, SlidePlan } from "./plan/index.ts";
import { areaHeight } from "./plan/paginate.ts";
import { overflowAfterRender } from "./plan/plan.ts";
import { controlsHeight, footersHeight, ownNotes } from "./plan/rows.ts";
import { useSlidePrintStyle } from "./print/index.tsx";
import { spanFor } from "./span.ts";
import { shareOfWidth } from "./table-width.ts";
import { SwitchControls } from "./switch-control.tsx";
import { slideTitle } from "./titles.ts";
import { useIsomorphicLayoutEffect } from "../layout/tier.ts";

export const SLIDE_WIDTH_PX = 1280;
export const SLIDE_HEIGHT_PX = 720;
const SIDE_PX = 56;
const EDGE_PX = 40;
const BAND_PX = 32;
/**
 * The overflow mark. It is drawn in the footer band and is lower than it: the content area of a
 * marked slide keeps its height, since the plan placed the blocks for it.
 */
const MARK_PX = 24;

/** Slides of a plan whose overflow was reported: a slide is drawn again on every visit. */
const reported = new WeakMap<SlidePlan, Set<number>>();
const NO_SWITCHES: readonly OkBlockNode[] = [];

const chartsIn = (node: BlockNode): OkBlockNode[] => {
  if (node.status !== "ok") return [];
  return node.block.type === "chart" ? [node] : node.children.flatMap(chartsIn);
};

const chartRepeatsIn = (node: BlockNode): OkBlockNode[] => {
  if (node.status !== "ok") return [];
  if (node.block.type !== "repeat") return node.children.flatMap(chartRepeatsIn);
  return node.block.props.template.type === "chart" ? [node] : [];
};

/** What a chart's frame adds around its plot, before it has been read from the DOM. */
const guessedChrome = (node: OkBlockNode): number =>
  // A replica's chart is titled by its value.
  CARD_CHROME_PX +
  (node.block.type === "repeat" || presentText(node.block.title) ? BLOCK_TITLE_PX : 0);

const sized = new Map<string, SlideScope>();

/** One scope for each size of replica chart: the same input gets the same object. */
const replicaScope = (height: number, width: number | undefined): SlideScope => {
  const key = `${height}:${width}`;
  const scope = sized.get(key) ?? { height, ...(width === undefined ? {} : { width }), last: true };
  sized.set(key, scope);
  return scope;
};

const cuts = new Map<number, SlideScope>();

/** One scope for each number of rows a replica table is cut to, as for `replicaScope`. */
const cutScope = (rows: number): SlideScope => {
  const scope = cuts.get(rows) ?? { rows: [0, rows], last: true };
  cuts.set(rows, scope);
  return scope;
};

/** The plot width of a replica: its column of the repeat's grid, without the card. */
export const replicaPlotWidth = (node: OkBlockNode, width: number): number => {
  const columns = (node.block as { props: { columns?: number } }).props.columns ?? REPEAT_COLUMNS;
  return Math.max(1, Math.floor((width - GAP_PX * (columns - 1)) / columns) - CARD_CHROME_PX);
};

/**
 * One planned item. A chart's size is that of its plot, so what the frame adds around the plot is
 * read from the DOM and taken off the planned height: the item's for a chart, the planner's fixed
 * chart height (and what its header slot adds) for a chart inside a container, and for a replica
 * chart of a `repeat` the height of the row the plan put it in, less what its own frame adds.
 */
function Item({
  item,
  onHeight,
}: {
  item: PlannedItem;
  onHeight(item: PlannedItem, height: number): void;
}): ReactNode {
  const { node, table } = item;
  const switches = item.switches ?? NO_SWITCHES;
  const { headers, plan } = useSlidesDeck();
  const { replicaHeights, replicaRows } = plan;
  const body = useRef<HTMLDivElement>(null);
  const charts = useMemo(() => chartsIn(node), [node]);
  const repeats = useMemo(() => chartRepeatsIn(node), [node]);
  // By chart, and by block id for the replica charts, whose frames are made while drawing.
  const [chrome, setChrome] = useState<ReadonlyMap<OkBlockNode | string, number>>(new Map());
  /** The item that was already given a second read for a chart without its plot. */
  const [reread, setReread] = useState<PlannedItem>();
  useIsomorphicLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const read = () => {
      // Layout sizes: the stage is scaled on screen.
      const height = el.offsetHeight;
      const wrong = new Map<OkBlockNode | string, number>();
      let unmounted = false;
      for (const chart of charts) {
        const frame = el.querySelector<HTMLElement>(
          `[data-distill-block="${CSS.escape(chart.block.id)}"]`,
        );
        const plot = frame?.querySelector<HTMLElement>("[data-distill-chart-plot]");
        if (frame && !plot) unmounted = true;
        if (!frame || !plot || plot.offsetHeight === 0) continue;
        const real = frame.offsetHeight - plot.offsetHeight;
        if (real !== (chrome.get(chart) ?? guessedChrome(chart))) wrong.set(chart, real);
      }
      for (const repeat of repeats) {
        const id = CSS.escape(`${(repeat.block as { id: string }).id}#`);
        // Frames of one row are as tall as the tallest, so their readings end at the row's largest.
        for (const frame of el.querySelectorAll<HTMLElement>(`[data-distill-block^="${id}"]`)) {
          const plot = frame.querySelector<HTMLElement>("[data-distill-chart-plot]");
          if (!plot) unmounted = true;
          if (!plot || plot.offsetHeight === 0) continue;
          const replica = frame.getAttribute("data-distill-block")!;
          const real = frame.offsetHeight - plot.offsetHeight;
          if (real !== (chrome.get(replica) ?? guessedChrome(repeat))) wrong.set(replica, real);
        }
      }
      // A chart in a printed container mounts one render after its frame. That render is part of
      // the same flush as this one, so reading once more still comes before the page is printed.
      if (unmounted && reread !== item) return setReread(item);
      // A height drawn with a guessed chrome is not reported: it would look like an overflow.
      if (wrong.size > 0) setChrome(new Map([...chrome, ...wrong]));
      // Nor is the height of an open edit form; closing it resizes the item, which reads it again.
      else if (!el.querySelector("[data-distill-edit-form]")) onHeight(item, height);
    };
    read();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [item, charts, repeats, chrome, reread, onHeight]);

  // The part of a divided table (its rows) or repeat (its replicas) this item draws.
  const part = table ?? item.replicas;
  const start = part?.start;
  const end = part?.end;
  const last = part?.last ?? true;
  const own = item.height - switches.length * SWITCH_CONTROL_PX;
  // The same objects for the same input: the settle tokens read them.
  const scopes = useMemo(() => {
    const made = new Map<BlockNode, SlideScope>();
    if (start !== undefined && end !== undefined) made.set(node, { rows: [start, end], last });
    for (const chart of charts) {
      const whole = chart === node ? own : CHART_HEIGHT_PX + (headers.get(chart.path) ?? 0);
      const height = Math.max(1, whole - (chrome.get(chart) ?? guessedChrome(chart)));
      const width = chart === node ? item.width - CARD_CHROME_PX : undefined;
      made.set(chart, { height, ...(width === undefined ? {} : { width }), last: true });
    }
    return made;
  }, [node, start, end, last, charts, chrome, own, item.width, headers]);
  // The frames of replicas are made while drawing, so they are known here by their path below the
  // repeat's: a chart takes its plot size, a table that does not fit the rows it draws.
  const lookup = useCallback(
    (n: BlockNode): SlideScope | undefined => {
      const scope = scopes.get(n);
      const path = withoutReplica(n.path);
      if (scope || path === n.path || n.status !== "ok") return scope;
      const rows = replicaRows?.get(n.path);
      if (rows !== undefined) return cutScope(rows);
      const repeat = repeats.find((r) => r.path === path);
      if (!repeat) return undefined;
      const whole = replicaHeights?.get(n.path) ?? CHART_HEIGHT_PX;
      const around = chrome.get((n.block as { id: string }).id) ?? guessedChrome(repeat);
      // Inside a container the replica's own cell gives the width.
      const width = repeat === node ? replicaPlotWidth(node, item.width) : undefined;
      return replicaScope(Math.max(1, whole - around), width);
    },
    [scopes, repeats, node, chrome, item.width, replicaHeights, replicaRows],
  );

  const opened = useMemo(
    () => (item.opened ? { node, share: shareOfWidth(item.width) } : undefined),
    [item.opened, item.width, node],
  );

  return (
    <div
      data-distill-slide-item=""
      style={{ position: "absolute", left: item.x, top: item.y, width: item.width }}
    >
      <div ref={body} style={{ display: "flow-root" }}>
        <SlideScopeContext.Provider value={lookup}>
          <SlideWidthContext.Provider value={opened}>
            <SwitchControls switches={switches}>
              <BlockFrame node={node} width={{ kind: "grid", span: spanFor(item.width) }} />
            </SwitchControls>
          </SlideWidthContext.Provider>
        </SlideScopeContext.Provider>
      </div>
    </div>
  );
}

function Notes({ node }: { node: OkBlockNode }): ReactNode {
  return useBlockNotes(node).notes;
}

/** Headings, or container notes, drawn in one box. */
interface Group {
  /** The row the box is drawn above (headings) or below (notes). */
  edge: number;
  frames: Map<OkBlockNode, Frame>;
}

/** The height reserved under an item: its own footers and those of the wrappers ending there. */
const bottomOf = (item: PlannedItem): number => item.y + item.height + item.footerHeight;

/** The footers of an item that are drawn in a box shared with its row. */
const noted = (item: PlannedItem) => {
  const own = ownNotes(item);
  return item.footers.filter((f) => !own.includes(f));
};

/**
 * The boxes of the container and section notes. A wrapper's notes go under the lowest item it ends
 * at: in a two-column slide the wrappers of one column can end above the section around both, whose
 * notes then take the space the plan left for them under that column.
 */
function noteGroups(items: readonly PlannedItem[]): Group[] {
  const ends = new Map<OkBlockNode, PlannedItem>();
  for (const item of items)
    for (const node of noted(item)) {
      const end = ends.get(node);
      if (!end || bottomOf(item) > bottomOf(end)) ends.set(node, item);
    }
  const endOf = (node: OkBlockNode) => bottomOf(ends.get(node)!);
  return [...new Set([...ends.keys()].map(endOf))].flatMap((bottom) =>
    grouped(
      items,
      (i) => noted(i).filter((f) => endOf(f) === bottom),
      (nodes) => nodes.at(-1)!,
      // Wrappers that end lower sit under this box.
      (i) =>
        bottom -
        footersHeight(
          noted(i)
            .filter((f) => endOf(f) > bottom)
            .map((node) => ({ node, x: 0, width: i.frames?.get(node)?.width ?? i.width })),
        ),
      Math.max,
    ),
  );
}

/**
 * A wrapper listed by several items is drawn once, at its own place. Those under the same outermost
 * wrapper stack in one box, so they cannot run into each other.
 */
function grouped(
  items: readonly PlannedItem[],
  pick: (item: PlannedItem) => readonly OkBlockNode[],
  outermost: (nodes: readonly OkBlockNode[]) => OkBlockNode,
  edge: (item: PlannedItem) => number,
  combine: (a: number, b: number) => number,
): Group[] {
  const groups = new Map<OkBlockNode, Group>();
  // The longest list first: the others are parts of it, and it sets the order.
  for (const item of [...items].sort((a, b) => pick(b).length - pick(a).length)) {
    const nodes = pick(item);
    if (nodes.length === 0) continue;
    const key = outermost(nodes);
    const group = groups.get(key) ?? { edge: edge(item), frames: new Map() };
    groups.set(key, group);
    group.edge = combine(group.edge, edge(item));
    for (const node of nodes)
      group.frames.set(node, item.frames?.get(node) ?? { x: item.x, width: item.width });
  }
  return [...groups.values()];
}

/** The box around a group and the place of each wrapper in it. */
function Stack({
  group,
  style,
  children,
}: {
  group: Group;
  style: CSSProperties;
  children(node: OkBlockNode): ReactNode;
}): ReactNode {
  const frames = [...group.frames];
  const left = lowest(frames.map(([, f]) => f.x));
  const right = highest(frames.map(([, f]) => f.x + f.width));
  return (
    <div style={{ position: "absolute", left, width: right - left, ...style }}>
      {frames.map(([node, f]) => (
        <div key={node.path} style={{ marginLeft: f.x - left, width: f.width }}>
          {children(node)}
        </div>
      ))}
    </div>
  );
}

const isSwitch = (node: OkBlockNode) => node.block.type === "switch";

function Content({
  slide,
  height,
  onOverflow,
}: {
  slide: PlannedSlide;
  height: number;
  onOverflow(diagnostics: SlidePlan["diagnostics"]): void;
}): ReactNode {
  const { plan, numbers } = useSlidesDeck();
  const heights = useRef(new Map<PlannedItem, number>());
  const onHeight = useCallback(
    (item: PlannedItem, measured: number) => {
      heights.current.set(item, measured);
      if (!slide.items.every((i) => heights.current.has(i))) return;
      const after = overflowAfterRender(
        { slides: [slide], diagnostics: plan.diagnostics },
        (i) => heights.current.get(i) ?? i.height,
      );
      onOverflow(after);
    },
    [slide, plan, onOverflow],
  );
  const headings = grouped(
    slide.items,
    (i) => i.headings,
    (nodes) => nodes[0]!,
    (i) => i.y - i.headingHeight,
    Math.min,
  );
  // A switch's notes are one item's own unless it was opened; container and section notes are shared.
  const notes = noteGroups(slide.items);
  return (
    <>
      {headings.map((group) => (
        <Stack key={[...group.frames.keys()][0]!.path} group={group} style={{ top: group.edge }}>
          {(node) => <SlideHeading section={node} numbers={numbers} />}
        </Stack>
      ))}
      {slide.items.map((item) => (
        <Item key={(item.switches?.at(-1) ?? item.node).path} item={item} onHeight={onHeight} />
      ))}
      {slide.items.map((item) =>
        ownNotes(item).length > 0 ? (
          <div
            key={"s:" + item.node.path}
            style={{
              position: "absolute",
              left: item.x,
              width: item.width,
              top: item.y + item.height,
            }}
          >
            {ownNotes(item).map((f) => (
              <Notes key={f.path} node={f} />
            ))}
          </div>
        ) : null,
      )}
      {notes.map((group) => (
        // Anchored by its bottom edge: the planned footer height ends there.
        <Stack
          key={"n:" + [...group.frames.keys()][0]!.path}
          group={group}
          style={{ bottom: height - Math.min(height, group.edge) }}
        >
          {(node) => <Notes node={node} />}
        </Stack>
      ))}
    </>
  );
}

/** The header of a cover: the content area of a cover slide starts with it. */
function CoverHeader({ slide }: { slide: PlannedSlide }): ReactNode {
  const { document, formatters } = useRenderContext();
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
      {slide.footers
        ?.filter((f) => !isSwitch(f))
        .map((f) => (
          <Notes key={f.path} node={f} />
        ))}
    </div>
  );
}

/** Slide `index` of the deck around it. */
export function Slide({ index }: { index: number }): ReactNode {
  const { document, messages, report } = useRenderContext();
  const { plan, stale, count, numbers } = useSlidesDeck();
  const slide = plan.slides[index]!;
  // What the plan cuts is marked from the first render; measuring only adds to it.
  const [measured, setMeasured] = useState<PlannedSlide>();
  const marked = measured === slide || slide.items.some((i) => i.clipped);
  const onOverflow = useCallback(
    (diagnostics: SlidePlan["diagnostics"]) => {
      // The new blocks in the old layout: what does not fit there says nothing about the document.
      if (stale) return;
      const done = reported.get(plan) ?? new Set<number>();
      reported.set(plan, done);
      if (!done.has(index) && diagnostics.length > 0) {
        done.add(index);
        // A table cut to fewer rows is in the plan's own diagnostics already.
        for (const d of diagnostics)
          if (!plan.diagnostics.some((p) => p.code === d.code && p.path === d.path)) report(d);
      }
      setMeasured(diagnostics.length > 0 ? slide : undefined);
    },
    [plan, slide, stale, index, report],
  );
  const title = slideTitle(slide, numbers, messages);
  const cover = !slide.titleArea;
  const controls = slide.switches ?? NO_SWITCHES;
  const height = areaHeight(slide.titleArea, controlsHeight(controls));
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
        ...useSlidePrintStyle(),
      }}
    >
      <div style={{ position: "absolute", left: SIDE_PX, top: EDGE_PX, width: CONTENT_WIDTH_PX }}>
        {/* The controls of a switch between sections are above the heading, in its panel. */}
        <SwitchControls switches={controls}>
          <div style={{ position: "relative", height: (cover ? 0 : TITLE_AREA_PX) + height }}>
            {!cover && title !== undefined && (
              <h2
                className="ds:m-0 ds:truncate ds:text-3xl ds:font-bold"
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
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
                left: 0,
                top: cover ? 0 : TITLE_AREA_PX,
                width: CONTENT_WIDTH_PX,
                height,
                overflow: "hidden",
              }}
            >
              {cover && <CoverHeader slide={slide} />}
              <Content slide={slide} height={height} onOverflow={onOverflow} />
            </div>
          </div>
        </SwitchControls>
      </div>
      <div
        className="ds:text-sm ds:text-muted-fg"
        style={{
          position: "absolute",
          left: SIDE_PX,
          bottom: EDGE_PX,
          width: CONTENT_WIDTH_PX,
          height: BAND_PX,
          display: "grid",
          // The mark is never cut: the document title on the left gives up the room for it.
          gridTemplateColumns: marked
            ? "minmax(0, 1fr) auto minmax(max-content, 1fr)"
            : "1fr auto 1fr",
          alignItems: "end",
          columnGap: GAP_PX,
        }}
      >
        <span className="ds:truncate">{document.meta.title}</span>
        <span>{presentText(document.meta.confidentiality)}</span>
        <span style={{ display: "flex", justifyContent: "end", alignItems: "end", gap: GAP_PX }}>
          {marked && (
            <p
              data-distill-slide-overflow=""
              className="ds:m-0 ds:rounded ds:border ds:border-border ds:bg-card ds:px-2 ds:text-fg"
              style={{
                boxSizing: "border-box",
                height: MARK_PX,
                lineHeight: `${MARK_PX - 2}px`,
                whiteSpace: "nowrap",
              }}
            >
              {messages.slideOverflow}
            </p>
          )}
          <span data-distill-slide-page="">
            {index + 1} / {count}
          </span>
        </span>
      </div>
    </div>
  );
}
