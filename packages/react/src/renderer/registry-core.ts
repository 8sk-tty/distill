/** React-free core of the registry (bun-tested): `defineBlock`, duplicate check, async lookup. */
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import type { ComponentType } from "react";
import type { z } from "zod";
import { isLeafBlockType, type BlockRegistry } from "../internal/contracts.ts";
import type { BlockComponentProps, BlockDefinition, DatasetState } from "../types.ts";

/**
 * Registers a custom block (design ch.4 "custom"). `props` is the Zod schema the document's
 * `props` must satisfy; `component` receives `BlockComponentProps` (design ch.13).
 */
export function defineBlock<S extends z.ZodType>(def: {
  name: string;
  props: S;
  component: ComponentType<BlockComponentProps<z.output<S>>>;
  async?: boolean;
}): BlockDefinition<S> {
  return { name: def.name, props: def.props, component: def.component, async: def.async ?? false };
}

export function buildCustomMap(custom: readonly BlockDefinition[]): Map<string, BlockDefinition> {
  const map = new Map<string, BlockDefinition>();
  for (const def of custom) {
    if (map.has(def.name))
      throw new Error(`Distill: custom block "${def.name}" is registered twice`);
    map.set(def.name, def);
  }
  return map;
}

/** Whether the block reports `reportSettled` itself (else it settles after its first commit). */
export function isAsyncBlock(
  registry: BlockRegistry,
  node: OkBlockNode,
  data: DatasetState | undefined,
): boolean {
  const b = node.block;
  if (b.type === "grid" || b.type === "switch") return false;
  if (b.type === "custom") return registry.custom.get(b.name)?.async ?? false;
  if (!isLeafBlockType(b.type)) return false;
  const a = registry.leaves[b.type].async;
  return typeof a === "function" ? a(node, data) : a;
}
