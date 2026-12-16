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
 * members that are drawn there: not a block hidden for the mode or by `layout.<tier>.hidden`, not a section
 * with nothing to show, not an unselected switch candidate (`state.switch`, or `printAs` in report mode),
 * and not a section inside one that is closed (a closed section mounts none of its blocks). A member is
 * closed or open by this same rule, so "drawn" and "open" depend on each other; `drawnSections` settles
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
 */
import type { BlockNode, ParsedDocument } from "@8sk-tty/distill-schema";
import type { EffectiveMode } from "../internal/contracts.ts";
import { visibleNodes } from "../layout/visible.ts";
import type { DistillState, Tier } from "../types.ts";
import { isStaticOutput, rendersNothing, resolveSwitch } from "./switch-logic.ts";
import type { Control, PrintAs } from "./switch-logic.ts";

interface Collapsible {
  id: string;
  group: string | undefined;
  defaultOpen: boolean;
  /** Ids of the collapsible sections that contain this one (any group), outermost first. */
  ancestors: readonly string[];
}

interface Collected {
  /** Collapsible sections by block id (the first node of a repeated id wins), in document order. */
  byId: ReadonlyMap<string, Collapsible>;
  /** Members of each group, in document order. */
  groups: ReadonlyMap<string, readonly Collapsible[]>;
}

/** Where a section is drawn: decides which members of its group render. */
export interface SectionView {
  mode: EffectiveMode;
  tier: Tier;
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
  const visit = (node: BlockNode, ancestors: readonly string[]): void => {
    if (node.status !== "ok") return;
    const found = collapsibleBlock(node);
    let inside = ancestors;
    if (found && !byId.has(found.block.id)) {
      const { props } = found;
      const entry: Collapsible = {
        id: found.block.id,
        group: typeof props.accordionGroup === "string" ? props.accordionGroup : undefined,
        defaultOpen: props.defaultOpen !== false,
        ancestors,
      };
      byId.set(entry.id, entry);
      if (entry.group !== undefined) {
        const list = members.get(entry.group) ?? [];
        list.push(entry);
        members.set(entry.group, list);
      }
      inside = [...ancestors, entry.id];
    }
    for (const child of node.children) visit(child, inside);
  };
  visit(root, []);
  const collected: Collected = { byId, groups: members };
  cache.set(root, collected);
  return collected;
}

/** What this file reads of the renderer state. */
type OpenState = Pick<DistillState, "openSections"> & Partial<Pick<DistillState, "switch">>;

const entryOf = (state: OpenState, id: string): boolean | undefined => {
  const raw: unknown =
    state.openSections && Object.hasOwn(state.openSections, id)
      ? state.openSections[id]
      : undefined;
  return typeof raw === "boolean" ? raw : undefined;
};

/**
 * The ids of the collapsible sections drawn in `view`, given the sections that are `closed` (their blocks
 * are not mounted, so nothing inside them is drawn; the closed section itself is). The same rules the
 * components use, so the accordion counts what is on screen.
 */
function walkDrawn(
  root: BlockNode,
  state: OpenState,
  view: SectionView,
  closed: ReadonlySet<string>,
): Set<string> {
  const { mode, tier } = view;
  const isStatic = isStaticOutput(mode, "screen");
  const found = new Set<string>();
  const walk = (node: BlockNode): void => {
    if (node.status !== "ok" || rendersNothing(node, mode, isStatic, tier)) return;
    if (collapsibleBlock(node)) {
      found.add(node.block.id);
      if (closed.has(node.block.id)) return;
    }
    if (node.block.type !== "switch") {
      for (const child of node.children) walk(child);
      return;
    }
    const id = node.block.id;
    const output = resolveSwitch({
      childNodes: visibleNodes(node.children, mode, tier),
      allChildren: node.children,
      mode,
      tier,
      isStatic,
      props: node.block.props as { control: Control; printAs?: PrintAs; defaultValue?: string },
      stateId: state.switch && Object.hasOwn(state.switch, id) ? state.switch[id] : undefined,
    });
    for (const cell of output?.plan.cells ?? []) walk(cell.candidate.node);
  };
  walk(root);
  return found;
}

