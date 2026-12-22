import type { BlockNode } from "@8sk-tty/distill-schema";
import type { ReactNode } from "react";
import { useRenderContext } from "./context.ts";
import { BlockFrame } from "./block-frame.tsx";
import { rootWidth } from "./root.ts";

/**
 * mode="slides", in place of the root frames of `RendererBody`. A stub: the same node tree, unpaged.
 * The slide planner and the stage replace the body of this component.
 */
export function SlidesView({ nodes }: { nodes: readonly BlockNode[] }): ReactNode {
  const ctx = useRenderContext();
  return nodes.map((n) => (
    <BlockFrame key={n.path} node={n} width={rootWidth(ctx.mode, ctx.tier)} />
  ));
}
