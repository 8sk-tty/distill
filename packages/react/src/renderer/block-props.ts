import type { OkBlockNode } from "@8sk-tty/distill-schema";
import type { BlockComponentProps } from "../types.ts";

/**
 * The public `BlockComponentProps` of a block: exactly these keys reach custom blocks (design
 * ch.13). Built-in blocks may additionally read `useBlockEnvironment()`; custom ones never do.
 */
export function buildBlockProps(
  node: OkBlockNode,
  common: Omit<BlockComponentProps<unknown>, "block">,
): BlockComponentProps<unknown> {
  const b = node.block;
  return {
    ...common,
    block: {
      id: b.id,
      type: b.type,
      title: b.title,
      description: b.description,
      dataset: b.dataset,
      props: "props" in b ? b.props : undefined,
    },
  } as BlockComponentProps<unknown>;
}
