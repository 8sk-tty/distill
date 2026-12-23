// The replicas of a `repeat` as the slides see them: the plan, the table facts and the slide sizes
// all address a replica by the node made here.
import type { Block, OkBlockNode, ParsedDocument } from "@8sk-tty/distill-schema";
import { expandRepeat, replicaBlock, type RepeatReplica } from "@8sk-tty/distill-schema/internal";
import { replicaBlockId, replicaPath } from "../../renderer/replica.tsx";

export type RepeatNodeBlock = Extract<Block, { type: "repeat" }>;

export interface SlideReplica extends RepeatReplica {
  /** The id and path the renderer draws the replica under; the title stands for its value. */
  node: OkBlockNode;
}

/**
 * Undefined when the replicas are not known: a url dataset without `values` whose `rows` have not
 * arrived, or a dataset that is not usable. `ids`: every id written in the document.
 */
export function slideReplicas(
  node: OkBlockNode,
  datasets: ParsedDocument["datasets"] | undefined,
  ids: ReadonlySet<string>,
  rows?: (datasetId: string) => readonly Record<string, unknown>[] | undefined,
): { replicas: SlideReplica[]; omitted: number } | undefined {
  const block = node.block as RepeatNodeBlock;
  const entry = datasets?.[block.dataset!];
  if (entry?.status !== "ok") return undefined;
  const expansion = expandRepeat(block, entry.dataset, rows?.(block.dataset!));
  if (expansion === "pending") return undefined;
  const template = replicaBlock(block);
  return {
    omitted: expansion.omitted,
    replicas: expansion.replicas.map((replica) => ({
      ...replica,
      node: {
        status: "ok",
        path: replicaPath(node.path, replica.n),
        block: {
          ...template,
          id: replicaBlockId(ids, block.id, replica.n),
          title: String(replica.value),
        },
        children: [],
      },
    })),
  };
}
