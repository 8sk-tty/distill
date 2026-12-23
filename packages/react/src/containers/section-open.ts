/**
 * Open / closed state of collapsible sections (m3.md 3.12). A section is collapsible when its props say
 * `collapsible: true` AND it has a title: the title is the heading that holds the toggle button, so an
 * untitled section has nothing to click and is always open (it is also left out of every accordion group).
 *
 * WHICH ONE WINS, `defaultOpen` or `state.openSections` (`isSectionOpen`):
 *  1. Outside a group: the state entry (a boolean) when there is one, else `defaultOpen` (default true).
 *  2. In an `accordionGroup` (a group spans the whole document): among the members that RENDER (below),
 *     if any has a `true` entry, the first such member in document order starts the OPEN CHAIN: it and the
 *     members with a `true` entry nested one inside the other below it (`openChain`). The chain is open,
 *     and so is every member around any link of the chain (its ancestors must be open for the chain to
 *     show) unless its own entry is `false`. Every other member is closed, whatever its own entry or
 *     `defaultOpen`. With no `true` entry a member with a `false` entry is closed, and of the rest only the
 *     first `defaultOpen` member in document order is open.
 *  The static default ("the first defaultOpen member of a group") never reads the state entries: closing the
 *  open member must not open the next `defaultOpen` sibling.
 *  The state sanitizer (`renderer/state.ts`) keeps the `true` entries that this rule honours when it reads
 *  every member, as `applyOpenSection` does (`ignoredOpenEntries`, the same `openChain`, no view), so it
 *  never cuts a chain that `applyOpenSection` made. It has no view, so it cannot know which members a given
 *  tier draws: with `{a: true, b: true}` where `a` is hidden at the current tier, the viewed rule opens `b`
 *  but the sanitizer drops `b`. A click cannot make that state (`applyOpenSection` writes `false` for the
 *  other members); only a host-supplied state can.
 *
 * MEMBERS THAT RENDER. With a `view` (`{ mode, tier }`, what `Section` passes) a group counts only the
 * members that are drawn there: not a block hidden for the mode or by `layout.<tier>.hidden` (or by its
 * `when`, when the view carries filter values), not a section
 * with nothing to show, not an unselected switch candidate (`state.switch`, or `printAs` in report mode),
 * and not a section inside one that is closed (a closed section mounts none of its blocks). A member is
 * closed or open by this same rule, so "drawn" and "open" depend on each other; `settleDrawn` settles
 * them by repeating the walk until the drawn set stops changing (a few rounds at most, capped, so two
 * groups that nest in each other cannot loop). Without a view every member counts. `applyOpenSection` has
 * no view (the renderer state calls it with the document only), so it never relies on the default of a
 * view: see its comment.
 *
 * `ctx.openSectionFor(sectionId, defaultOpen)` of the render context is NOT this function: it is the
 * plain "state entry, else this default" reader, with no knowledge of groups. The `Section` component
 * uses `isSectionOpen`. To REVEAL a block (T6), call `openPathFor(document, blockId)` and then
 * `ctx.setOpenSection(id, true)` for each id (or `applyOpenPath` on a state).
 *
 * Lookup tables are `Map`s keyed by ids that come from the document, never plain objects.
 *
 * The rule of rule 1 and 2 and the walk over what renders are in the schema package (`getInitialQueries`
 * applies them too); this file keeps what changes the state and the per view cache.
 */
import type { BlockNode, ParsedDocument } from "@8sk-tty/distill-schema";
import {
  collapsibleBlock,
  collectCollapsibles,
  entryOf,
  isOpenIn,
  openChain,
  settleDrawn,
  type Collapsible,
  type OpenState,
  type SectionView,
} from "@8sk-tty/distill-schema/internal";
import type { DistillState } from "../types.ts";
import { rendersNothing } from "./switch-logic.ts";

export type { SectionView };

const MAX_VIEWS_PER_ROOT = 16;
const drawnCache = new WeakMap<BlockNode, Map<string, ReadonlySet<string>>>();

/**
 * `settleDrawn`, kept per document and per view. The answer reads the mode, the tier and the filter
 * values of the view, the switch
 * selection (which candidate is drawn) and `openSections` (which sections are closed, so what is inside is
 * not drawn); nothing else of the state. The key is the values, not object identity, so a host that
 * rebuilds an equal state hits the cache and one that mutates a state in place does not read a stale set.
 * Every `Section` of a group asks once per render, so a document is walked once per view and not once per
 * grouped section.
 */
