// `DistillState.slide` against a plan (m4.md §3.5).

/** The slide to start on: out of range or not an integer → 0. Not a state change. */
export const resolveSlide = (slide: number | undefined, count: number): number =>
  slide !== undefined && Number.isInteger(slide) && slide >= 0 && slide < count ? slide : 0;

/** After a re-plan the current slide moves to `min(slide, count - 1)`. */
export const clampSlide = (slide: number, count: number): number =>
  Math.max(0, Math.min(slide, count - 1));
