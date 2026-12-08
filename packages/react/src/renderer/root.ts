import type { CSSProperties } from "react";
import type { Target } from "../types.ts";

/** The print root has no container-type (design ch.9); screen roots are the container the tier measures. */
export function rootStyle(target: Target): CSSProperties | undefined {
  return target === "print" ? undefined : { containerType: "inline-size" };
}
