// The replicas of a `repeat` as the slides see them: the plan, the table facts and the slide sizes
// all address a replica by the node made here.
import type { Block, Dataset, OkBlockNode, ParsedDocument } from "@8sk-tty/distill-schema";
import { expandRepeat, replicaBlock, type RepeatReplica } from "@8sk-tty/distill-schema/internal";
import { replicaBlockId, replicaPath } from "../../renderer/replica.tsx";
import type { PlanInput } from "./types.ts";

export type RepeatNodeBlock = Extract<Block, { type: "repeat" }>;

export interface SlideReplica extends RepeatReplica {
  /** The id, path and title the renderer draws the replica with. */
  node: OkBlockNode;
}

/**
 * The title `blocks/repeat` writes on a replica: its value as the column `by` formats it. The value
 * as text without a formatter.
 */
export function replicaTitle(
  value: RepeatReplica["value"],
  dataset: { columns?: Dataset["columns"] },
  by: string,
  format?: PlanInput["formatCell"],
): string {
  const column = dataset.columns?.find((c) => c.key === by);
  return format && column ? format(value, column) : String(value);
}

type Expansion = { replicas: SlideReplica[]; omitted: number };

/** The last expansion of a repeat and what it was made from: a plan asks for it once per probe. */
const expansions = new WeakMap<OkBlockNode, { from: readonly unknown[]; result: Expansion }>();

/**
 * Undefined when the replicas are not known: a url dataset without `values` whose `rows` have not
 * arrived, or a dataset that is not usable. `ids`: every id written in the document.
 */
export function slideReplicas(
  node: OkBlockNode,
  datasets: ParsedDocument["datasets"] | undefined,
  ids: ReadonlySet<string>,
  rows?: (datasetId: string) => readonly Record<string, unknown>[] | undefined,
  format?: PlanInput["formatCell"],
): Expansion | undefined {
  const block = node.block as RepeatNodeBlock;
  const entry = datasets?.[block.dataset!];
  if (entry?.status !== "ok") return undefined;
  const read = rows?.(block.dataset!);
  const from = [entry.dataset, read, ids, format];
  const last = expansions.get(node);
  if (last && last.from.every((value, i) => value === from[i])) return last.result;
  const expansion = expandRepeat(block, entry.dataset, read);
  if (expansion === "pending") return undefined;
  const template = replicaBlock(block);
  const result: Expansion = {
    omitted: expansion.omitted,
    replicas: expansion.replicas.map((replica) => ({
      ...replica,
      node: {
        status: "ok",
        path: replicaPath(node.path, replica.n),
        block: {
          ...template,
          id: replicaBlockId(ids, block.id, replica.n),
          title: replicaTitle(replica.value, entry.dataset, block.props.by, format),
        },
        children: [],
      },
    })),
  };
  expansions.set(node, { from, result });
  return result;
}
