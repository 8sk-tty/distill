// Which slide to show after a replan moved what the viewer is looking at: the slide number alone can
// then point at something else.
import type { PlannedSlide } from "./plan/index.ts";

/** The drawn slide if it matches, else the first that does; undefined keeps the number as it is. */
export function followSlide(
  slides: readonly PlannedSlide[],
  drawn: number,
  matches: (slide: PlannedSlide) => boolean,
): number | undefined {
  if (slides[drawn] && matches(slides[drawn])) return drawn;
  const first = slides.findIndex(matches);
  return first < 0 ? undefined : first;
}

/** A slide that draws the control of the switch at `path`, above its heading or on an item. */
export function holdsSwitch(path: string): (slide: PlannedSlide) => boolean {
  return (slide) =>
    [slide, ...slide.items].some((part) => part.switches?.some((node) => node.path === path));
}
