/**
 * Open / closed state of collapsible sections (m3.md 3.12). A section is collapsible when its props say
 * `collapsible: true` AND it has a title: the title is the heading that holds the toggle button, so an
 * untitled section has nothing to click and is always open (it is also left out of every accordion group).
 *
 * WHICH ONE WINS, `defaultOpen` or `state.openSections` (`isSectionOpen`):
 *  1. Outside a group: the state entry (a boolean) when there is one, else `defaultOpen` (default true).
 *  2. In an `accordionGroup` (a group spans the whole document): among the members that RENDER (below),
 *     if any has a `true` entry, the first such member in document order is the open one, together with the
 *     members of the group inside it (a `true` entry nested in it) and those around it (its ancestors, which
 *     must be open for it to show); every other member is closed, whatever its own entry or `defaultOpen`.
 *     Otherwise a member with a `false` entry is closed, and of the rest only the first `defaultOpen` member
 *     in document order is open.
 *  The static default ("the first defaultOpen member of a group") never reads the state entries: closing the
 *  open member must not open the next `defaultOpen` sibling.
 *
 * MEMBERS THAT RENDER. With a `view` (`{ mode, tier }`, what `Section` passes) a group counts only the
 * members that are drawn there: not a block hidden for the mode or by `layout.<tier>.hidden`, not a section
 * with nothing to show, not an unselected switch candidate (`state.switch`, or `printAs` in report mode).
 * Without a view every member counts. `applyOpenSection` has no view (the renderer state calls it with the
 * document only), so it never relies on the default of a view: see its comment.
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
 * The ids of the collapsible sections that render in `view`: the same rules the components use, so the
 * accordion counts what is on screen. Not cached: it reads the switch selection of the state, and a group
 * has a handful of members.
 */
function renderedSections(root: BlockNode, state: OpenState, view: SectionView): Set<string> {
  const { mode, tier } = view;
  const isStatic = isStaticOutput(mode, "screen");
  const found = new Set<string>();
  const walk = (node: BlockNode): void => {
    if (node.status !== "ok" || rendersNothing(node, mode, isStatic, tier)) return;
    if (collapsibleBlock(node)) found.add(node.block.id);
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

/** Whether `section` is open, given the group members that render (document order). */
function openInGroup(
  section: Collapsible,
  members: readonly Collapsible[],
  state: OpenState,
): boolean {
  const own = entryOf(state, section.id);
  if (!members.includes(section)) return own ?? section.defaultOpen;
  const trues = members.filter((m) => entryOf(state, m.id) === true);
  const [first] = trues;
  if (first) {
    // The first `true` and the `true` entries nested one inside the other below it: one open chain.
    const chain = [first];
    for (const t of trues.slice(1)) {
      if (t.ancestors.includes(chain[chain.length - 1]!.id)) chain.push(t);
    }
    if (chain.includes(section)) return true;
    // A member around the open one is open (its content is what shows), unless its entry says otherwise.
    return first.ancestors.includes(section.id) && own !== false;
  }
  if (own !== undefined) return own;
  return members.find((m) => m.defaultOpen) === section;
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
  if (section.group === undefined) return entryOf(state, sectionId) ?? section.defaultOpen;
  const all = groups.get(section.group) ?? [];
  const drawn = view ? renderedSections(root, state, view) : undefined;
  return openInGroup(section, drawn ? all.filter((m) => drawn.has(m.id)) : all, state);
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
