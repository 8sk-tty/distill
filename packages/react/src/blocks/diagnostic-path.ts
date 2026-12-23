import type { BlockNode, DiagnosticPath, OkBlockNode } from "@8sk-tty/distill-schema";
import { useCallback, useContext } from "react";
import { RenderContext } from "../renderer/context.ts";
import { nodePathToDiagnosticPath } from "../renderer/diagnostics.ts";
import { useReplica } from "../renderer/replica.tsx";
import type { RendererDiagnostic, RendererDiagnosticCode } from "../types.ts";

/** The first block with this id: a leaf block is not told its node. */
export function findBlockNode(node: BlockNode, blockId: string): OkBlockNode | undefined {
  if (node.status !== "ok") return undefined;
  if (node.block.id === blockId) return node;
  for (const child of node.children) {
    const found = findBlockNode(child, blockId);
    if (found !== undefined) return found;
  }
  return undefined;
}

/**
 * The diagnostic path of a field of one block: the node's structural path, then the field
 * ("root.children[2]" + "props", "src" → ["root", "children", 2, "props", "src"]), the same shape the
 * parser's diagnostics have. A leaf block is not told its node path, so it is found by block id; a
 * repeated id belongs to the first node (the others fall back as duplicate_id and never get here).
 * `report()` removes repeats by code + path, so every block needs its OWN path: a fixed path such as
 * ["props", "src"] would report only the first blocked image of a document. The screen tree and the
 * print copy share the path, so the copy's report is a repeat and is dropped.
 */
export function blockFieldPath(
  root: BlockNode,
  blockId: string,
  ...field: (string | number)[]
): DiagnosticPath {
  const path = findBlockNode(root, blockId)?.path;
  return [...(path === undefined ? [] : nodePathToDiagnosticPath(path)), ...field];
}

export interface BlockDiagnosticInput {
  code: RendererDiagnosticCode;
  /** The field the diagnostic is about, below the block ("props", "src"). */
  field: readonly (string | number)[];
  message: string;
}

/**
 * Reports a diagnostic of this block. Call it from an effect, never while rendering (R2). The
 * returned function changes only when the document or the block id does. The render context is read as
 * OPTIONAL: a block rendered on its own (a story, a unit test, no `<DistillRenderer>` around it) has
 * nowhere to report to, so the function does nothing instead of the block failing to render.
 */
export function useBlockDiagnostic(blockId: string): (input: BlockDiagnosticInput) => void {
  const context = useContext(RenderContext);
  const document = context?.document;
  const report = context?.report;
  // A replica is not a node of the document: its own path keeps its diagnostics apart.
  const replicaPath = useReplica()?.path;
  return useCallback(
    ({ code, field, message }: BlockDiagnosticInput) => {
      if (document === undefined || report === undefined) return;
      const diagnostic: RendererDiagnostic = {
        code,
        severity: "warning",
        category: "semantic",
        path:
          replicaPath === undefined
            ? blockFieldPath(document.root, blockId, ...field)
            : [...nodePathToDiagnosticPath(replicaPath), ...field],
        message,
        blockId,
      };
      report(diagnostic);
    },
    [document, report, blockId, replicaPath],
  );
}