function drawnSections(root: BlockNode, state: OpenState, view: SectionView): ReadonlySet<string> {
  const key = JSON.stringify([
    view.mode,
    view.tier,
    view.values ?? null,
    state.switch ?? null,
    state.openSections ?? null,
  ]);
  let views = drawnCache.get(root);
  if (!views) drawnCache.set(root, (views = new Map()));
  const hit = views.get(key);
  if (hit) return hit;
  const drawn = settleDrawn(root, state, view, rendersNothing);
  if (views.size >= MAX_VIEWS_PER_ROOT) views.clear();
  views.set(key, drawn);
  return drawn;
}

/**
 * Whether the section shows its content. An id that is not a collapsible section is always open. Pass the
 * `view` the section is drawn in so an accordion group counts only the members that render there.
 */
export function isSectionOpen(
  root: BlockNode,
  state: OpenState,
  sectionId: string,
  view?: SectionView,
): boolean {
  const { byId, groups } = collectCollapsibles(root);
  const section = byId.get(sectionId);
  if (!section) return true;
  const drawn = view && section.group !== undefined ? drawnSections(root, state, view) : undefined;
  return isOpenIn(section, groups, state, drawn);
}

/** Whether `id` is a collapsible section of the tree (a titled `collapsible` section): one that has an open state. */
export function isCollapsibleSection(root: BlockNode, id: string): boolean {
  return collectCollapsibles(root).byId.has(id);
}

/**
 * The `true` entries of `held` that an accordion group does not honour: the held members that are not in
 * the open chain of their group (`openChain` over every member, with no view: the sanitizer has none).
 * In document order. `by` is the first open member of the group, the one that keeps the others out.
 */
export function ignoredOpenEntries(
  root: BlockNode,
  held: (id: string) => boolean,
): { id: string; group: string; by: string }[] {
  const { byId, groups } = collectCollapsibles(root);
  const chains = new Map<string, readonly Collapsible[]>();
  const ignored: { id: string; group: string; by: string }[] = [];
  for (const section of byId.values()) {
    const { group } = section;
    if (group === undefined || !held(section.id)) continue;
    let chain = chains.get(group);
    if (!chain) chains.set(group, (chain = openChain(groups.get(group) ?? [], held)));
    if (!chain.includes(section)) ignored.push({ id: section.id, group, by: chain[0]!.id });
  }
  return ignored;
}

/**
 * Sets `openSections[sectionId]`. It has no view (the renderer calls it with the document only), so what
 * it writes must hold at every width and selection:
 * - Opening a section of an accordion group writes an explicit `false` for every other member that holds a
 *   `true` or has `defaultOpen` and no entry. Not only the first `defaultOpen` member: which one is first
 *   depends on what renders, and a member that is hidden or unselected now comes back later.
 * - Closing a member that held a `true` does the same, so the members it had shut do not reappear. Closing
 *   any other member writes only its own `false`.
 * - Ancestors and descendants of the section in the same group are left as they are: an ancestor has to stay
 *   open around the section, and a descendant that is open stays open inside it (`isSectionOpen` reads the
 *   chain).
 * It returns the same object when the entries already hold what it would write, and when `sectionId` is not
 * a collapsible section of the document. It never decides from a default: the same entry can be the default
 * in one view and not in another, and a click on a section that is shut on screen must always take effect.
 * The entries are built with `Object.fromEntries`, so an id named `__proto__` is an own entry.
 */
export function applyOpenSection(
  state: DistillState,
  document: ParsedDocument,
  sectionId: string,
  open: boolean,
): DistillState {
  const { byId, groups } = collectCollapsibles(document.root);
  const section = byId.get(sectionId);
  if (!section) return state;
  const entries = new Map<string, boolean>();
  for (const [key, value] of Object.entries(state.openSections ?? {})) {
    if (typeof value === "boolean") entries.set(key, value);
  }
  let changed = false;
  const write = (id: string, value: boolean) => {
    if (entryOf(state, id) !== value) changed = true;
    entries.set(id, value);
  };
  const heldOpen = entryOf(state, sectionId) === true;
  write(sectionId, open);
  if (section.group !== undefined && (open || heldOpen))
    for (const member of groups.get(section.group) ?? []) {
      if (member.id === sectionId) continue;
      if (member.ancestors.includes(sectionId) || section.ancestors.includes(member.id)) continue;
      const entry = entryOf(state, member.id);
      if (entry === true || (entry === undefined && member.defaultOpen)) write(member.id, false);
    }
  if (!changed) return state;
  return { ...state, openSections: Object.fromEntries(entries) };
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
