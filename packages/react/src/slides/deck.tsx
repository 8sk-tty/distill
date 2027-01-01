// The body of mode="slides": fetch the tables, plan, then draw the current slide (screen) or all of
// them (print).
import type { MeasureReplica } from "./plan/index.ts";
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import { replicaState } from "@8sk-tty/distill-schema/internal";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { isBareRepeat } from "./bare-repeat.ts";
import { useChartSupports } from "../blocks/chart/registry.ts";
import { presentText } from "../blocks/present-text.ts";
import { sectionNumbers } from "../containers/section-numbering.ts";
import { useIsomorphicLayoutEffect } from "../layout/tier.ts";
import { CHART_DRAWING } from "../blocks/chart/recharts-lazy.ts";
import { type SharedHold, useStandIn } from "../ready/index.tsx";
import { RenderContext, useRenderContext } from "../renderer/context.ts";
import { useUrlCuts } from "../data/index.tsx";
import { mergedCuts, noticesByBlock, parsedCuts } from "../renderer/dataset-notices.ts";
import { DocumentNotice, hasDocumentNotices } from "../renderer/document-notices.tsx";
import { datasetUnavailable, UrlAccessContext } from "../renderer/dataset-unavailable.ts";
import { nodeFallback } from "../renderer/diagnostics.ts";
import { detectMissingResolver } from "../renderer/request.ts";
import type { RenderContextValue } from "../internal/contracts.ts";
import { useInternals } from "../renderer/internals.ts";
import { SlotsContext } from "../renderer/slots.tsx";
import { currentSlide, SlidesControllerContext } from "../renderer/slides-controller.ts";
import { Skeleton } from "../ui/skeleton.tsx";
import type { Deadline } from "./deadline.ts";
import { SlidesDeckContext, type SlidesDeckValue } from "./context.ts";
import { applyLate, newKept } from "./late.ts";
import { holdsCustom, MeasureStage, type MeasureRequest } from "./measure.tsx";
import { PrepareChartColors } from "./prepare-chart-colors.tsx";
import { clampSlide, planSlides, rebase, type SlidePlan } from "./plan/index.ts";
import { hiddenPaths, shownTree } from "./plan/shown.ts";
import { SlideNoticesPage, SlidePrintPage, SlidesPrintMount } from "./print/index.tsx";
import { Scaled } from "./scaled.tsx";
import { followTarget, type LateFollow } from "./follow-slide.ts";
import { Slide } from "./slide.tsx";
import { forgetUsedControl, usedControl } from "./switch-control.tsx";
import { scopeOf } from "./ui/focus-scope.ts";
import { SlidesUi } from "./ui/index.tsx";
import { useSlideTables } from "./use-tables.ts";
import { LateWatchers } from "./watch.tsx";

/**
 * false plans from computed heights only, with no measuring stage. Kept as a switch because the
 * verdict of the measuring spike (S5) is provisional.
 */
const MEASURE_HEIGHTS = true as boolean;
/**
 * A measured height can change the layout and ask for new widths; past this many passes, and one more
 * for each level of blocks, computed heights stand. A row is opened one level at a time, and each
 * side-by-side level can cost a pass.
 */
const BASE_PASSES = 5;
/**
 * Passes made while `maxSlides` cuts the plan have a count of their own: blocks past the cut are asked
 * for only once those before it are measured, and each pass reaches further by how much lower they are
 * than computed.
 */
const CUT_PASSES = 25;
/** The most of both together: React allows 50 updates in a row, and a deep deck may take 37 uncut. */
const MOST_PASSES = 40;
/** Whether heights may be measured once more after so many passes, uncut and cut. */
export const mayMeasure = (passes: number, cutPasses: number, depth: number): boolean =>
  passes < BASE_PASSES + depth && cutPasses < CUT_PASSES && passes + cutPasses < MOST_PASSES;
const depthOf = (node: BlockNode): number =>
  node.status === "ok" ? 1 + node.children.reduce((most, c) => Math.max(most, depthOf(c)), 0) : 1;

