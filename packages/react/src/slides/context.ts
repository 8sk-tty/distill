import { createContext, useContext } from "react";
import type { SectionNumbers } from "../containers/section-numbering.ts";
import type { SlidePlan } from "./plan/index.ts";

/** What the slides of one tree are drawn from: the screen, the stacked print and (later) thumbnails. */
export interface SlidesDeckValue {
  plan: SlidePlan;
  /**
   * The plan was made for another version of the document, or with other blocks hidden by `when`;
   * its own is on the way.
   */
  stale: boolean;
  /** `plan.slides.length`. */
  count: number;
  /** The slide on screen, 0-based and clamped. */
  index: number;
  numbers: SectionNumbers;
  /** By node path: how much a `blockHeader` slot added to the planned height of a chart or table. */
  headers: ReadonlyMap<string, number>;
  /** The tables that had not loaded when the plan was made: they print their fallback too. */
  unread: ReadonlySet<string>;
}

export const SlidesDeckContext = createContext<SlidesDeckValue | null>(null);

export function useSlidesDeck(): SlidesDeckValue {
  const deck = useContext(SlidesDeckContext);
  if (!deck) throw new Error("Distill slide used outside its deck");
  return deck;
}
