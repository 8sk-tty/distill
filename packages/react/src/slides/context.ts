import { createContext, useContext } from "react";
import type { SectionNumbers } from "../containers/section-numbering.ts";
import type { SlidePlan } from "./plan/index.ts";

/** What the slides of one tree are drawn from: the screen, the stacked print and (later) thumbnails. */
export interface SlidesDeckValue {
  plan: SlidePlan;
  /** `plan.slides.length`. */
  count: number;
  /** The slide on screen, 0-based and clamped. */
  index: number;
  numbers: SectionNumbers;
}

export const SlidesDeckContext = createContext<SlidesDeckValue | null>(null);

export function useSlidesDeck(): SlidesDeckValue {
  const deck = useContext(SlidesDeckContext);
  if (!deck) throw new Error("Distill slide used outside its deck");
  return deck;
}
