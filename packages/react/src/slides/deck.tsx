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
import { useInternals } from "../renderer/internals.ts";
import { currentSlide, SlidesControllerContext } from "../renderer/slides-controller.ts";
import { Skeleton } from "../ui/skeleton.tsx";
import { SlidesDeckContext, type SlidesDeckValue } from "./context.ts";
import { MeasureStage, type MeasureRequest } from "./measure.tsx";
import { clampSlide, planSlides, type SlidePlan } from "./plan/index.ts";
import { SlidesPrintMount } from "./print/index.tsx";
import { Scaled } from "./scaled.tsx";
import { Slide } from "./slide.tsx";
import { SlidesUi } from "./ui/index.tsx";
import { useSlideTables } from "./use-tables.ts";

/**
 * false plans from computed heights only, with no measuring stage. Kept as a switch because the
 * verdict of the measuring spike (S5) is provisional.
 */
const MEASURE_HEIGHTS = true as boolean;
/** A measured height can change the layout and ask for new widths; past this, computed ones stand. */
const MAX_PASSES = 5;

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

interface Sizes {
  inputs: object;
  values: ReadonlyMap<string, number>;
  passes: number;
}

const NO_SIZES: ReadonlyMap<string, number> = new Map();

export function SlidesDeck(): ReactNode {
  const ctx = useRenderContext();
  const internals = useInternals();
  const controller = useContext(SlidesControllerContext);
  const { document, mode, state, messages, target, tier, csvExport, report } = ctx;
  const { documentVersion, provisionalEdits } = internals;
  const { settled, facts } = useSlideTables(ctx, internals);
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

  const [sizes, setSizes] = useState<Sizes>({ inputs, values: NO_SIZES, passes: 0 });
  const [stored, setStored] = useState<{ inputs: object; version: number; plan: SlidePlan }>();
  const current = sizes.inputs === inputs ? sizes : undefined;

  const draft = useMemo(() => {
    if (!ready || stored?.inputs === inputs) return undefined;
    const values = current?.values ?? NO_SIZES;
    const missing = new Map<string, MeasureRequest>();
    const measuring = MEASURE_HEIGHTS && (current?.passes ?? 0) < MAX_PASSES;
    const read = (kind: MeasureRequest["kind"], node: BlockNode, width: number) => {
      const id = `${kind}:${node.path}:${width}`;
      const value = values.get(id);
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
    setStored({ inputs, version: documentVersion, plan: draft.plan });

  const onMeasured = useCallback(
    (measured: ReadonlyMap<string, number>) => {
      setSizes((prev) => {
        const same = prev.inputs === inputs;
        return {
          inputs,
          values: new Map([...(same ? prev.values : []), ...measured]),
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

  const announced = useRef<SlidePlan | undefined>(undefined);
  useEffect(() => {
    if (!plan || announced.current === plan) return;
    announced.current = plan;
    for (const d of plan.diagnostics) report(d);
  }, [plan, report]);
  useIsomorphicLayoutEffect(() => {
    if (plan) controller?.setSlideCount(count);
  }, [controller, plan, count]);

  // Clamped here only: `state.slide` is left as the host set it.
  const index = clampSlide(controller?.slide ?? currentSlide(state.slide), count);
  const numbers = sectionNumbers(document.root, mode, tier);
  const deck = useMemo<SlidesDeckValue | undefined>(
    () => (plan && count > 0 ? { plan, count, index, numbers } : undefined),
    [plan, count, index, numbers],
  );

  return (
    <div data-distill-slides={count} aria-busy={plan === undefined || undefined}>
      {draft && draft.missing.length > 0 && (
        <MeasureStage requests={draft.missing} onMeasured={onMeasured} />
      )}
      <SlidesPrintMount planned={plan !== undefined} />
      {plan === undefined && <Skeleton height={320} />}
      {deck && (
        <SlidesDeckContext.Provider value={deck}>
          {target === "print" ? (
            deck.plan.slides.map((_, i) => <Slide key={i} index={i} />)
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