/** 0 until the fonts are loaded; counts up when more of them arrive. */
function useFontsEpoch(): number {
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    const fonts = typeof document === "undefined" ? undefined : document.fonts;
    let live = true;
    // Without the font API there is nothing to wait for.
    void Promise.resolve(fonts?.ready).then(() => {
      if (live) setEpoch((n) => n || 1);
    });
    const more = () => setEpoch((n) => n + 1);
    fonts?.addEventListener?.("loadingdone", more);
    return () => {
      live = false;
      fonts?.removeEventListener?.("loadingdone", more);
    };
  }, []);
  return epoch;
}

type Datasets = ReturnType<typeof useRenderContext>["document"]["datasets"];

/**
 * A measured block must not fetch: no resolver data, no url or `paging: "none"` data but that of `fetched` (the datasets
 * whose rows the deck already has, which the store does not ask for again), no images.
 */
export function measurable(
  node: BlockNode,
  datasets: Datasets,
  fetched?: { has(dataset: string): boolean },
): boolean {
  if (node.status !== "ok") return true;
  const { block } = node;
  if (block.type === "image") return false;
  if ("dataset" in block && typeof block.dataset === "string") {
    const entry = datasets[block.dataset];
    if (entry?.status === "ok" && entry.dataset.type !== "inline" && !fetched?.has(block.dataset))
      return false;
  }
  return node.children.every((child) => measurable(child, datasets, fetched));
}

/** The parts of the state the blocks of a subtree read. */
export function stateRead(node: BlockNode, state: RenderContextValue["state"]): unknown[] {
  if (node.status !== "ok") return [];
  const { id } = node.block;
  return [
    node.path,
    "dataset" in node.block ? state.filters : undefined,
    id === undefined
      ? undefined
      : [state.switch[id], state.sort[id], state.hiddenSeries?.[id], state.repeat?.[id]],
    ...node.children.map((child) => stateRead(child, state)),
  ];
}

/** What a custom block's height depends on, at any width. */
function blockReads(
  node: BlockNode,
  version: number | string,
  fonts: number,
  state: RenderContextValue["state"],
): string {
  return JSON.stringify([node.path, version, fonts, ...stateRead(node, state)]);
}

interface Sizes {
  inputs: object;
  values: ReadonlyMap<string, number>;
  /** The keys of `values` read before their custom blocks had settled. */
  late: ReadonlySet<string>;
  passes: number;
  /** Those made while the plan was cut (`CUT_PASSES`); not in `passes`. */
  cutPasses: number;
}

const NO_SIZES: ReadonlyMap<string, number> = new Map();

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((value) => b.has(value));

/** The focused element, if it is in the deck. */
function focusIn(deck: Element | null): Element | undefined {
  const focused = deck && scopeOf(deck).activeElement;
  return focused && deck.contains(focused) ? focused : undefined;
}

/** The block a plan made for late heights kept the reader with, on its slide at `at`. */
interface KeptWith extends Pick<LateFollow, "path" | "start"> {
  plan: SlidePlan;
  at: number;
}

/**
 * The first block of the slide at `at`, to be found again in the plan made under `key`. A reader still
 * where the last late heights took them stays with the block of then: it need not be first any more.
 */
function anchorOn(
  plan: SlidePlan | undefined,
  at: number,
  asked: number,
  key: string,
  epoch: number,
  kept: KeptWith | undefined,
): (LateFollow & { key: string; epoch: number }) | undefined {
  if (kept && kept.plan === plan && kept.at === at)
    return { path: kept.path, start: kept.start, asked, key, epoch };
  const item = plan?.slides[at]?.items[0];
  return (
    item && {
      path: item.node.path,
      start: (item.table ?? item.replicas)?.start,
      asked,
      key,
      epoch,
    }
  );
}

