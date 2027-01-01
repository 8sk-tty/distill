/**
 * Renderer-internal context (not part of `contracts.ts`): what the frame needs besides
 * `RenderContextValue`. The offscreen print copy provides its own value (purpose "print").
 */
import { createContext, useContext } from "react";
import type { DataRequest, ResolveRootThemeInput } from "../internal/contracts.ts";
import type { AnimatedPoints } from "../blocks/chart/logic.ts";
import type { BlockEdit } from "../types.ts";

export interface RendererInternals {
  /** Tables fetch every row up to `print.maxRows` (`DataRequest.complete`): slides. */
  completeTables?: boolean;
  /** Seam decision 8: the data purpose of this tree (see `dataPurpose()`). */
  dataPurpose: DataRequest["purpose"];
  /** Names of the resolvers the host gave (by name, not identity). */
  resolverKeys: ReadonlySet<string>;
  /** Changes with the parsed document; resets failed block boundaries. */
  documentVersion: number;
  readyTimeout: number;
  /** `limits.maxPointsPerChart`: a chart with more points is not drawn (m9.md 3.4). */
  maxPointsPerChart: number;
  /** `limits.maxInsightItems`: a list of an insight stops there (m10-rc5.md 3.2). */
  maxInsightItems: number;
  /** `limits.maxSlides`: the slides stop there (m10-rc3.md 2.3). */
  maxSlides: number;
  /** How many points a chart of this document may have to animate; undefined without a document. */
  animated: AnimatedPoints | undefined;
  /** The document's `minRenderer` when this renderer is older than it (a banner shows), else undefined. */
  minRendererNeeded: string | undefined;
  /**
   * Renderer-level guard for `{kind:"render"}` events: true the first time for a (document
   * version, node path). Shared by the screen tree and the print copy (which spreads internals).
   */
  claimRenderEvent(documentVersion: number, nodePath: string): boolean;

  // ----- v0.3 (M3 C2a) -----

  /** Names of the `cursorResolvers` the host gave (by name, not identity), like `resolverKeys`. */
  cursorResolverKeys: ReadonlySet<string>;
  /** Names of the `rowsResolvers` the host gave (rc.2), like `resolverKeys`. */
  rowsResolverKeys: ReadonlySet<string>;
  /**
   * The theme inputs, so the print copy can call `resolveRootTheme({ ...themeInput, target: "print" })`
   * itself. `palette` is compared by value.
   */
  themeInput: Omit<ResolveRootThemeInput, "target">;
  /**
   * Edits the host has accepted whose document has not arrived yet (block id → edit), cleared
   * whenever `documentVersion` changes. BOTH trees read it: print shows the saved text, the
   * provisional one included. Written through `setProvisionalEdit` only. The edit slot stores, per block, one
   * entry that stands for every operation accepted so far (edit/registry.ts `chainEdit`).
   */
  provisionalEdits: ReadonlyMap<string, BlockEdit>;
  /** Sets (or, with `undefined`, clears) the provisional edit of a block. */
  setProvisionalEdit(blockId: string, edit: BlockEdit | undefined): void;
}

export const InternalsContext = createContext<RendererInternals | null>(null);

export function useInternals(): RendererInternals {
  const v = useContext(InternalsContext);
  if (!v) throw new Error("Distill internals used outside <DistillRenderer>");
  return v;
}

/** On the wrapper of the offscreen print copy (seam decision 6). */
export const PRINT_COPY_ATTR = "data-distill-print-copy";
