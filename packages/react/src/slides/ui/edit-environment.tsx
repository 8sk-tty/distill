// The edit form keeps a print preview of its block that is built outside the block's own environment.
// In a dashboard a parent section happens to supply one; a slide block and the notes panel have no
// parent block, so without this the preview throws. A block frame's own environment still wins.
import { useMemo, type ReactNode } from "react";
import type { BlockEnvironment } from "../../internal/contracts.ts";
import { useRenderContext } from "../../renderer/context.ts";
import { BlockEnvironmentContext } from "../../renderer/environment.ts";

const NOTHING_HIDDEN: readonly string[] = [];
const NOOP = () => {};

export function EditEnvironment({ children }: { children?: ReactNode }): ReactNode {
  const ctx = useRenderContext();
  const env = useMemo<BlockEnvironment>(
    () => ({
      width: { kind: "grid", span: 12 },
      scrollElement: ctx.scrollElement,
      messages: ctx.messages,
      dir: ctx.dir,
      density: ctx.density,
      domId: undefined,
      palette: ctx.palette,
      imageOrigins: ctx.imageOrigins,
      reviewBadge: ctx.reviewBadge,
      hiddenSeries: NOTHING_HIDDEN,
      setHiddenSeries: NOOP,
    }),
    [
      ctx.scrollElement,
      ctx.messages,
      ctx.dir,
      ctx.density,
      ctx.palette,
      ctx.imageOrigins,
      ctx.reviewBadge,
    ],
  );
  return (
    <BlockEnvironmentContext.Provider value={env}>{children}</BlockEnvironmentContext.Provider>
  );
}
