// The body of mode="slides": fetch the tables, plan, then draw the current slide (screen) or all of
// them (print).
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { sectionNumbers } from "../containers/section-numbering.ts";
import { useIsomorphicLayoutEffect } from "../layout/tier.ts";
import { useReadinessHold } from "../ready/index.tsx";
import { useRenderContext } from "../renderer/context.ts";
import type { RenderContextValue } from "../internal/contracts.ts";
import { useInternals } from "../renderer/internals.ts";
import { currentSlide, SlidesControllerContext } from "../renderer/slides-controller.ts";
import { buildGenerationKey } from "../renderer/stability.ts";
import { Skeleton } from "../ui/skeleton.tsx";
import { SlidesDeckContext, type SlidesDeckValue } from "./context.ts";
import { holdsCustom, MeasureStage, type MeasureRequest } from "./measure.tsx";
import { PrepareChartColors } from "./prepare-chart-colors.tsx";
import { clampSlide, planSlides, type SlidePlan } from "./plan/index.ts";
import { SlidePrintPage, SlidesPrintMount } from "./print/index.tsx";
import { Scaled } from "./scaled.tsx";
import { followSlide, holdsSwitch } from "./follow-slide.ts";
import { Slide } from "./slide.tsx";
import { forgetUsedControl, usedControl } from "./switch-control.tsx";
import { SlidesUi } from "./ui/index.tsx";
import { useSlideTables } from "./use-tables.ts";

/**
 * false plans from computed heights only, with no measuring stage. Kept as a switch because the
 * verdict of the measuring spike (S5) is provisional.
 */
const MEASURE_HEIGHTS = true as boolean;
/** A measured height can change the layout and ask for new widths; past this, computed ones stand. */
const MAX_PASSES = 5;
/** The part of the ready timeout kept back for planning and drawing after the last wait. */
const DEADLINE_MARGIN = 0.1;
/** The `performance.now()` that lies `ms` ahead. */
const fromNow = (ms: number): number => performance.now() + ms;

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

/** A measured block must not fetch: no resolver or url data, no images. */
function measurable(node: BlockNode, datasets: Datasets): boolean {
  if (node.status !== "ok") return true;
  const { block } = node;
  if (block.type === "image") return false;
  if ("dataset" in block && typeof block.dataset === "string") {
    const entry = datasets[block.dataset];
    if (entry?.status === "ok" && entry.dataset.type !== "inline") return false;
  }
  return node.children.every((child) => measurable(child, datasets));
}

/** The parts of the state the blocks of a subtree read. */
function stateRead(node: BlockNode, state: RenderContextValue["state"]): unknown[] {
  if (node.status !== "ok") return [];
  const { id } = node.block;
  return [
    "dataset" in node.block ? state.filters : undefined,
    id === undefined ? undefined : [state.switch[id], state.sort[id], state.hiddenSeries?.[id]],
    ...node.children.map((child) => stateRead(child, state)),
  ];
}

interface Sizes {
  inputs: object;
  values: ReadonlyMap<string, number>;
  /** The keys of `values` read before their custom blocks had settled. */
  late: ReadonlySet<string>;
  passes: number;
}

const NO_SIZES: ReadonlyMap<string, number> = new Map();

