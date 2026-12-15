import type { OkBlockNode } from "@8sk-tty/distill-schema";
import type { BlockComponentProps } from "../types.ts";

/**
 * The public `BlockComponentProps` of a block: exactly these keys reach custom blocks (design
 * ch.13). Built-in blocks may additionally read `useBlockEnvironment()`; custom ones never do.
 */
export function buildBlockProps(
  node: OkBlockNode,
  common: Omit<BlockComponentProps<unknown>, "block">,
  /** From the overlay: merged over the block's `props` (a provisional edit shows its text this way). */
  propsOverride?: Readonly<Record<string, unknown>>,
): BlockComponentProps<unknown> {
  const b = node.block;
  const own = "props" in b ? b.props : undefined;
  const props =
    propsOverride === undefined
      ? own
      : { ...(own as Record<string, unknown> | undefined), ...propsOverride };
  return {
    ...common,
    block: {
      id: b.id,
      type: b.type,
      title: b.title,
      description: b.description,
      dataset: b.dataset,
      props,
    },
  } as BlockComponentProps<unknown>;
}
