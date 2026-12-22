import type { BlockNode } from "@8sk-tty/distill-schema";
import type { EffectiveMode } from "../internal/contracts.ts";
import { orderInPlace } from "../layout/order.ts";
import { visibleNodes } from "../layout/visible.ts";
import type { Target, Tier } from "../types.ts";

export type Control = "tabs" | "select" | "segmented";
export type PrintAs = "all" | "current" | "hide";

export interface Candidate {
  /** The child block id (the node path for an invalid node without an id). */
  id: string;
  label: string;
  node: BlockNode;
  /** false for an invalid node: it can be shown (as a fallback) but is never a default. */
  usable: boolean;
}

/** A title counts only when it is a non-empty string after trim (an empty title is not a name). */
function hasText(title: string | undefined): title is string {
  return title !== undefined && title.trim() !== "";
}

/**
 * Accessible name of the tabs / select: the `label` prop, else the block title, else its id. A blank
 * value (empty or whitespace only) is not a name, so it never reaches `aria-label`.
 */
export function switchLabel(
  label: string | undefined,
  title: string | undefined,
  id: string,
): string {
  if (hasText(label)) return label;
  return hasText(title) ? title : id;
}

/** Candidate name: the child `title` when it has text, else its `id` (an invalid node without either: its path). */
export function candidateLabel(node: BlockNode): string {
  if (node.status === "ok") return hasText(node.block.title) ? node.block.title : node.block.id;
  if (hasText(node.title)) return node.title;
  return node.id ?? node.path;
}

/** Candidates are exactly the (already visibility-filtered, R3) children, in order. */
export function candidatesOf(childNodes: readonly BlockNode[]): Candidate[] {
  const taken = new Set<string>();
  return childNodes.map((node) => {
    const own = node.status === "ok" ? node.block.id : (node.id ?? node.path);
    // The parser invalidates both blocks of a duplicate id but keeps the id: the later candidate falls back
    // to its path so ids stay unique (documents without duplicates keep their ids, state is unchanged).
    const id = taken.has(own) ? node.path : own;
    taken.add(id);
    return { id, label: candidateLabel(node), node, usable: node.status === "ok" };
  });
}

/**
 * The shown candidate: the one in state, else `defaultValue`, else the first usable candidate
 * (the parser's `switch_default_not_found` promises "the first usable candidate"; with only
 * invalid candidates, the first). A stale id (gone, hidden) or an unknown / unusable
 * `defaultValue` falls through. Never written back into state: it is computed on every render.
 */
export function selectedCandidate(
  candidates: readonly Candidate[],
  stateId: string | undefined,
  defaultValue: string | undefined,
): Candidate | undefined {
  const fromState = stateId === undefined ? undefined : candidates.find((c) => c.id === stateId);
  if (fromState) return fromState;
  const fromDefault =
    defaultValue === undefined
      ? undefined
      : candidates.find((c) => c.id === defaultValue && c.usable);
  if (fromDefault) return fromDefault;
  return candidates.find((c) => c.usable) ?? candidates[0];
}

/**
 * Default `printAs` (design ch.9): `all` for tabs with 5 or fewer candidates, `current` for a select
 * or for tabs with 6 or more. Uses the DECLARED control (segmented counts as tabs), never the
 * narrow-screen downgrade, and a count that ignores the tier (`effectivePrintAs`), so a printed
 * result does not change with the screen width.
 */
export function defaultPrintAs(control: Control, count: number): "all" | "current" {
  return control === "select" || count >= 6 ? "current" : "all";
}

export function printAsOf(
  props: { control: Control; printAs?: PrintAs | undefined },
  count: number,
): PrintAs {
  return props.printAs ?? defaultPrintAs(props.control, count);
}

/**
 * The `printAs` in effect for a switch. The default counts the candidates that render something
 * with no tier, so `layout.*.hidden` does not change it: `children` are all the declared ones, not
 * those already filtered for a tier.
 */
function effectivePrintAs(
  props: { control: Control; printAs?: PrintAs | undefined },
  children: readonly BlockNode[],
  mode: EffectiveMode,
  isStatic: boolean,
): PrintAs {
  return printAsOf(props, offeredCandidates(children, mode, isStatic).length);
}

const switchChildren = new WeakMap<BlockNode, Map<string, readonly BlockNode[]>>();

/**
 * All the declared children of the switch `id` (a container component only gets the ones visible at
 * its tier). The parser keeps the ids of valid blocks unique.
 */
export function declaredChildren(root: BlockNode, id: string): readonly BlockNode[] | undefined {
  let byId = switchChildren.get(root);
  if (!byId) {
    const found = new Map<string, readonly BlockNode[]>();
    const walk = (node: BlockNode) => {
      if (node.status !== "ok") return;
      if (node.block.type === "switch") found.set(node.block.id, node.children);
      node.children.forEach(walk);
    };
    walk(root);
    switchChildren.set(root, (byId = found));
  }
  return byId.get(id);
}

