// The built-in adapter draws every chart type of the schema since M4, so the "no adapter draws this type" path has no
// document of its own any more. These take `scatter` out of the built-in list to stand in for such a type.
import { RECHARTS_CHART_TYPES } from "../../src/blocks/chart/registry.ts";

/** Takes `scatter` out; call the returned function to put it back. */
export function hideScatter(): () => void {
  const list = RECHARTS_CHART_TYPES as unknown as string[];
  const at = list.indexOf("scatter");
  if (at < 0) return () => {};
  list.splice(at, 1);
  return () => void list.splice(at, 0, "scatter");
}

export function withoutScatter<T>(run: () => T): T {
  const restore = hideScatter();
  try {
    return run();
  } finally {
    restore();
  }
}
