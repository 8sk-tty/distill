// The `chart_adapter_error` of one chart, once per adapter: the Renderer's reporter keeps one diagnostic per code and
// path, which would drop the error of a second adapter the host swaps in. The claim is the one of the render events,
// shared by the screen tree and the print copy.
import { useCallback, useContext } from "react";
import { RenderContext } from "../../renderer/context.ts";
import { nodePathToDiagnosticPath } from "../../renderer/diagnostics.ts";
import { InternalsContext } from "../../renderer/internals.ts";
import { useReplica } from "../../renderer/replica.tsx";
import { blockFieldPath } from "../diagnostic-path.ts";
import type { ChartAdapter } from "./adapter.ts";
import { adapterIdentity } from "./registry.ts";

/** Call the returned function from an effect or `componentDidCatch`, never while rendering. */
export function useAdapterError(
  blockId: string,
  adapter: ChartAdapter | undefined,
): (message: string) => void {
  const context = useContext(RenderContext);
  const internals = useContext(InternalsContext);
  const replicaPath = useReplica()?.path;
  const identity = adapter === undefined ? "" : adapterIdentity(adapter);
  return useCallback(
    (message: string) => {
      if (context === null || internals === null) return;
      const path =
        replicaPath === undefined
          ? blockFieldPath(context.document.root, blockId, "props")
          : [...nodePathToDiagnosticPath(replicaPath), "props"];
      const claim = `adapter:${identity}:${JSON.stringify(path)}`;
      if (!internals.claimRenderEvent(internals.documentVersion, claim)) return;
      context.emit({
        kind: "diagnostics",
        diagnostics: [
          {
            code: "chart_adapter_error",
            severity: "warning",
            category: "semantic",
            path,
            message,
            blockId,
          },
        ],
      });
    },
    [context, internals, replicaPath, blockId, identity],
  );
}
