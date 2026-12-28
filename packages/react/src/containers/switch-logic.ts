/**
 * What a switch shows and offers. Which candidates there are, which one is selected and what
 * prints is decided in the schema package (shared with `getInitialQueries`, re-exported here); the
 * control, the cells and the order on screen are this file's.
 */
import type { BlockNode } from "@8sk-tty/distill-schema";
import {
  effectivePrintAs,
  hasText,
  isPageBreak,
  isStaticOutput,
  offeredCandidates,
  printAsOf,
  rendersNothing,
  selectedCandidate,
  shownCandidates,
  type Candidate,
  type Control,
  type PrintAs,
} from "@8sk-tty/distill-schema/internal";
import type { EffectiveMode } from "../internal/contracts.ts";
import { orderInPlace } from "../layout/order.ts";
import type { FilterState, Tier } from "../types.ts";

export {
  candidateLabel,
  candidatesOf,
  defaultPrintAs,
  holdsPageBreak,
  isPageBreak,
  isStaticOutput,
  offeredCandidates,
  printAsOf,
  rendersNothing,
  selectedCandidate,
  type Candidate,
  type Control,
  type PrintAs,
} from "@8sk-tty/distill-schema/internal";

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

const LEAF_TYPES: ReadonlySet<string> = new Set([
  "kpi_grid",
  "chart",
  "table",
  "insight",
  "markdown",
  "callout",
]);

/**
 * Whether a candidate renders its own title: a titled built-in leaf block does (in its Card), a titled
 * section does (its heading), a titled repeat does (its group's heading, or the pending template's),
 * an invalid node does (in its fallback). Other containers and custom blocks do not, and an untitled
 * candidate has none.
 * In `printAs: "all"` the switch adds a heading only for candidates that do not.
 */
export function candidateShowsOwnTitle(node: BlockNode): boolean {
  if (node.status === "invalid") return hasText(node.title);
  const { type, title } = node.block;
  return hasText(title) && (LEAF_TYPES.has(type) || type === "section" || type === "repeat");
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
    cells: shownCandidates(candidates, selected, isStatic, printAs).map((candidate) => ({
      candidate,
      panel: false,
      heading: !candidateShowsOwnTitle(candidate.node),
    })),
  };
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
  values?: FilterState,
): BlockNode[] {
  const isStatic = isStaticOutput(mode, "screen");
  return orderInPlace(
    childNodes,
    (node) => !isPageBreak(node) && !rendersNothing(node, mode, isStatic, tier, values),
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
  /** Checked filter values; `when` is not read without them. */
  values?: FilterState | undefined;
}):
  | {
      candidates: Candidate[];
      selected: Candidate;
      plan: SwitchPlan;
      printAs: PrintAs;
      sequence: BlockNode[];
    }
  | undefined {
  const { childNodes, allChildren, mode, tier, isStatic, props, stateId, values } = input;
  const sequence = switchSequence(childNodes, mode, tier, values);
  const candidates = offeredCandidates(sequence, mode, isStatic, tier, values);
  // By node, not by id: a duplicate id is replaced according to the displayed sequence.
  const inDocumentOrder = [...candidates].sort(
    (a, b) => childNodes.indexOf(a.node) - childNodes.indexOf(b.node),
  );
  const selected = selectedCandidate(inDocumentOrder, stateId, props.defaultValue);
  if (!selected) return undefined;
  const printAs = effectivePrintAs(props, allChildren, mode, isStatic, values);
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
