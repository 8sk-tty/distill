import type { BlockNode } from "@8sk-tty/distill-schema";

/** Test-only node builders (the parser is not needed to test layout logic). */
export function okNode(
  id: string,
  extra: Record<string, unknown> = {},
  children: BlockNode[] = [],
): BlockNode {
  return {
    status: "ok",
    path: `root.children[${id}]`,
    block: { id, type: "markdown", props: { content: id }, ...extra },
    children,
  } as unknown as BlockNode;
}

export function invalidNode(path: string, extra: { id?: string; title?: string } = {}): BlockNode {
  return {
    status: "invalid",
    path,
    reason: "block_invalid",
    message: "bad",
    ...extra,
  } as unknown as BlockNode;
}
