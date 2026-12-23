/**
 * Which collapsible sections are open and drawn (m3.md 3.12; the rule itself is described in the react
 * package's `containers/section-open.ts`). The renderer and `getInitialQueries` share it.
 */
import {
  effectivePrintAs,
  isStaticOutput,
  offeredCandidates,
  rendersNothing,
  selectedCandidate,
  shownCandidates,
  visibleNodes,
  type Control,
  type PrintAs,
  type Tier,
} from "./drawn.ts";
import type { Mode } from "./layout.ts";
import type { BlockNode, OkBlockNode } from "./parse.ts";
import type { FilterState } from "./query.ts";

export interface Collapsible {
  id: string;
  group: string | undefined;
  defaultOpen: boolean;
  /** Ids of the collapsible sections that contain this one (any group), outermost first. */
  ancestors: readonly string[];
}

export interface Collected {
  /** Collapsible sections by block id (the first node of a repeated id wins), in document order. */
  byId: ReadonlyMap<string, Collapsible>;
  /** Members of each group, in document order. */
  groups: ReadonlyMap<string, readonly Collapsible[]>;
}

/** Where a section is drawn: decides which members of its group render. */
export interface SectionView {
  mode: Mode;
  tier: Tier;
  /** Checked filter values; `when` is not read without them. */
  values?: FilterState | undefined;
}

const cache = new WeakMap<BlockNode, Collected>();

/** The section block of a collapsible section (props say so and it has a title), else undefined. */
export function collapsibleBlock(node: BlockNode) {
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

export function collectCollapsibles(root: BlockNode): Collected {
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
export interface OpenState {
  openSections?: Record<string, boolean> | undefined;
  switch?: Record<string, string> | undefined;
}

export const entryOf = (state: OpenState, id: string): boolean | undefined => {
  const raw: unknown =
    state.openSections && Object.hasOwn(state.openSections, id)
      ? state.openSections[id]
      : undefined;
  return typeof raw === "boolean" ? raw : undefined;
};

/**
 * Walks the blocks drawn in `view`, calling `draw` for each. A `closed` section is drawn itself; its
 * blocks are not. A switch draws its selected candidate, or what `printAs` says in static output.
 * Returns the ids of the collapsible sections that were reached.
 */
export function walkDrawn(
  root: BlockNode,
  state: OpenState,
  view: SectionView,
  closed: ReadonlySet<string>,
  nothing: typeof rendersNothing = rendersNothing,
  draw?: (node: OkBlockNode) => void,
): Set<string> {
  const { mode, tier, values } = view;
  const isStatic = isStaticOutput(mode, "screen");
  const found = new Set<string>();
  const walk = (node: BlockNode): void => {
    if (node.status !== "ok" || nothing(node, mode, isStatic, tier, values)) return;
    draw?.(node);
    if (collapsibleBlock(node)) {
      found.add(node.block.id);
      if (closed.has(node.block.id)) return;
    }
    if (node.block.type !== "switch") {
      for (const child of node.children) walk(child);
      return;
    }
    const id = node.block.id;
    const props = node.block.props as {
      control: Control;
      printAs?: PrintAs;
      defaultValue?: string;
    };
    const candidates = offeredCandidates(
      visibleNodes(node.children, mode, tier, values),
      mode,
      isStatic,
      tier,
      values,
    );
    const stateId = state.switch && Object.hasOwn(state.switch, id) ? state.switch[id] : undefined;
    const selected = selectedCandidate(candidates, stateId, props.defaultValue);
    if (!selected) return;
    const printAs = effectivePrintAs(props, node.children, mode, isStatic, values);
    for (const c of shownCandidates(candidates, selected, isStatic, printAs)) walk(c.node);
  };
  walk(root);
  return found;
}

/**
 * The open chain of a group (`members` in document order; `held` says which ids have a `true` entry): the
 * first member that is held, then the held members nested one inside the other below it. Empty when
 * nothing is held. The one definition of "which `true` entries count": `openInGroup` reads the state with
 * it, and `cleanOpenSections` drops the held entries that are not in it.
 */
export function openChain(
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
export function isOpenIn(
  section: Collapsible,
  groups: Collected["groups"],
  state: OpenState,
  drawn: ReadonlySet<string> | undefined,
): boolean {
  if (section.group === undefined) return entryOf(state, section.id) ?? section.defaultOpen;
  const all = groups.get(section.group) ?? [];
  return openInGroup(section, drawn ? all.filter((m) => drawn.has(m.id)) : all, state);
}

/** An entry of `openSections` that does not count, and why. */
export type DroppedOpenEntry =
  | { id: string; reason: "not_boolean" | "not_collapsible" }
  | { id: string; reason: "not_in_chain"; group: string; by: string };

/**
 * The entries of `openSections` that fit the document: booleans for collapsible sections and, per
 * accordion group, only the `true` entries of its open chain (`openChain` over every member: there is
 * no view here). The renderer's state sanitizer and `getInitialQueries` both read the state through
 * this. The entries are a `Map`, so an id named `__proto__` stays an own entry. `dropped` lists the
 * unfit entries in input order, then those outside a chain in document order (`by` is the first open
 * member of the group, the one that keeps the others out).
 */
export function cleanOpenSections(
  root: BlockNode,
  raw: object,
): { entries: Map<string, boolean>; dropped: DroppedOpenEntry[] } {
  const { byId, groups } = collectCollapsibles(root);
  const entries = new Map<string, boolean>();
  const dropped: DroppedOpenEntry[] = [];
  for (const [id, open] of Object.entries(raw)) {
    if (typeof open !== "boolean") dropped.push({ id, reason: "not_boolean" });
    else if (!byId.has(id)) dropped.push({ id, reason: "not_collapsible" });
    else entries.set(id, open);
  }
  const held = (id: string) => entries.get(id) === true;
  const chains = new Map<string, readonly Collapsible[]>();
  const outside: DroppedOpenEntry[] = [];
  for (const section of byId.values()) {
    const { id, group } = section;
    if (group === undefined || !held(id)) continue;
    let chain = chains.get(group);
    if (!chain) chains.set(group, (chain = openChain(groups.get(group) ?? [], held)));
    if (!chain.includes(section))
      outside.push({ id, reason: "not_in_chain", group, by: chain[0]!.id });
  }
  for (const entry of outside) entries.delete(entry.id);
  return { entries, dropped: [...dropped, ...outside] };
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
export function settleDrawn(
  root: BlockNode,
  state: OpenState,
  view: SectionView,
  nothing: typeof rendersNothing = rendersNothing,
): ReadonlySet<string> {
  const { byId, groups } = collectCollapsibles(root);
  let drawn = walkDrawn(root, state, view, new Set(), nothing);
  for (let round = 0; round < byId.size; round++) {
    const closed = new Set<string>();
    for (const section of byId.values()) {
      if (drawn.has(section.id) && !isOpenIn(section, groups, state, drawn)) closed.add(section.id);
    }
    const next = walkDrawn(root, state, view, closed, nothing);
    if (sameSet(next, drawn)) break;
    drawn = next;
  }
  return drawn;
}