/**
 * The open chain of a group (`members` in document order; `held` says which ids have a `true` entry): the
 * first member that is held, then the held members nested one inside the other below it. Empty when
 * nothing is held. The one definition of "which `true` entries count": `openInGroup` reads the state with
 * it, and the state sanitizer drops the held entries that are not in it.
 */
function openChain(
  members: readonly Collapsible[],
  held: (id: string) => boolean,
): readonly Collapsible[] {
  const [first, ...rest] = members.filter((m) => held(m.id));
  if (!first) return [];
  const chain = [first];
  for (const t of rest) {
    if (t.ancestors.includes(chain[chain.length - 1]!.id)) chain.push(t);
  }
  return chain;
}

/** Whether `section` is open, given the group members that render (document order). */
function openInGroup(
  section: Collapsible,
  members: readonly Collapsible[],
  state: OpenState,
): boolean {
  const own = entryOf(state, section.id);
  if (!members.includes(section)) return own ?? section.defaultOpen;
  const chain = openChain(members, (id) => entryOf(state, id) === true);
  if (chain.length > 0) {
    if (chain.includes(section)) return true;
    // A member around any link of the chain is open (its content is what shows), unless its entry says
    // otherwise: A > B > C with entries for A and C only keeps B open.
    return own !== false && chain.some((link) => link.ancestors.includes(section.id));
  }
  if (own !== undefined) return own;
  return members.find((m) => m.defaultOpen) === section;
}

/** `section`'s answer: its own entry or default, or its group's rule over the members in `drawn`. */
function isOpenIn(
  section: Collapsible,
  groups: Collected["groups"],
  state: OpenState,
  drawn: ReadonlySet<string> | undefined,
): boolean {
  if (section.group === undefined) return entryOf(state, section.id) ?? section.defaultOpen;
  const all = groups.get(section.group) ?? [];
  return openInGroup(section, drawn ? all.filter((m) => drawn.has(m.id)) : all, state);
}

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((id) => b.has(id));

/**
 * The collapsible sections drawn in `view`. A section is drawn when its blocks are visible and every
 * collapsible section around it is open; whether a section is open depends on which members of its group
 * are drawn. Start from "every closed section hides nothing", then repeat: close what the drawn members
 * say is closed, walk again without descending into it, until the drawn set stops changing. It settles
 * within the nesting depth. The loop is capped at the number of sections, so two groups that nest in each
 * other cannot loop for ever (the last walk is used).
 */
function settleDrawn(root: BlockNode, state: OpenState, view: SectionView): ReadonlySet<string> {
  const { byId, groups } = collect(root);
  let drawn = walkDrawn(root, state, view, new Set());
  for (let round = 0; round < byId.size; round++) {
    const closed = new Set<string>();
    for (const section of byId.values()) {
      if (drawn.has(section.id) && !isOpenIn(section, groups, state, drawn)) closed.add(section.id);
    }
    const next = walkDrawn(root, state, view, closed);
    if (sameSet(next, drawn)) break;
    drawn = next;
  }
  return drawn;
}

const MAX_VIEWS_PER_ROOT = 16;
const drawnCache = new WeakMap<BlockNode, Map<string, ReadonlySet<string>>>();

/**
 * `settleDrawn`, kept per document and per view. The answer reads the mode and the tier, the switch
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
    state.switch ?? null,
    state.openSections ?? null,
  ]);
  let views = drawnCache.get(root);
  if (!views) drawnCache.set(root, (views = new Map()));
  const hit = views.get(key);
  if (hit) return hit;
  const drawn = settleDrawn(root, state, view);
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
  const { byId, groups } = collect(root);
  const section = byId.get(sectionId);
  if (!section) return true;
  const drawn = view && section.group !== undefined ? drawnSections(root, state, view) : undefined;
  return isOpenIn(section, groups, state, drawn);
}

/** Whether `id` is a collapsible section of the tree (a titled `collapsible` section): one that has an open state. */
export function isCollapsibleSection(root: BlockNode, id: string): boolean {
  return collect(root).byId.has(id);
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
  const { byId, groups } = collect(root);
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
  const { byId, groups } = collect(document.root);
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
