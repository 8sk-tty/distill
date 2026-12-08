/**
 * Renderer-internal context (not part of `contracts.ts`): what the frame needs besides
 * `RenderContextValue`. The offscreen print copy provides its own value (purpose "print").
 */
import { createContext, useContext } from "react";
import type { DataRequest } from "../internal/contracts.ts";

export interface RendererInternals {
  /** Seam decision 8: the data purpose of this tree (see `dataPurpose()`). */
  dataPurpose: DataRequest["purpose"];
  /** Names of the resolvers the host gave (by name, not identity). */
  resolverKeys: ReadonlySet<string>;
  /** Changes with the parsed document; resets failed block boundaries. */
  documentVersion: number;
  readyTimeout: number;
  /** The document's `minRenderer` when this renderer is older than it (a banner shows), else undefined. */
  minRendererNeeded: string | undefined;
  /**
   * Renderer-level guard for `{kind:"render"}` events: true the first time for a (document
   * version, node path). Shared by the screen tree and the print copy (which spreads internals).
   */
  claimRenderEvent(documentVersion: number, nodePath: string): boolean;
  /** The host's `className` for the root; the print copy root carries it too. */
  className: string | undefined;
}

export const InternalsContext = createContext<RendererInternals | null>(null);

export function useInternals(): RendererInternals {
  const v = useContext(InternalsContext);
  if (!v) throw new Error("Distill internals used outside <DistillRenderer>");
  return v;
}

/** On the wrapper of the offscreen print copy (seam decision 6). */
export const PRINT_COPY_ATTR = "data-distill-print-copy";