/** The control shown on screen: narrow is always a select; `segmented` (reserved) is rendered as tabs. */
export function chooseControl(control: Control, tier: Tier): "tabs" | "select" {
  if (tier === "narrow" || control === "select") return "select";
  return "tabs";
}

/**
 * Report (also on screen) and every print target have nothing to operate: `printAs` applies. Slides
 * are the exception, in print too: a switch is one block showing its selected candidate (m4.md 3.1).
 */
export function isStaticOutput(mode: EffectiveMode, target: Target): boolean {
  return mode === "report" || (target === "print" && mode !== "slides");
}

const LEAF_TYPES: ReadonlySet<string> = new Set([
  "kpi_grid",
  "chart",
  "table",
  "insight",
  "markdown",
]);

/**
 * Whether a candidate renders its own title: a titled built-in leaf block does (in its Card), a titled
 * section does (its heading), an invalid node does (in its fallback). Other containers and custom blocks
 * do not, and an untitled candidate has none.
 * In `printAs: "all"` the switch adds a heading only for candidates that do not.
 */
export function candidateShowsOwnTitle(node: BlockNode): boolean {
  if (node.status === "invalid") return hasText(node.title);
  const { type, title } = node.block;
  return hasText(title) && (LEAF_TYPES.has(type) || type === "section");
}

export interface SwitchCellPlan {
  candidate: Candidate;
  /** Screen only: the cell is the panel of the control (role tabpanel / group). */
  panel: boolean;
  /** `printAs: "all"` only, and only when the candidate shows no title of its own. */
  heading: boolean;
}

export interface SwitchPlan {
  /** What sits above the cells: the control, the 「表示中：…」 note, or nothing. */
  top: "tabs" | "select" | "current" | "none";
  cells: SwitchCellPlan[];
}

/**
 * One structure for every output: `top` + keyed cells in ONE container. The selected candidate is a cell
 * with the same key (its node path) on screen, in `current` and in `all`, so switching output never
 * remounts it. Only the attributes of the cell and the extra cells around it change.
 */
export function planSwitch(input: {
  candidates: readonly Candidate[];
  selected: Candidate;
  props: { control: Control; printAs?: PrintAs | undefined };
  isStatic: boolean;
  tier: Tier;
  /** `effectivePrintAs`; without it the default counts `candidates`. */
  printAs?: PrintAs;
}): SwitchPlan {
  const { candidates, selected, props, isStatic, tier } = input;
  if (candidates.length === 0) return { top: "none", cells: [] };
  if (!isStatic)
    return {
      top: chooseControl(props.control, tier),
      cells: [{ candidate: selected, panel: true, heading: false }],
    };
  const printAs = input.printAs ?? printAsOf(props, candidates.length);
  if (printAs === "hide") return { top: "none", cells: [] };
  if (printAs === "current")
    return { top: "current", cells: [{ candidate: selected, panel: false, heading: false }] };
  return {
    top: "none",
    cells: candidates.map((candidate) => ({
      candidate,
      panel: false,
      heading: !candidateShowsOwnTitle(candidate.node),
    })),
  };
}

export function isPageBreak(node: BlockNode): boolean {
  return node.status === "ok" && node.block.type === "page_break";
}

/**
 * The ONE recursive rule for "this node renders nothing in this output", shared by `Switch` (which
 * candidates are offered) and `planGrid` (which cells exist before pairing):
 * - a block hidden for the mode, or by the `hidden` override of `tier` (print ignores it). Section
 *   numbering passes no tier, because numbers never depend on it (ADR 0002 D-4);
 * - a `page_break` on a dashboard screen (print keeps it);
 * - a grid, a stack or a section whose visible children are all page breaks or render nothing (or
 *   that has none): a `page_break` is not content. Print still honours it (`holdsPageBreak`);
 * - a switch that offers no candidate, or has `printAs: "hide"` in static output.
 * An invalid node renders its fallback, so it never counts as empty.
 */
export function rendersNothing(
  node: BlockNode,
  mode: EffectiveMode,
  isStatic: boolean,
  tier?: Tier,
): boolean {
  if (node.status !== "ok") return false;
  if (visibleNodes([node], mode, tier).length === 0) return true;
  // Slides draw no page break: the slide planner reads it from the node list (`orderWithBreaks`).
  if (node.block.type === "page_break")
    return mode === "slides" || (mode === "dashboard" && tier !== "print");
  if (node.block.type === "grid" || node.block.type === "stack" || node.block.type === "section") {
    // ADR 0002 D-4; a fallback child is content.
    return !node.children.some(
      (child) => !isPageBreak(child) && !rendersNothing(child, mode, isStatic, tier),
    );
  }
  if (node.block.type !== "switch") return false;
  if (offeredCandidates(node.children, mode, isStatic, tier).length === 0) return true;
  // The default is never "hide".
  return (
    isStatic && mode !== "slides" && (node.block.props as { printAs?: PrintAs }).printAs === "hide"
  );
}

