// The list of thumbnails (m4.md 3.5). A thumbnail is a slide drawn for looking only, in an
// environment of its own like the measuring stage: inert, no DOM ids, no edit UI, no diagnostics,
// no part in the root's readiness, and no request to the host: rows the host would be asked for (a
// ref dataset, a url dataset that may be requested) show as not loaded, those already loaded too.
import type { ParsedDocument } from "@8sk-tty/distill-schema";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { matchUrl } from "../../data/url-allowlist.ts";
import { interpolate } from "../../i18n/index.ts";
import { RenderContext, useRenderContext } from "../../renderer/context.ts";
import { UrlAccessContext } from "../../renderer/dataset-unavailable.ts";
import { InternalsContext, useInternals } from "../../renderer/internals.ts";
import { ReadinessProvider } from "../../ready/index.tsx";
import { ThumbnailContext } from "../../ui/block-slots.tsx";
import { SlidesDeckContext, useSlidesDeck } from "../context.ts";
import { Slide, SLIDE_HEIGHT_PX, SLIDE_WIDTH_PX } from "../slide.tsx";
import { slideTitle } from "../titles.ts";
import { useReturnFocus } from "./use-return-focus.ts";

const SCALE = 0.15;
const WIDTH = SLIDE_WIDTH_PX * SCALE;
const HEIGHT = SLIDE_HEIGHT_PX * SCALE;
const NONE: ReadonlySet<string> = new Set();
const NO_ORIGINS: readonly string[] = [];
const noop = () => {};

/**
 * The document as a thumbnail reads it: a `url` dataset the host may be asked for stands as a ref
 * dataset, which has no resolver here. So its blocks take the path of the ref ones (no consumer, no
 * call, no `blockError`). A URL that is not allowed stays, and keeps its own fallback.
 */
function withoutUrlRequests(
  document: ParsedDocument,
  allowedUrls: readonly string[],
): ParsedDocument {
  const datasets = Object.entries(document.datasets).map(([key, entry]) => {
    if (entry.status !== "ok" || entry.dataset.type !== "url") return [key, entry] as const;
    const { url, columns } = entry.dataset;
    if (!matchUrl(url, allowedUrls).allowed) return [key, entry] as const;
    const dataset = { type: "ref" as const, columns, sourceKey: key };
    return [key, { ...entry, dataset }] as const;
  });
  return { ...document, datasets: Object.fromEntries(datasets) };
}

/** Everything the thumbnails share, so that drawing one neither reports nor asks for anything. */
function ThumbnailEnvironment({ children }: { children: ReactNode }): ReactNode {
  const ctx = useRenderContext();
  const internals = useInternals();
  const deck = useSlidesDeck();
  const { allowedUrls } = useContext(UrlAccessContext);
  const rootRef = useRef<HTMLElement | null>(null);
  const drawing = useMemo(
    () => ({
      ...ctx,
      document: withoutUrlRequests(ctx.document, allowedUrls),
      presenting: true,
      editable: false,
      imageOrigins: NO_ORIGINS,
      // A block whose rows the host would be asked for shows that it is not loaded.
      messages: { ...ctx.messages, missingResolver: ctx.messages.loading },
      report: noop,
      emit: noop,
      blockDomId: () => undefined,
    }),
    [ctx, allowedUrls],
  );
  const silent = useMemo(
    () => ({
      ...internals,
      resolverKeys: NONE,
      cursorResolverKeys: NONE,
      rowsResolverKeys: NONE,
      claimRenderEvent: () => false,
    }),
    [internals],
  );
  // A copy of the plan: what a slide records per plan must not be taken by a thumbnail.
  const own = useMemo(() => ({ ...deck, plan: { ...deck.plan } }), [deck]);
  return (
    <ReadinessProvider
      generationKey="slides-overview"
      timeout={internals.readyTimeout}
      rootRef={rootRef}
      onReady={noop}
      onTimeout={noop}
    >
      <InternalsContext.Provider value={silent}>
        <RenderContext.Provider value={drawing}>
          <SlidesDeckContext.Provider value={own}>
            <ThumbnailContext.Provider value>{children}</ThumbnailContext.Provider>
          </SlidesDeckContext.Provider>
        </RenderContext.Provider>
      </InternalsContext.Provider>
    </ReadinessProvider>
  );
}

/** The place of one slide: its thumbnail is drawn only while the place is in view. */
function Thumbnail({ index }: { index: number }): ReactNode {
  const [visible, setVisible] = useState(false);
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = place.current;
    if (!element) return;
    const observer = new IntersectionObserver((entries) => {
      setVisible(entries[entries.length - 1]!.isIntersecting);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // React 18 has no `inert` prop.
  const inert = useCallback((el: HTMLDivElement | null) => el?.setAttribute("inert", ""), []);
  return (
    <div ref={place} style={{ width: WIDTH, height: HEIGHT, overflow: "hidden" }}>
      {visible && (
        <div ref={inert} aria-hidden="true">
          <div
            style={{ width: SLIDE_WIDTH_PX, transform: `scale(${SCALE})`, transformOrigin: "0 0" }}
          >
            <Slide index={index} />
          </div>
        </div>
      )}
    </div>
  );
}

export function Overview({
  index,
  presenting,
  barHeight,
  onChoose,
}: {
  index: number;
  presenting: boolean;
  barHeight: number;
  onChoose(slide: number): void;
}): ReactNode {
  const { document, messages } = useRenderContext();
  const { plan, count, numbers } = useSlidesDeck();
  const panel = useRef<HTMLElement>(null);
  useReturnFocus(panel, "overview");
  // It opens below the slide: brought into view, or nothing of it would be drawn.
  useEffect(() => {
    panel.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <section
      ref={panel}
      aria-label={messages.slideOverview}
      data-distill-slide-overview=""
      className="ds:mt-2 ds:flex ds:flex-wrap ds:justify-center ds:gap-2 ds:overflow-y-auto ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:p-3"
      // Over the slide and the notes, clear of the controls at its bottom.
      style={
        presenting
          ? { position: "fixed", inset: 8, bottom: barHeight, zIndex: 2147483002 }
          : { maxHeight: "70vh" }
      }
    >
      <ThumbnailEnvironment>
        {plan.slides.map((slide, i) => {
          const title = slideTitle(slide, numbers, messages) ?? document.meta.title;
          return (
            <div key={i} style={{ position: "relative" }}>
              <Thumbnail index={i} />
              <button
                type="button"
                aria-current={i === index ? "true" : undefined}
                aria-label={interpolate(title ? messages.slideLabel : messages.slideLabelUntitled, {
                  n: i + 1,
                  total: count,
                  title: title ?? "",
                })}
                className="ds:cursor-pointer ds:rounded ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-transparent ds:aria-[current=true]:border-2 ds:aria-[current=true]:border-(color:--ds-fg) ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)"
                style={{ position: "absolute", inset: 0 }}
                onClick={() => onChoose(i)}
              />
            </div>
          );
        })}
      </ThumbnailEnvironment>
    </section>
  );
}
