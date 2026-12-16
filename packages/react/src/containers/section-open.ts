/**
 * Open / closed state of collapsible sections (m3.md 3.12). A section is collapsible when its props say
 * `collapsible: true` AND it has a title: the title is the heading that holds the toggle button, so an
 * untitled section has nothing to click and is always open (it is also left out of every accordion group).
 *
 * WHICH ONE WINS, `defaultOpen` or `state.openSections` (`isSectionOpen`):
 *  1. Outside a group: the state entry (a boolean) when there is one, else `defaultOpen` (default true).
 *  2. In an `accordionGroup` (a group spans the whole document): if any member has a `true` entry, the
 *     first such member in document order is the open one and every other member is closed, whatever
 *     its own entry or `defaultOpen`. Otherwise a member with a `false` entry is closed, and of the
 *     rest only the first `defaultOpen` member in document order is open.
 *  The static default ("the first defaultOpen member of a group") reads the document only, never the
 *  state: closing the open member must not open the next `defaultOpen` sibling.
 *
 * `ctx.openSectionFor(sectionId, defaultOpen)` of the render context is NOT this function: it is the
 * plain "state entry, else this default" reader, with no knowledge of groups. The `Section` component
 * uses `isSectionOpen`. To REVEAL a block (T6), call `openPathFor(document, blockId)` and then
 * `ctx.setOpenSection(id, true)` for each id (or `applyOpenPath` on a state).
 *
 * Lookup tables are `Map`s keyed by ids that come from the document, never plain objects.
 */
import type { BlockNode, ParsedDocument } from "@8sk-tty/distill-schema";
import type { DistillState } from "../types.ts";

interface Collapsible {
  id: string;
  group: string | undefined;
  defaultOpen: boolean;
  /** Whether this section is open when the state says nothing (the document alone decides). */
  openByDefault: boolean;
}

interface Collected {
  /** Collapsible sections by block id (the first node of a repeated id wins), in document order. */
  byId: ReadonlyMap<string, Collapsible>;
  /** Members of each group, in document order. */
  groups: ReadonlyMap<string, readonly Collapsible[]>;
}

const cache = new WeakMap<BlockNode, Collected>();

/** The section block of a collapsible section (props say so and it has a title), else undefined. */
function collapsibleBlock(node: BlockNode) {
  if (node.status !== "ok") return undefined;
  const { block } = node;
  if (block.type !== "section") return undefined;
  const props = (block.props ?? {}) as {
    collapsible?: unknown;
    defaultOpen?: unknown;
    accordionGroup?: unknown;
  };
  return props.collapsible === true && !!block.title?.trim() ? { block, props } : undefined;
}

function collect(root: BlockNode): Collected {
  const hit = cache.get(root);
  if (hit) return hit;
  const byId = new Map<string, Collapsible>();
  const members = new Map<string, Collapsible[]>();
  const visit = (node: BlockNode): void => {
    if (node.status !== "ok") return;
    const found = collapsibleBlock(node);
    if (found && !byId.has(found.block.id)) {
      const { props } = found;
      const group = typeof props.accordionGroup === "string" ? props.accordionGroup : undefined;
      const defaultOpen = props.defaultOpen !== false;
      const entry: Collapsible = {
        id: found.block.id,
        group,
        defaultOpen,
        openByDefault: defaultOpen,
      };
      byId.set(entry.id, entry);
      if (group !== undefined) {
        const list = members.get(group) ?? [];
        // The first defaultOpen member of a group is the only one open by default.
        entry.openByDefault = defaultOpen && !list.some((m) => m.defaultOpen);
        list.push(entry);
        members.set(group, list);
      }
    }
    for (const child of node.children) visit(child);
  };
  visit(root);
  const collected: Collected = { byId, groups: members };
  cache.set(root, collected);
  return collected;
}

/** What this file reads of the renderer state. */
type OpenState = Pick<DistillState, "openSections">;

const entryOf = (state: OpenState, id: string): boolean | undefined => {
  const raw: unknown =
    state.openSections && Object.hasOwn(state.openSections, id)
      ? state.openSections[id]
      : undefined;
  return typeof raw === "boolean" ? raw : undefined;
};

/** Whether the section shows its content. An id that is not a collapsible section is always open. */
export function isSectionOpen(root: BlockNode, state: OpenState, sectionId: string): boolean {
  const { byId, groups } = collect(root);
  const section = byId.get(sectionId);
  if (!section) return true;
  const own = entryOf(state, sectionId);
  if (section.group === undefined) return own ?? section.defaultOpen;
  const winner = groups.get(section.group)?.find((m) => entryOf(state, m.id) === true);
  if (winner) return winner.id === sectionId;
  return own === undefined ? section.openByDefault : own;
}

/**
 * Sets `openSections[sectionId]`. Opening a section of an accordion group writes an explicit `false`
 * for every other member that holds a `true` or is open by default, so neither a stale entry nor
 * `defaultOpen` can keep a sibling open. Closing writes the section's own `false`, plus a `false` for a
 * member that is open by default and was only shut by this section's `true`. Returns the same
 * object when nothing changes, and when `sectionId` is not a collapsible section of the document.
 */
export function applyOpenSection(
  state: DistillState,
  document: ParsedDocument,
  sectionId: string,
  open: boolean,
): DistillState {
  const { byId, groups } = collect(document.root);
  const section = byId.get(sectionId);
  if (!section) return state;
  if (isSectionOpen(document.root, state, sectionId) === open) return state;
  const next: Record<string, boolean> = { ...state.openSections, [sectionId]: open };
  if (section.group !== undefined)
    for (const member of groups.get(section.group) ?? []) {
      if (member.id === sectionId) continue;
      const entry = entryOf(state, member.id);
      // Written for every other member that the static default would open (or that holds a `true`), not
      // only for those open right now: such a member is shut by the group rule alone, so without its own
      // `false` it comes back as soon as the section that shuts it is closed again.
      if (entry === true || (entry === undefined && member.openByDefault)) next[member.id] = false;
    }
  return { ...state, openSections: next };
}

/**
 * The ids of the collapsible sections that must be open to show the block `blockId`, outermost first.
 * The section that is the block itself is not in its own path (its heading shows while it is closed),
 * and a section that is not collapsible is skipped. A repeated id belongs to its first node; an unknown
 * id gives an empty path.
 */
export function openPathFor(document: ParsedDocument, blockId: string): readonly string[] {
  const path: string[] = [];
  const find = (node: BlockNode): boolean => {
    if (node.status !== "ok") return false;
    if (node.block.id === blockId) return true;
    const own = collapsibleBlock(node)?.block.id;
    if (own !== undefined) path.push(own);
    for (const child of node.children) if (find(child)) return true;
    if (own !== undefined) path.pop();
    return false;
  };
  return find(document.root) ? path : [];
}

/** `applyOpenSection(…, true)` for every section of `openPathFor`: the state that shows `blockId`. */
export function applyOpenPath(
  state: DistillState,
  document: ParsedDocument,
  blockId: string,
): DistillState {
  return openPathFor(document, blockId).reduce(
    (acc, id) => applyOpenSection(acc, document, id, true),
    state,
  );
}
