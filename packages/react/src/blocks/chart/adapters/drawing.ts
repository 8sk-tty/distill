// What one of the plots of this directory hands to the built-in adapter: what has to be in the DOM before the drawing
// counts as final (`isPainted`), and the chart element itself.
import type { ReactElement } from "react";
import type { AxisId } from "../plan.ts";

export interface Drawing {
  /** How many series groups there must be; 0 = nothing to paint, so no shape is waited for either. */
  groups: number;
  render(state: {
    animate: boolean;
    /** Zoomed-out print only: the width of the y axis (`measureZoomedAxisWidths`). */
    yAxisWidths: Partial<Record<AxisId, number>> | undefined;
  }): ReactElement;
}
