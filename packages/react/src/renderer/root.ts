import type { CSSProperties } from "react";
import type { EffectiveMode, SpanWidth } from "../internal/contracts.ts";
import { resolveSpan } from "../layout/index.ts";
import type { Target, Tier } from "../types.ts";

/** The print root has no container-type (design ch.9); screen roots are the container the tier measures. */
export function rootStyle(target: Target): CSSProperties | undefined {
  return target === "print" ? undefined : { containerType: "inline-size" };
}

/**
 * Width of the root node: always the full row. `resolveSpan(undefined, ...)` ignores the root's
 * own `layout.colSpan`, so a root that has one is still the whole document.
 */
export function rootWidth(mode: EffectiveMode, tier: Tier): SpanWidth {
  return resolveSpan(undefined, mode, tier);
}