export function SlidesDeck(): ReactNode {
  const ctx = useRenderContext();
  const internals = useInternals();
  const controller = useContext(SlidesControllerContext);
  const { document, mode, state, messages, target, tier, csvExport, report } = ctx;
  const { documentVersion, provisionalEdits } = internals;
  const { settled, facts, unread } = useSlideTables(ctx, internals);
  const fonts = useFontsEpoch();

  // What a plan depends on. Not target, tier or width: a resize and Ctrl+P keep the plan.
  const key = JSON.stringify([
    documentVersion,
    mode,
    state.switch,
    state.filters,
    state.sort,
    state.hiddenSeries,
    csvExport,
    fonts,
    [...facts],
  ]);
  // oxlint-disable-next-line react/exhaustive-deps -- a token whose identity changes with these
  const inputs = useMemo(() => ({}), [key, messages, provisionalEdits]);
  const ready = fonts > 0 && settled;

  const [sizes, setSizes] = useState<Sizes>({
    inputs,
    values: NO_SIZES,
    late: new Set(),
    passes: 0,
  });
  const [stored, setStored] = useState<{
    inputs: object;
    version: number;
    plan: SlidePlan;
    /** The tables that had not loaded when this plan was made. */
    unread: ReadonlySet<string>;
  }>();
  const current = sizes.inputs === inputs ? sizes : undefined;

  // A custom block is not asked again (it may call the host) while nothing it reads has changed.
  const kept = useRef({ messages, provisionalEdits, values: new Map<string, number>() });
  if (kept.current.messages !== messages || kept.current.provisionalEdits !== provisionalEdits)
    kept.current = { messages, provisionalEdits, values: new Map() };

  const draft = useMemo(() => {
    if (!ready || stored?.inputs === inputs) return undefined;
    const values = current?.values ?? NO_SIZES;
    const missing = new Map<string, MeasureRequest>();
    const measuring = MEASURE_HEIGHTS && (current?.passes ?? 0) < MAX_PASSES;
    const read = (kind: MeasureRequest["kind"], node: BlockNode, width: number) => {
      const id = `${kind}:${node.path}:${width}`;
      const keepAs =
        kind === "block" && holdsCustom(node)
          ? `${id}:${JSON.stringify([documentVersion, fonts, ...stateRead(node, state)])}`
          : undefined;
      const value = values.get(id) ?? (keepAs ? kept.current.values.get(keepAs) : undefined);
      // A height read too early is used for this plan only: the next one measures again.
      if (value !== undefined && keepAs && !current?.late.has(id))
        kept.current.values.set(keepAs, value);
      if (value === undefined) {
        if (measuring) missing.set(id, { key: id, kind, node, width });
        return undefined;
      }
      return Number.isNaN(value) ? undefined : value;
    };
    const plan = planSlides({
      document,
      selection: state.switch,
      tables: (id) => facts.get(id),
      ...(MEASURE_HEIGHTS
        ? {
            measure: {
              block: (node: BlockNode, width: number) =>
                measurable(node, document.datasets) ? read("block", node, width) : undefined,
              heading: (node: OkBlockNode, width: number) => read("heading", node, width),
            },
          }
        : {}),
    });
    return { plan, missing: [...missing.values()] };
    // `inputs` stands for the document, the state and the facts.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [ready, inputs, current, stored]);

  if (draft && draft.missing.length === 0)
    setStored({ inputs, version: documentVersion, plan: draft.plan, unread });

  const onMeasured = useCallback(
    (measured: ReadonlyMap<string, number>, late: ReadonlySet<string>) => {
      setSizes((prev) => {
        const same = prev.inputs === inputs;
        return {
          inputs,
          values: new Map([...(same ? prev.values : []), ...measured]),
          late: new Set([...(same ? prev.late : []), ...late]),
          passes: (same ? prev.passes : 0) + 1,
        };
      });
    },
    [inputs],
  );

  useReadinessHold("slides:plan", !ready || stored?.inputs !== inputs);

  // A stale plan stays mounted while its replacement is made (a table refetching after a sort, a
  // failing resolver); only another document drops it.
  const plan = stored?.version === documentVersion ? stored.plan : undefined;
  const count = plan?.slides.length ?? 0;

  // The renderer's ready timeout restarts with its generation. Until there is a slide to show, all
  // the measuring passes together must end before it does.
  const readiness = buildGenerationKey({ version: documentVersion, mode, target, state, tier });
  const deadline = useMemo(
    () => fromNow(internals.readyTimeout * (1 - DEADLINE_MARGIN)),
    // oxlint-disable-next-line react/exhaustive-deps -- `readiness` is what restarts the clock
    [readiness],
  );

  const announced = useRef<SlidePlan | undefined>(undefined);
  useEffect(() => {
    if (!plan || announced.current === plan) return;
    announced.current = plan;
    for (const d of plan.diagnostics) report(d);
  }, [plan, report]);
  useIsomorphicLayoutEffect(() => {
    controller?.setSlideCount(count);
    return () => controller?.setSlideCount(0);
  }, [controller, count]);

  // Clamped here only: `state.slide` is left as the host set it, except to follow a used control.
  const asked = controller?.slide ?? currentSlide(state.slide);
  const index = clampSlide(asked, count);
  const root = useRef<HTMLDivElement>(null);
  const followedPlan = useRef<SlidePlan | undefined>(undefined);
  // After `setSlideCount` above: `goToSlide` clamps to it.
  useIsomorphicLayoutEffect(() => {
    const replanned = followedPlan.current !== plan;
    followedPlan.current = plan;
    const element = root.current;
    const use = element ? usedControl(element) : undefined;
    if (!element || !use || !plan) return;
    // A host that did not take the pick, or a slide number that changed by itself: nothing to follow.
    const follows = replanned && !use.followed && state.switch[use.id] === use.candidate;
    const moved = follows ? followSlide(plan.slides, index, holdsSwitch(use.path)) : undefined;
    // Against `asked`: a clamp that already draws that slide still has a number to report.
    if (moved !== undefined && moved !== asked) controller?.goToSlide(moved);
    // Kept while the new control is not drawn yet, so that it can take the focus.
    if (moved === undefined || moved === index) forgetUsedControl(element);
    else use.followed = true;
  }, [plan, index]);
  const numbers = sectionNumbers(document.root, mode, tier);
  const deck = useMemo<SlidesDeckValue | undefined>(
    () => (plan && count > 0 ? { plan, count, index, numbers, unread: stored!.unread } : undefined),
    [plan, count, index, numbers, stored],
  );

  return (
    <div ref={root} data-distill-slides={count} aria-busy={plan === undefined || undefined}>
      {draft && draft.missing.length > 0 && (
        <MeasureStage
          requests={draft.missing}
          numbers={sectionNumbers(document.root, mode, "wide")}
          deadline={plan === undefined ? deadline : undefined}
          onMeasured={onMeasured}
        />
      )}
      <SlidesPrintMount planned={plan !== undefined} />
      {target !== "print" && <PrepareChartColors />}
      {plan === undefined && <Skeleton height={320} />}
      {deck && (
        <SlidesDeckContext.Provider value={deck}>
          {target === "print" ? (
            <SlidePrintPage>
              {deck.plan.slides.map((_, i) => (
                <Slide key={i} index={i} />
              ))}
            </SlidePrintPage>
          ) : (
            <>
              <Scaled>
                <Slide key={index} index={index} />
              </Scaled>
              <SlidesUi />
            </>
          )}
        </SlidesDeckContext.Provider>
      )}
    </div>
  );
}
