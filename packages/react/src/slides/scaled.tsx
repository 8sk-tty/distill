import { useContext, useState, type ReactNode } from "react";
import { useRenderContext } from "../renderer/context.ts";
import { interpolate } from "../i18n/index.ts";
import { useIsomorphicLayoutEffect } from "../layout/tier.ts";
import { SlidesControllerContext } from "../renderer/slides-controller.ts";
import { useSlidesDeck } from "./context.ts";
import { clampSlide } from "./plan/index.ts";
import { SLIDE_HEIGHT_PX, SLIDE_WIDTH_PX } from "./slide.tsx";
import { slideTitle } from "./titles.ts";
import { holdDraft } from "./ui/draft-guard.ts";
import { useSwipe } from "./ui/swipe.ts";

// An open edit form is taller than its place on the fixed-size slide. Nothing between it and the
// stage clips meanwhile (no scroll offset to undo afterwards), and its item lies over the others.
const EDITING = [
  "ds:[&:has([data-distill-edit-form])]:overflow-visible!",
  "ds:[&_:has([data-distill-edit-form])]:overflow-visible!",
  "ds:[&_[data-distill-slide-item]:has([data-distill-edit-form])]:z-10",
  "ds:[&_[data-distill-slide-item]:has([data-distill-edit-form])]:bg-(--ds-bg)",
].join(" ");

// Vertical scrolling stays with the page; a horizontal swipe is ours, presenting or not.
const TOUCH_ACTION = "pan-y pinch-zoom";

/**
 * The place of the slide on screen: scaled to its width at 16:9, or, while presenting, a fixed layer
 * over the whole viewport with the slide as large as fits. The same elements in both, so no block
 * remounts. It carries the ARIA of the slide, and takes the focus when presenting starts.
 */
export function Scaled({ children }: { children: ReactNode }): ReactNode {
  const controller = useContext(SlidesControllerContext);
  const presenting = controller?.presenting ?? false;
  const { messages } = useRenderContext();
  const { plan, count, numbers } = useSlidesDeck();
  const index = clampSlide(controller?.slide ?? 0, count);
  const title = slideTitle(plan.slides[index]!, numbers, messages);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [view, setView] = useState({ scale: 1, left: 0, top: 0 });
  useIsomorphicLayoutEffect(() => {
    if (!box) return;
    const read = () => {
      // A hidden box keeps the last scale.
      const width = box.clientWidth;
      const height = box.clientHeight;
      if (width <= 0 || height <= 0) return;
      if (!presenting) return setView({ scale: width / SLIDE_WIDTH_PX, left: 0, top: 0 });
      const scale = Math.min(width / SLIDE_WIDTH_PX, height / SLIDE_HEIGHT_PX);
      setView({
        scale,
        left: (width - SLIDE_WIDTH_PX * scale) / 2,
        top: (height - SLIDE_HEIGHT_PX * scale) / 2,
      });
    };
    read();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(read);
    observer.observe(box);
    return () => observer.disconnect();
  }, [box, presenting]);
  useIsomorphicLayoutEffect(() => {
    if (presenting) box?.focus({ preventScroll: true });
  }, [presenting, box]);
  useSwipe(box, (step) => {
    const to = index + step;
    if (clampSlide(to, count) !== index && holdDraft(box?.closest("[data-distill-slides]"))) return;
    controller?.goToSlide(to);
  });
  return (
    <div
      ref={setBox}
      className={presenting ? undefined : `ds:border ds:border-border ${EDITING}`}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a slide is a group with its own role description (m4.md 3.5); no element says that
      role="group"
      aria-roledescription={messages.slideRoleDescription}
      aria-label={interpolate(title ? messages.slideLabel : messages.slideLabelUntitled, {
        n: index + 1,
        total: count,
        title: title ?? "",
      })}
      tabIndex={-1}
      data-distill-slide-box=""
      data-distill-presenting={presenting ? "" : undefined}
      style={
        presenting
          ? {
              position: "fixed",
              inset: 0,
              zIndex: 2147483000,
              overflow: "hidden",
              background: "#000",
              touchAction: TOUCH_ACTION,
            }
          : {
              position: "relative",
              width: "100%",
              aspectRatio: `${SLIDE_WIDTH_PX} / ${SLIDE_HEIGHT_PX}`,
              overflow: "hidden",
              touchAction: TOUCH_ACTION,
            }
      }
    >
      <div
        style={{
          position: "absolute",
          left: view.left,
          top: view.top,
          transform: `scale(${view.scale})`,
          transformOrigin: "top left",
        }}
      >
        {children}
      </div>
    </div>
  );
}
