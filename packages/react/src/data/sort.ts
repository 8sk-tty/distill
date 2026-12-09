// Owner from stage 1: T1.4 (R4). Implemented in stage 0 because it is a pure function.
import { sanitizeTableSort } from "@8sk-tty/distill-schema";
import type { ResolveEffectiveSort } from "../internal/contracts.ts";

export const resolveEffectiveSort: ResolveEffectiveSort = (block, columns, stateSort) => {
  if (block.type !== "table") return [];
  const keys = columns.map((c) => c.key);
  const displayed =
    block.props?.columns && block.props.columns.length > 0 ? block.props.columns : keys;
  return sanitizeTableSort(displayed, stateSort ?? block.props?.defaultSort ?? []).sort;
};