/**
 * Whether a node that renders nothing still asks print for a page break where it sits: it is, or
 * holds, a `page_break` that would print. A `page_break` is nothing as a switch candidate, and of the
 * other candidates only `printAs: "all"` prints more than the selected one.
 */
export function holdsPageBreak(node: BlockNode, mode: EffectiveMode, tier?: Tier): boolean {
  if (node.status !== "ok" || visibleNodes([node], mode, tier).length === 0) return false;
  const { type } = node.block;
  if (type === "page_break") return true;
  // On slides a break inside a horizontal stack or a switch candidate does nothing (m4.md 3.1).
  if (
    mode === "slides" &&
    type === "stack" &&
    (node.block.props as { direction?: string } | undefined)?.direction === "horizontal"
  )
    return false;
  if (type === "grid" || type === "stack" || type === "section")
    return node.children.some((child) => holdsPageBreak(child, mode, tier));
  if (type !== "switch" || mode === "slides") return false;
  const props = node.block.props as { control: Control; printAs?: PrintAs };
  return (
    effectivePrintAs(props, node.children, mode, true) === "all" &&
    node.children.some((child) => !isPageBreak(child) && holdsPageBreak(child, mode, tier))
  );
}

/**
 * The candidates a switch offers (tabs, options, selection): the children that render something here.
 * A `page_break` is never one: it means nothing as a candidate.
 */
export function offeredCandidates(
  childNodes: readonly BlockNode[],
  mode: EffectiveMode,
  isStatic: boolean,
  tier?: Tier,
): Candidate[] {
  return candidatesOf(
    childNodes.filter((node) => !isPageBreak(node) && !rendersNothing(node, mode, isStatic, tier)),
  );
}

/**
 * The children of a switch in the order it shows them: the candidates take part in `order` like grid
 * cells (`orderInPlace`), and the children that are no candidate (empty, hidden, a `page_break`) stay
 * where they are written. Screen and print share this one rule and this one set of children, but
 * they read different keys: a dashboard screen sorts by `layout.dashboard.order`, print by
 * `layout.report.order`, and narrow / medium have their own `order`. So only a dashboard at the wide
 * tier and its print, with equal keys, are promised the same relative order.
 *
 * The set that takes part is decided as the screen of this mode draws it (`isStaticOutput(mode,
 * "screen")`), not by the output: a nested `printAs: "hide"` switch is drawn on a dashboard screen but
 * not in print, and it keeps its slot in both, so it cannot make the two sort different sets. The
 * candidates that are actually offered are still chosen by the output (`resolveSwitch`).
 */
export function switchSequence(
  childNodes: readonly BlockNode[],
  mode: EffectiveMode,
  tier: Tier,
): BlockNode[] {
  const isStatic = isStaticOutput(mode, "screen");
  return orderInPlace(
    childNodes,
    (node) => !isPageBreak(node) && !rendersNothing(node, mode, isStatic, tier),
    mode,
    tier,
  );
}

/**
 * What a switch shows: the offered candidates (they follow `order` like grid cells), the selected
 * one and the cells. The default selection ignores `order`: it is taken in document order, so it is
 * the same at every width and in print. Undefined when nothing is offered. The component and the page break
 * calculation both use it, so they agree on what prints: `sequence` is every child in the order of
 * `switchSequence`, for the page breaks that sit between candidates. `childNodes` are the ones visible at
 * the tier; `allChildren` are the declared ones, for `printAs`.
 */
export function resolveSwitch(input: {
  childNodes: readonly BlockNode[];
  allChildren: readonly BlockNode[];
  mode: EffectiveMode;
  tier: Tier;
  isStatic: boolean;
  props: { control: Control; printAs?: PrintAs | undefined; defaultValue?: string | undefined };
  stateId: string | undefined;
}):
  | {
      candidates: Candidate[];
      selected: Candidate;
      plan: SwitchPlan;
      printAs: PrintAs;
      sequence: BlockNode[];
    }
  | undefined {
  const { childNodes, allChildren, mode, tier, isStatic, props, stateId } = input;
  const sequence = switchSequence(childNodes, mode, tier);
  const candidates = offeredCandidates(sequence, mode, isStatic, tier);
  // By node, not by id: a duplicate id is replaced according to the displayed sequence.
  const inDocumentOrder = [...candidates].sort(
    (a, b) => childNodes.indexOf(a.node) - childNodes.indexOf(b.node),
  );
  const selected = selectedCandidate(inDocumentOrder, stateId, props.defaultValue);
  if (!selected) return undefined;
  const printAs = effectivePrintAs(props, allChildren, mode, isStatic);
  return {
    candidates,
    selected,
    plan: planSwitch({ candidates, selected, props, isStatic, tier, printAs }),
    printAs,
    sequence,
  };
}

/** 「表示中：{label}」 with the placeholder replaced inline (a function replacer: `$` in a label is literal). */
export function currentCandidateText(template: string, label: string): string {
  return template.replace("{label}", () => label);
}
