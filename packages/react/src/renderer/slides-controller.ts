import { createContext, useMemo, useRef, useState, type RefObject } from "react";
import { clampSlide } from "../slides/plan/index.ts";

/** The presenting and navigation side of `mode: "slides"` (m4.md 3.5). */
export interface SlidesController {
  readonly presenting: boolean;
  /** The current slide, 0-based. */
  readonly slide: number;
  /** Call it synchronously in the click handler: full screen needs the user's gesture. */
  startPresenting(): Promise<void>;
  stopPresenting(): void;
  goToSlide(index: number): void;
  /** The stage reports how many slides the plan has (0 without one); `goToSlide` clamps to it. */
  setSlideCount(count: number): void;
}

export interface SlidesControllerArgs {
  /** `mode: "slides"` on screen. */
  enabled: boolean;
  /** The renderer's root element. */
  rootRef: RefObject<HTMLElement | null>;
  /** `state.slide` as given. */
  slide: number | undefined;
  /** Writes `state.slide` (stable identity). */
  setSlide(index: number): void;
  /** Read at call time. */
  onPresentingChange(presenting: boolean): void;
}

/** What `state.slide` means: anything but a non-negative integer is 0, without `onStateChange`. */
export function currentSlide(slide: number | undefined): number {
  return Number.isInteger(slide) && slide! >= 0 ? slide! : 0;
}

/** Navigation; presenting is not built yet. The methods keep their identity between renders. */
export function useSlidesController(args: SlidesControllerArgs): SlidesController {
  const slide = currentSlide(args.slide);
  const latest = useRef(args);
  latest.current = args;
  const count = useRef(0);
  const [methods] = useState(() => ({
    startPresenting: () => Promise.resolve(),
    stopPresenting: () => {},
    goToSlide(index: number) {
      if (latest.current.enabled && Number.isInteger(index))
        // Without a plan the number is kept as asked: the deck clamps it when it draws.
        latest.current.setSlide(
          count.current > 0 ? clampSlide(index, count.current) : Math.max(0, index),
        );
    },
    setSlideCount(next: number) {
      count.current = next;
    },
  }));
  return useMemo(() => ({ ...methods, presenting: false, slide }), [methods, slide]);
}

/** For the stage and its controls; undefined outside a renderer. */
export const SlidesControllerContext = createContext<SlidesController | undefined>(undefined);
