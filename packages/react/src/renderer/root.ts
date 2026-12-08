import type { BlockNode } from "@8sk-tty/distill-schema";
import type { CSSProperties } from "react";
import type { EffectiveMode, SpanWidth } from "../internal/contracts.ts";
import { resolveSpan } from "../layout/index.ts";
import type { Target, Tier } from "../types.ts";

/** The print root has no container-type (design ch.9); screen roots are the container the tier measures. */
export function rootStyle(target: Target): CSSProperties | undefined {
  return target === "print" ? undefined : { containerType: "inline-size" };
}

/** Width the root node gets (an invalid root only shows a fallback: full row). */
export function rootWidth(node: BlockNode, mode: EffectiveMode, tier: Tier): SpanWidth {
  return node.status === "ok" ? resolveSpan(node.block.layout, mode, tier) : { kind: "grid", span: 12 };
}
