/**
 * The minimal view of a `repeat` of an inline dataset (m6.md 3.2): its replicas one after another,
 * each drawn as its template with the rows of one value. No layout, titles, roles or omitted text
 * yet. `range` draws `[from, to)` of the replicas; one that is not drawn registers nothing, so the
 * ready count does not wait for it.
 */
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { expandRepeat } from "@8sk-tty/distill-schema/internal";
import { type ReactNode, useMemo } from "react";
import type { SpanWidth } from "../../internal/contracts.ts";
import { useRenderContext } from "../../renderer/context.ts";
import { documentBlockIds, ReplicaProvider } from "../../renderer/replica.tsx";

export function Repeat({
  node,
  width,
  range,
  renderReplica,
}: {
  node: OkBlockNode;
  width: SpanWidth;
  range?: readonly [from: number, to: number];
  renderReplica: (node: OkBlockNode, width: SpanWidth) => ReactNode;
}) {
  const { document } = useRenderContext();
  const ids = useMemo(() => documentBlockIds(document.root), [document]);
  const block = node.block;
  const entry = block.type === "repeat" ? document.datasets[block.dataset!] : undefined;
  const expansion = useMemo(
    () =>
      block.type === "repeat" && entry?.status === "ok"
        ? expandRepeat(block, entry.dataset)
        : undefined,
    [block, entry],
  );
  if (block.type !== "repeat" || expansion === undefined || expansion === "pending") return null;
  const replicas = range ? expansion.replicas.slice(...range) : expansion.replicas;
  return replicas.map((replica) => (
    <ReplicaProvider
      key={replica.n}
      repeat={node}
      replica={replica}
      by={block.props.by}
      ids={ids}
    >
      {(template) => renderReplica(template, width)}
    </ReplicaProvider>
  ));
}
