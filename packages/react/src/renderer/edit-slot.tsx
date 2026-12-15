/**
 * The edit button, menu and form of a block (T6 replaces the body). STUB from C2a: it only reports
 * `edit_handler_missing` once when `editable` is set without `onBlockEdit` (screen tree only).
 *
 * Conditions of the edit UI (m3.md §3.17): `editable` && `onBlockEdit` && mode report/dashboard &&
 * target !== "print" && not presenting. The print tree has `editable: false`, so it never shows it.
 */
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { useEffect } from "react";
import type { BlockOverlay } from "../internal/contracts.ts";
import { useRenderContext } from "./context.ts";

export function useEditSlot(
  _node: OkBlockNode,
): Pick<BlockOverlay, "propsOverride" | "replaceContent" | "actions"> {
  const { editable, onBlockEdit, report, target } = useRenderContext();
  const missing = editable && onBlockEdit === undefined && target === "screen";
  useEffect(() => {
    if (!missing) return;
    report({
      code: "edit_handler_missing",
      severity: "warning",
      category: "semantic",
      path: ["props", "onBlockEdit"],
      message: "`editable` is set but `onBlockEdit` is not: the edit UI is not shown.",
    });
  }, [missing, report]);
  return {};
}
