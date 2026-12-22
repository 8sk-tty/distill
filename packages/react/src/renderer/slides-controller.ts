import { createContext, useState, type RefObject } from "react";

/** The presenting and navigation side of `mode: "slides"` (m4.md 3.5). */
export interface SlidesController {
  readonly presenting: boolean;
  /** The current slide, 0-based. */
  readonly slide: number;
  /** Call it synchronously in the click handler: full screen needs the user's gesture. */
  startPresenting(): Promise<void>;
  stopPresenting(): void;
  goToSlide(index: number): void;
  /** The stage reports how many slides the plan has; `goToSlide` clamps to it. */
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

const NOOP_METHODS = {
  startPresenting: () => Promise.resolve(),
  stopPresenting: () => {},
  goToSlide: () => {},
  setSlideCount: () => {},
};

/** A stub: nothing presents or moves. The methods keep their identity between renders. */
export function useSlidesController(args: SlidesControllerArgs): SlidesController {
  const slide = currentSlide(args.slide);
  const [methods] = useState(() => NOOP_METHODS);
  return { ...methods, presenting: false, slide };
}

/** For the stage and its controls; undefined outside a renderer. */
export const SlidesControllerContext = createContext<SlidesController | undefined>(undefined);
