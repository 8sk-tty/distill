import type { ReactNode } from "react";

/**
 * Isolates text of unknown direction (a cell value, a name, an id) from the direction of what
 * surrounds it, so a right-to-left value inside a left-to-right row (or the reverse) keeps its
 * own order and does not reorder the punctuation next to it. Table cells and labels that show
 * data wrap their text in this; fixed UI text does not need it.
 */
export function Bdi({ children }: { children: ReactNode }) {
  return <bdi>{children}</bdi>;
}
