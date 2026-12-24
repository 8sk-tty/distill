/**
 * The address of one replica of a `repeat` in the React tree (m6.md 3.2). Replicas share the
 * template's block, so each one is drawn as a node of its own: a block id no block of the document
 * has and a node path below the repeat's. Everything keyed by one of the two (DOM id, React key,
 * ready key, request key, table facts, slide sizes, diagnostics) is then per replica without
 * knowing about repeats. State is the exception: it lives in `state.repeat[repeatId][n]`, and the
 * scope shows it to the frame under the replica's block id. What leaves the library (click, event,
 * diagnostic, host slot) names the repeat, never the id made here.
 */
import type { Block } from "@8sk-tty/distill-schema";
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import { replicaBlock, type RepeatReplica, replicaState } from "@8sk-tty/distill-schema/internal";
import { createContext, type ReactNode, useCallback, useContext, useMemo } from "react";
import type { RendererDiagnostic } from "../types.ts";
import type { BlockClickEvent, DistillErrorEvent } from "../types.ts";
import { BlockClickContext } from "./block-click.ts";
import { RenderContext, useRenderContext } from "./context.ts";

export interface ReplicaScope extends RepeatReplica {
  /** The column that splits the rows. */
  by: string;
  /** The replica as a node of its own: the template's block under its block id and node path. */
  node: OkBlockNode;
  blockId: string;
  path: string;
}

export const ReplicaContext = createContext<ReplicaScope | undefined>(undefined);

/** The replica the caller is drawn in, if any. */
export function useReplica(): ReplicaScope | undefined {
  return useContext(ReplicaContext);
}

/** Every id written in the document. */
export function documentBlockIds(root: BlockNode): ReadonlySet<string> {
  const ids = new Set<string>();
  const visit = (node: BlockNode): void => {
    const id = node.status === "ok" ? node.block.id : node.id;
    if (id !== undefined) ids.add(id);
    if (node.status === "ok") for (const child of node.children) visit(child);
  };
  visit(root);
  return ids;
}

/**
 * `<repeatId>#<n>`, which two replicas can never share (`n` is what follows the last `#`). An
 * authored block may be written that way: `~` is then added until no block of the document has it.
 */
export function replicaBlockId(ids: ReadonlySet<string>, repeatId: string, n: number): string {
  let id = `${repeatId}#${n}`;
  while (ids.has(id)) id += "~";
  return id;
}

/** The block a node draws: the template of a `repeat`, otherwise itself. */
export const drawnBlock = (block: Block): Block =>
  block.type === "repeat" ? (block.props.template as Block) : block;

/** A node path no node of a document has: a repeat has no children. */
export const replicaPath = (repeatPath: string, n: number): string =>
  `${repeatPath}.replicas[${n - 1}]`;

/** The repeat's path, of a replica's path or of any other. */
export const withoutReplica = (path: string): string => path.replace(/\.replicas\[\d+\]$/, "");

export function ReplicaProvider({
  repeat,
  replica,
  by,
  ids,
  title,
  children,
}: {
  repeat: OkBlockNode;
  replica: RepeatReplica;
  by: string;
  ids: ReadonlySet<string>;
  /** The replica's value as text: it is the replica's block title. */
  title: string;
  children: (node: OkBlockNode) => ReactNode;
}) {
  const ctx = useRenderContext();
  const { repeatId, n } = replica;
  const blockId = replicaBlockId(ids, repeatId, n);
  const path = replicaPath(repeat.path, n);
  const node = useMemo<OkBlockNode | undefined>(
    () =>
      repeat.block.type === "repeat"
        ? {
            status: "ok",
            path,
            block: { ...replicaBlock(repeat.block), id: blockId, title },
            children: [],
          }
        : undefined,
    [repeat, path, blockId, title],
  );
  const own = replicaState(ctx.state.repeat, { repeatId, n });
  const state = useMemo(
    () => ({
      ...ctx.state,
      sort: own?.sort ? { [blockId]: own.sort } : {},
      hiddenSeries: own?.hiddenSeries ? { [blockId]: own.hiddenSeries } : {},
    }),
    [ctx.state, own, blockId],
  );
  const { setReplicaSort, setReplicaHiddenSeries, blockDomId } = ctx;
  const setSort = useCallback<typeof ctx.setSort>(
    (_id, sort) => setReplicaSort(repeatId, n, sort),
    [setReplicaSort, repeatId, n],
  );
  const setHiddenSeries = useCallback<typeof ctx.setHiddenSeries>(
    (_id, names) => setReplicaHiddenSeries(repeatId, n, names),
    [setReplicaHiddenSeries, repeatId, n],
  );
  const click = useContext(BlockClickContext);
  const { value: replicaValue } = replica;
  const replicaClick = useMemo(
    () =>
      click &&
      ((event: BlockClickEvent) =>
        click({ ...event, blockId: repeatId, repeat: { index: n, value: replicaValue } })),
    [click, repeatId, n, replicaValue],
  );
  const { emit: rootEmit, report: rootReport } = ctx;
  const named = useCallback(
    <T extends { blockId?: string | undefined }>(told: T): T =>
      told.blockId === blockId ? { ...told, blockId: repeatId } : told,
    [blockId, repeatId],
  );
  // An event may carry diagnostics of its own (a chart adapter reports that way).
  const emit = useCallback(
    (event: DistillErrorEvent) =>
      rootEmit(
        event.kind === "diagnostics"
          ? { ...event, diagnostics: event.diagnostics.map(named) }
          : "blockId" in event
            ? named(event)
            : event,
      ),
    [rootEmit, named],
  );
  const report = useCallback(
    (diagnostic: RendererDiagnostic) => rootReport(named(diagnostic)),
    [rootReport, named],
  );
  // The print tree has no DOM ids: then the repeat has none, and neither has the replica.
  const repeatDomId = blockDomId(repeatId, repeat.path);
  const domId = repeatDomId === undefined ? undefined : `${repeatDomId}-r${n}`;
  const value = {
    ...ctx,
    state,
    setSort,
    setHiddenSeries,
    emit,
    report,
    blockDomId: (id: string) => (id === blockId ? domId : blockDomId(id)),
  };
  if (!node) return null;
  const scope: ReplicaScope = { ...replica, by, blockId, path, node };
  return (
    <ReplicaContext.Provider value={scope}>
      <BlockClickContext.Provider value={replicaClick}>
        <RenderContext.Provider value={value}>{children(node)}</RenderContext.Provider>
      </BlockClickContext.Provider>
    </ReplicaContext.Provider>
  );
}
