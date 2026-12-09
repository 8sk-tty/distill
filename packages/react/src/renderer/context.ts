import { createContext, useContext } from "react";
import type { RenderContextValue } from "../internal/contracts.ts";

export const RenderContext = createContext<RenderContextValue | null>(null);

export function useRenderContext(): RenderContextValue {
  const ctx = useContext(RenderContext);
  if (!ctx) throw new Error("Distill internals used outside <DistillRenderer>");
  return ctx;
}