/** `hold` keeps `onReady` back until the slides are planned, and `deadline` bounds the measuring (renderer/slides-view.tsx). */
export function SlidesDeck({
  deadline,
  hold,
}: {
  deadline: Deadline;
  hold: SharedHold;
}): ReactNode {
  const outer = useRenderContext();
  // The deck and all it draws see the document without the blocks `when` hides (m5.md 3.2), so tables,
  // plan, numbers and notes agree. With the root hidden there is no tree to narrow to: nothing is requested, planned or drawn.
  const visibleRoot = shownTree(outer.document.root, outer.state.filters);
  const hidden = hiddenPaths(outer.document.root, outer.state.filters);
  const narrowed = useMemo(
    () =>
      visibleRoot === undefined || visibleRoot === outer.document.root
        ? outer.document
        : { ...outer.document, root: visibleRoot },
    [outer.document, visibleRoot],
  );
  const ctx = useMemo(
    () => (narrowed === outer.document ? outer : { ...outer, document: narrowed }),
    [outer, narrowed],
  );
  const internals = useInternals();
  const controller = useContext(SlidesControllerContext);
  // The same object while its components are the same (the renderer memoizes it by them).
  const slots = useContext(SlotsContext);
  const { document, mode, state, messages, target, tier, csvExport, report } = ctx;
  const { documentVersion, provisionalEdits } = internals;
  const { settled, facts, unread, rows } = useSlideTables(ctx, internals, visibleRoot);
  const supports = useChartSupports();
  const urlAccess = useContext(UrlAccessContext);
  const fonts = useFontsEpoch();
  // What the limits cut from the `url` and `paging: "none"` datasets so far: their notices take room on the slides.
  const fetchedCuts = useUrlCuts(Object.keys(document.datasets));

  const notices = useMemo(
    () => noticesByBlock(mergedCuts(parsedCuts(document), fetchedCuts), messages, ctx.formatters),
    [document, fetchedCuts, messages, ctx.formatters],
  );
  /** The notices drawn in `node`, which take room in its measured height. */
  const noticesIn = (node: BlockNode): string[] =>
    node.status === "ok"
      ? [
          ...notices(node.block, node.block.type === "repeat"),
          ...(node.children ?? []).flatMap(noticesIn),
        ]
      : [];

  // Counts up when a late block turns out to have another height than the one planned with.
  const [lateRevision, setLateRevision] = useState(0);
  const [, setWatched] = useState(0);

  // What a plan depends on. Not target, tier or width: a resize and Ctrl+P keep the plan.
  const key = JSON.stringify([
    documentVersion,
    mode,
    state.switch,
    state.filters,
    state.sort,
    state.hiddenSeries,
    state.repeat,
    csvExport,
    fonts,
    fetchedCuts,
    // The replica titles are formatted with it; `messages` is one object for every locale but `ja`.
    ctx.formatters.locale,
    [...facts],
    // The `url` and `paging: "none"` rows that have arrived, for the replicas; they do not change once they are here.
    [...rows].map(([id, all]) => [id, all.length]),
    // What decides whether a chart or table is a bare fallback.
    [...internals.resolverKeys],
    [...internals.cursorResolverKeys],
    [...internals.rowsResolverKeys],
    urlAccess,
    internals.maxSlides,
    // They change the room an insight's first line keeps for its claim badge.
    ctx.showClaimWarnings,
    ctx.onBlockEdit !== undefined,
  ]);
  // oxlint-disable-next-line react/exhaustive-deps -- a token whose identity changes with these
  const inputs = useMemo(() => ({}), [key, messages, provisionalEdits, slots, lateRevision]);
  const ready = fonts > 0 && settled;

  const [sizes, setSizes] = useState<Sizes>({
    inputs,
    values: NO_SIZES,
    late: new Set(),
    passes: 0,
    cutPasses: 0,
  });
  const [stored, setStored] = useState<{
    inputs: object;
    version: number;
    /** What `when` hid when this plan was made. */
    hidden: ReadonlySet<string>;
    plan: SlidePlan;
    /** By node path: how much a `blockHeader` slot added to the height of a chart or table. */
    headers: ReadonlyMap<string, number>;
    /** The tables that had not loaded when this plan was made. */
    unread: ReadonlySet<string>;
    /** The custom blocks this plan read before they had settled. */
    late: readonly MeasureRequest[];
    key: string;
    fetchedCuts: string;
  }>();
  const current = sizes.inputs === inputs ? sizes : undefined;
  /** What the reader was on when late heights asked for a new plan, until that plan is drawn. */
  const lateAnchor = useRef<LateFollow & { key: string; epoch: number }>(undefined);
  const keptWith = useRef<KeptWith>(undefined);
  const root = useRef<HTMLDivElement>(null);
  /**
   * What had the focus in the deck when a new plan, which can take its element away, was drawn (late
   * heights, new table rows, another document, other blocks hidden). Until its slide is shown.
   */
  const held = useRef<{ element: Element; until?: number }>(undefined);
  const asked = controller?.slide ?? currentSlide(state.slide);
  /** What `when` hid, what was cut and the slide asked for, as last drawn. */
  const seen = useRef({ hidden, asked, fetchedCuts });
  // Read while the blocks a filter just hid are still in the DOM.
  if (!sameSet(seen.current.hidden, hidden)) {
    const focused = focusIn(root.current);
    if (focused) held.current = { element: focused };
  }

  // A custom block is not asked again (it may call the host) while nothing it reads has changed.
  const kept = useRef(newKept(0, messages, provisionalEdits, undefined, slots));
  if (
    kept.current.messages !== messages ||
    kept.current.provisionalEdits !== provisionalEdits ||
    kept.current.slots !== slots
  )
    kept.current = newKept(
      kept.current.epoch + 1,
      messages,
      provisionalEdits,
      kept.current.knownLate,
      slots,
    );

  /**
   * What a custom block's height is kept and watched under; `replica`: what it is a replica of, whose
   * path stays when another value takes its place, and whose state is in `state.repeat`, not under the
   * id of `node`. With the room of a claim badge, for an insight in the same container.
   */
  const keepKey = (node: BlockNode, width: number, replica?: MeasureReplica): string =>
    `${width}:${JSON.stringify(noticesIn(node))}:${ctx.showClaimWarnings}:${ctx.onBlockEdit !== undefined}:${blockReads(node, documentVersion, fonts, state)}${
      replica
        ? JSON.stringify([
            replica.replica.value,
            ctx.formatters.locale,
            replicaState(state.repeat, replica.replica),
          ])
        : ""
    }`;

  const draft = useMemo(() => {
    if (!ready || stored?.inputs === inputs) return undefined;
    const values = current?.values ?? NO_SIZES;
    const missing = new Map<string, MeasureRequest>();
    const measuring =
      MEASURE_HEIGHTS &&
      mayMeasure(current?.passes ?? 0, current?.cutPasses ?? 0, depthOf(document.root));
    const late = new Map<string, MeasureRequest>();
    const read = (
      kind: MeasureRequest["kind"],
      node: BlockNode,
      width: number,
      replica?: MeasureReplica,
    ) => {
      const id = `${kind}:${node.path}:${width}`;
      const block =
        kind === "block" && holdsCustom(node) ? `${documentVersion}:${node.path}` : undefined;
      const keepAs = block === undefined ? undefined : keepKey(node, width, replica);
      const { values: final, provisional, knownLate } = kept.current;
      let value = keepAs === undefined ? undefined : final.get(keepAs);
      if (value === undefined) {
        value = values.get(id);
        if (keepAs !== undefined) {
          if (value === undefined) value = provisional.get(keepAs);
          // A height read too early is used, and watched until the block settles.
          else if (current!.late.has(id)) {
            provisional.set(keepAs, value);
            knownLate.set(keepAs, block!);
          } else final.set(keepAs, value);
          if (provisional.has(keepAs))
            late.set(keepAs, { key: keepAs, kind, node, width, replica });
        }
      }
      if (value === undefined) {
        const noWait = block !== undefined && [...knownLate.values()].includes(block);
        if (measuring) missing.set(id, { key: id, kind, node, width, noWait, replica });
        return undefined;
      }
      return Number.isNaN(value) ? undefined : value;
    };
    const headers = new Map<string, number>();
    // The fallbacks that `CheckedFrame` draws with no card, and so with no header.
    const bare = (node: OkBlockNode) =>
      nodeFallback(document, node, ctx.registry.custom, supports) !== undefined ||
      detectMissingResolver(
        document,
        node.block,
        internals.resolverKeys,
        internals.cursorResolverKeys,
        internals.rowsResolverKeys,
      ) !== undefined ||
      datasetUnavailable({ document, block: node.block, access: urlAccess, messages }) !==
        undefined;
    // Charts and tables are not measured; with a `blockHeader` slot, their headers alone are.
    const header =
      slots?.blockHeader === undefined
        ? undefined
        : (node: OkBlockNode, width: number, replica?: MeasureReplica) => {
            if (bare(node)) return;
            const { title, description } = node.block as { title?: string; description?: string };
            if (presentText(title) === undefined && presentText(description) === undefined) return;
            const extra = read("header", node, width, replica);
            if (extra !== undefined) headers.set(node.path, extra);
            return extra;
          };
    const plan = planSlides({
      document,
      selection: state.switch,
      // Already narrowed, except with the root hidden.
      values: state.filters,
      tables: (id) => facts.get(id),
      rows: (id) => rows.get(id),
      formatCell: ctx.formatters.cell,
      maxSlides: internals.maxSlides,
      bare: (node) => isBareRepeat(document, node, internals, urlAccess, messages),
      notices,
      ...(MEASURE_HEIGHTS
        ? {
            measure: {
              block: (node: BlockNode, width: number, replica?: MeasureReplica) => {
                // A repeat is measured itself only once its rows are here, and there are none.
                const repeat = node.status === "ok" && node.block.type === "repeat";
                return measurable(node, document.datasets, replica || repeat ? rows : undefined)
                  ? read("block", node, width, replica)
                  : undefined;
              },
              heading: (node: OkBlockNode, width: number) => read("heading", node, width),
              ...(header ? { header } : {}),
            },
          }
        : {}),
    });
    return { plan, headers, missing: [...missing.values()], late: [...late.values()] };
    // `inputs` stands for the document, the state and the facts.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [ready, inputs, current, stored]);

  if (draft && draft.missing.length === 0) {
    // Read while the old slide is still in the DOM.
    const focused = stored ? focusIn(root.current) : undefined;
    held.current = focused && { element: focused };
    setStored({
      inputs,
      version: documentVersion,
      hidden,
      plan: draft.plan,
      headers: draft.headers,
      unread,
      late: draft.late,
      key,
      fetchedCuts,
    });
  }

  const cut = draft?.plan.truncated === true;
  const onMeasured = useCallback(
    (measured: ReadonlyMap<string, number>, late: ReadonlySet<string>) => {
      setSizes((prev) => {
        const same = prev.inputs === inputs;
        return {
          inputs,
          values: new Map([...(same ? prev.values : []), ...measured]),
          late: new Set([...(same ? prev.late : []), ...late]),
          passes: (same ? prev.passes : 0) + (cut ? 0 : 1),
          cutPasses: (same ? prev.cutPasses : 0) + (cut ? 1 : 0),
        };
      });
    },
    [inputs, cut],
  );

  const planning = !ready || stored?.inputs !== inputs;
  useEffect(() => hold.set(planning), [hold, planning]);
  // The charts are measured for the plan: when they are late, it is the plan that times out.
  useStandIn(CHART_DRAWING, true, planning);

  // A stale plan stays mounted while its replacement is made (a table refetching after a sort, a
  // failing resolver). After an edit was saved, or a filter hid or showed blocks, it is drawn over
  // the current blocks without the hidden ones, so that the forms open on the slide live on; a
  // document without its other blocks drops it, and so does print, which has no forms and must not
  // clip new text in an old layout or show what is hidden.
  const outdated = stored !== undefined && stored.version !== documentVersion;
  const rehidden = stored !== undefined && !sameSet(stored.hidden, hidden);
  const stale = outdated || rehidden;
  const plan = useMemo(() => {
    if (!stale) return stored?.plan;
    if (target === "print" || visibleRoot === undefined) return undefined;
    return rebase(stored!.plan, document.root, hidden);
    // `hidden` changes only with what `visibleRoot` is made from.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [stale, stored, document, visibleRoot, target]);
  const count = plan?.slides.length ?? 0;

  const announced = useRef<SlidePlan | undefined>(undefined);
  useEffect(() => {
    if (!plan || stale || announced.current === plan) return;
    announced.current = plan;
    for (const d of plan.diagnostics) report(d);
  }, [plan, stale, report]);
  useIsomorphicLayoutEffect(() => {
    controller?.setSlideCount(count);
    return () => controller?.setSlideCount(0);
  }, [controller, count]);

  // Clamped here only: `state.slide` is left as the host set it, except to follow a used control.
  const index = clampSlide(asked, count);
  /** The last plan made for what was shown, followed from. */
  const followed = useRef<{
    plan?: SlidePlan;
    hidden: ReadonlySet<string>;
    version?: number;
    fetchedCuts?: string;
  }>({ hidden });
  /** The slide the host asked for in the same update that hid or showed blocks, or brought cut rows. */
  const hostSlide = useRef<number>(undefined);
  useIsomorphicLayoutEffect(() => {
    const last = seen.current;
    const changed = !sameSet(last.hidden, hidden) || last.fetchedCuts !== fetchedCuts;
    if (changed && last.asked !== asked) hostSlide.current = asked;
    seen.current = { hidden, asked, fetchedCuts };
  });
  const reading = useRef({ plan, index, asked, key: stored?.key });
  useIsomorphicLayoutEffect(() => {
    reading.current = { plan, index, asked, key: stored?.key };
  });
  const onLate = useCallback((heights: ReadonlyMap<string, number>) => {
    const { epoch } = kept.current;
    // As planned with: no new plan, only a render that drops the watchers.
    if (!applyLate(kept.current, heights)) return setWatched((n) => n + 1);
    const { plan: shown, index: at, asked: number, key: shownKey } = reading.current;
    lateAnchor.current ??= anchorOn(shown, at, number, shownKey!, epoch, keptWith.current);
    setLateRevision((n) => n + 1);
  }, []);
  // After `setSlideCount` above: `goToSlide` clamps to it.
  useIsomorphicLayoutEffect(() => {
    // Nothing was planned yet: what there is to follow waits for the plan of the new document.
    if (stale) return;
    const before = followed.current;
    const replanned = before.plan !== plan;
    followed.current = plan
      ? { plan, hidden: stored!.hidden, version: stored!.version, fetchedCuts: stored!.fetchedCuts }
      : { hidden };
    const element = root.current;
    if (!element || !plan) return;
    const use = usedControl(element);
    // A host that did not take the pick, or a slide number that changed by itself: nothing to follow.
    const live =
      use && replanned && !use.followed && state.switch[use.id] === use.candidate ? use : undefined;
    // Only for the plan it was taken for.
    const anchor = replanned ? lateAnchor.current : undefined;
    if (replanned) lateAnchor.current = undefined;
    const late =
      target !== "print" && anchor?.key === stored!.key && anchor.epoch === kept.current.epoch
        ? anchor
        : undefined;
    // Of the same document: `when` hid or showed blocks, or the notices of cut `url` or `paging: "none"` rows took room,
    // and the slide numbers moved with them.
    const shown =
      target !== "print" &&
      replanned &&
      before.plan &&
      before.version === stored!.version &&
      (!sameSet(before.hidden, stored!.hidden) || before.fetchedCuts !== stored!.fetchedCuts) &&
      hostSlide.current !== asked
        ? { before: before.plan.slides, at: clampSlide(asked, before.plan.slides.length) }
        : undefined;
    if (replanned) hostSlide.current = undefined;
    const moved = followTarget(plan.slides, index, asked, live, late, shown);
    if (replanned) {
      const at = moved ?? index;
      const holds = plan.slides[at]?.items.some(({ node }) => node.path === late?.path);
      keptWith.current =
        late && holds ? { path: late.path, start: late.start, plan, at } : undefined;
    }
    // Against `asked`: a clamp that already draws that slide still has a number to report.
    if (moved !== undefined && moved !== asked) controller?.goToSlide(moved);
    if (held.current) held.current.until ??= moved ?? index;
    // A used switch gives the focus to its new control itself.
    if (live?.focus) held.current = undefined;
    if (!use) return;
    // Kept while the new control is not drawn yet, so that it can take the focus.
    if (!live || moved === undefined || moved === index) forgetUsedControl(element);
    else use.followed = true;
  }, [plan, stale, index]);
  // Focus that a new plan or a filter took out of the deck with its element goes to the stage, so
  // that the keys keep working. Focus that is anywhere else by now stays there. The document
  // is asked, not the deck's shadow root: that one reads null for focus outside it. Focus lost in
  // there reads as body.
  useIsomorphicLayoutEffect(() => {
    const { element, until } = held.current ?? {};
    const deck = root.current;
    if (!element || !deck) return;
    if (element.isConnected) {
      // Over a stale plan nothing more is taken away: the next plan records its own.
      if (stale || index === until) held.current = undefined;
      return;
    }
    held.current = undefined;
    const focused = deck.ownerDocument.activeElement;
    if (focused && focused !== deck.ownerDocument.body) return;
    deck.querySelector<HTMLElement>("[data-distill-slide-box]")?.focus({ preventScroll: true });
  }, [plan, stale, index]);
  const numbers = sectionNumbers(document.root, mode, tier);
  const cutAt = plan?.truncated ? count : undefined;
  const deck = useMemo<SlidesDeckValue | undefined>(
    () =>
      plan && count > 0
        ? { plan, stale, count, index, numbers, unread: stored!.unread, headers: stored!.headers }
        : undefined,
    [plan, stale, count, index, numbers, stored],
  );

  return (
    <RenderContext.Provider value={ctx}>
      <div ref={root} data-distill-slides={count} aria-busy={plan === undefined || undefined}>
        {draft && draft.missing.length > 0 && (
          <MeasureStage
            requests={draft.missing}
            numbers={sectionNumbers(document.root, mode, "wide")}
            deadline={deadline}
            onMeasured={onMeasured}
          />
        )}
        {stored && !stale && (
          <LateWatchers
            // A batch still waiting for its frame goes with the heights it was for.
            key={kept.current.epoch}
            // Only blocks still read as they were: a watched block draws the current state.
            requests={stored.late.filter(
              (r) =>
                kept.current.provisional.has(r.key) &&
                r.key === keepKey(r.node, r.width, r.replica),
            )}
            numbers={sectionNumbers(document.root, mode, "wide")}
            onBatch={onLate}
          />
        )}
        <SlidesPrintMount planned={plan !== undefined} />
        {target !== "print" && <PrepareChartColors />}
        {plan === undefined && <Skeleton height={320} />}
        {/* With no slide, the notices about the whole document still have their page. */}
        {target === "print" && plan && count === 0 && hasDocumentNotices(document) && (
          <SlidePrintPage>
            <SlideNoticesPage />
          </SlidePrintPage>
        )}
        {deck && (
          <SlidesDeckContext.Provider value={deck}>
            {target === "print" ? (
              <SlidePrintPage>
                {deck.plan.slides.map((_, i) => (
                  <Slide key={i} index={i} />
                ))}
                {(cutAt !== undefined || hasDocumentNotices(document)) && (
                  <SlideNoticesPage cutAt={cutAt} />
                )}
              </SlidePrintPage>
            ) : (
              <>
                <Scaled>
                  <Slide key={index} index={index} />
                </Scaled>
                <SlidesUi />
                {cutAt !== undefined && <DocumentNotice kind="slidesTruncated" count={cutAt} />}
              </>
            )}
          </SlidesDeckContext.Provider>
        )}
      </div>
    </RenderContext.Provider>
  );
}
