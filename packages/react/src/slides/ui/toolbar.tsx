import { useRef, type ReactNode } from "react";
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";
import { useRenderContext } from "../../renderer/context.ts";
import type { SlidesController } from "../../renderer/slides-controller.ts";
import { useSlidesDeck } from "../context.ts";
import { clampSlide } from "../plan/index.ts";
import { useAutoHide } from "./use-auto-hide.ts";

// 44×44: the smallest touch target (m4.md 3.5).
const TARGET = { minWidth: 44, minHeight: 44 };
const BUTTON =
  "ds:m-0 ds:inline-flex ds:cursor-pointer ds:appearance-none ds:items-center ds:justify-center ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:px-3 ds:text-inherit ds:[font:inherit] ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)";

function Control(props: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  /** Marks the button a panel gives the focus back to. */
  toggle?: "overview" | "notes";
}): ReactNode {
  return (
    <button
      type="button"
      className={BUTTON}
      style={TARGET}
      // Not `disabled`: at the first and last slide the focus stays on the button.
      aria-disabled={props.disabled || undefined}
      aria-pressed={props.pressed}
      data-distill-slides-toggle={props.toggle}
      onClick={props.disabled ? undefined : props.onClick}
    >
      {props.label}
    </button>
  );
}

export function Toolbar({
  controller,
  holdDraft,
  onHeight,
}: {
  controller: SlidesController;
  /** True when an unsaved draft holds the deck where it is; the draft has the focus then. */
  holdDraft(): boolean;
  /** The height the controls take, padding included: they wrap on a narrow screen. */
  onHeight(px: number): void;
}): ReactNode {
  const { messages } = useRenderContext();
  const { count } = useSlidesDeck();
  const index = clampSlide(controller.slide, count);
  const { presenting, panels } = controller;
  const bar = useRef<HTMLDivElement>(null);
  const move = (to: number) => {
    if (!holdDraft()) controller.goToSlide(to);
  };
  const { hidden, show, swallow } = useAutoHide(presenting, bar);
  useIsomorphicLayoutEffect(() => {
    const element = bar.current;
    if (!element) return;
    const read = () => onHeight(Math.ceil(element.getBoundingClientRect().height));
    read();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(read);
    observer.observe(element, { box: "border-box" });
    return () => observer.disconnect();
  }, [presenting, onHeight]);
  return (
    <div
      ref={bar}
      data-distill-slides-toolbar=""
      className="ds:flex ds:flex-wrap ds:items-center ds:justify-center ds:gap-2 ds:pt-2"
      // Above the overlay while presenting; hidden ones let the pointer through to the slide.
      style={
        presenting
          ? {
              position: "fixed",
              insetInline: 0,
              bottom: 0,
              zIndex: 2147483001,
              paddingBottom: "max(8px, env(safe-area-inset-bottom))",
              opacity: hidden ? 0 : 1,
              pointerEvents: hidden ? "none" : "auto",
            }
          : undefined
      }
      onFocus={presenting ? show : undefined}
      onBlur={presenting ? show : undefined}
      onClickCapture={presenting ? swallow : undefined}
    >
      <Control label={messages.slidePrev} disabled={index === 0} onClick={() => move(index - 1)} />
      <span
        data-distill-slide-position=""
        className={presenting ? "ds:rounded-(--ds-radius) ds:bg-(--ds-card) ds:px-2" : undefined}
      >
        {index + 1} / {count}
      </span>
      <Control
        label={messages.slideNext}
        disabled={index === count - 1}
        onClick={() => move(index + 1)}
      />
      <Control
        label={presenting ? messages.slidePresentExit : messages.slidePresent}
        onClick={() => {
          if (presenting) controller.stopPresenting();
          else if (!holdDraft()) void controller.startPresenting();
        }}
      />
      <Control
        label={messages.slideOverview}
        pressed={panels.overview}
        toggle="overview"
        onClick={() => controller.setPanel("overview", !panels.overview)}
      />
      <Control
        label={messages.slideNotes}
        pressed={panels.notes}
        toggle="notes"
        onClick={() => {
          if (!panels.notes || !holdDraft()) controller.setPanel("notes", !panels.notes);
        }}
      />
    </div>
  );
}
