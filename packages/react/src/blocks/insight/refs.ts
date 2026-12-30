/**
 * What an insight ref shows (m3.md 3.13): its display name, whether it is a button, and in print the
 * number of the target's section. Pure functions of the parsed document, so they are tested in markup.
 *
 *  - Name: `label`, else the target's `title`, else the block id (never empty).
 *  - On screen a ref is a button when the target is a valid block DRAWN in this mode and tier: not hidden
 *    for the mode or by `layout.<tier>.hidden`, not a block that renders nothing, not in an unselected
 *    switch candidate. A target inside a closed collapsible section still counts as drawn: the click opens
 *    the sections on its path first (`revealBlock`). A target that fell back as invalid is text: the
 *    section opener (`openPathFor`) finds only valid blocks, so a button inside a closed section would
 *    open nothing. A target the document does not hold (the parser has already dropped such a ref; a block
 *    rendered without a renderer has no document at all) is text too.
 *  - In print a ref is always text. The number goes first: the target's own section number when the
 *    target is a numbered section, else that of the nearest numbered section around it ("2.1 Trend");
 *    nothing when no numbered section holds it, and nothing when the target is not printed (hidden in
 *    the report, an unselected switch candidate printed as `current`): a number would send the reader to
 *    a section that does not contain it. The print tree opens every collapsible section; the edit form's
 *    print copy is printed with the live screen tree (`page.target` "screen"), where a closed section
 *    prints its heading only: a target inside it gets no number, the section itself keeps its own.
 *
 * Lookup tables keyed by document ids are `Map`s.
 */
import type { BlockNode } from "@8sk-tty/distill-schema";
import { sectionNumbers } from "../../containers/section-numbering.ts";
import { isSectionOpen } from "../../containers/section-open.ts";
import { wholeTree } from "../../slides/plan/shown.ts";
import {
  isStaticOutput,
  rendersNothing,
  resolveSwitch,
  type Control,
  type PrintAs,
} from "../../containers/switch-logic.ts";
import type { EffectiveMode } from "../../internal/contracts.ts";
import { visibleNodes } from "../../layout/visible.ts";
import type { DistillState, Tier } from "../../types.ts";

export interface InsightRef {
  blockId: string;
  label?: string | undefined;
}

export interface RefView {
  blockId: string;
  /** Label, else the target's title, else the id. */
  name: string;
  /** Print only: the section number ("2.1"), when the target is in or is a numbered section. */
  number?: string;
  /** Screen only, set for a button: the target node's path (the key of its DOM id). */
  path?: string;
}

/** The nodes from the root down to the first node that carries each block id. */
const chains = new WeakMap<BlockNode, ReadonlyMap<string, readonly BlockNode[]>>();

function chainsOf(root: BlockNode): ReadonlyMap<string, readonly BlockNode[]> {
  const hit = chains.get(root);
  if (hit) return hit;
  const found = new Map<string, readonly BlockNode[]>();
  const visit = (node: BlockNode, above: readonly BlockNode[]): void => {
    const chain = [...above, node];
    const id = node.status === "ok" ? node.block.id : node.id;
    // A repeated id belongs to the first node (the others fall back as duplicate_id).
    if (typeof id === "string" && !found.has(id)) found.set(id, chain);
    if (node.status === "ok") for (const child of node.children) visit(child, chain);
  };
  visit(root, []);
  chains.set(root, found);
  return found;
}

const titleOf = (node: BlockNode): string | undefined =>
  node.status === "ok" ? node.block.title : node.title;

/**
 * What one call has found out about containers already, so that many refs into one large container do
 * not walk it again each time. The rest of `drawn`'s input is the same for all of them.
 */
interface Seen {
  nothing: Map<BlockNode, boolean>;
  /** The children each switch draws. */
  shown: Map<BlockNode, ReadonlySet<BlockNode>>;
}

/**
 * Whether every node on the way down to the target is drawn in this output (`target`: the screen tree or
 * the print tree, which differ in `printAs` and in the tier). Closed collapsible sections do not count
 * here: `insideClosedSection` looks at them where they matter.
 */
function drawn(
  chain: readonly BlockNode[],
  mode: EffectiveMode,
  tier: Tier,
  target: "screen" | "print",
  switchState: DistillState["switch"] | undefined,
  filters: DistillState["filters"],
  seen: Seen,
): boolean {
  const isStatic = isStaticOutput(mode, target);
  for (const [i, node] of chain.entries()) {
    if (node.status !== "ok") continue;
    let nothing = seen.nothing.get(node);
    if (nothing === undefined) {
      seen.nothing.set(node, (nothing = rendersNothing(node, mode, isStatic, tier, filters)));
    }
    if (nothing) return false;
    if (node.block.type !== "switch") continue;
    const next = chain[i + 1];
    if (!next) continue;
    let drawnChildren = seen.shown.get(node);
    if (!drawnChildren) {
      const id = node.block.id;
      const output = resolveSwitch({
        childNodes: visibleNodes(node.children, mode, tier, filters),
        allChildren: node.children,
        mode,
        tier,
        isStatic,
        values: filters,
        props: node.block.props as { control: Control; printAs?: PrintAs; defaultValue?: string },
        stateId: switchState && Object.hasOwn(switchState, id) ? switchState[id] : undefined,
      });
      drawnChildren = new Set(output?.plan.cells.map((cell) => cell.candidate.node));
      seen.shown.set(node, drawnChildren);
    }
    if (!drawnChildren.has(next)) return false;
  }
  return true;
}

/**
 * Whether a section ABOVE the target is closed on the screen page (`isSectionOpen`, as `Section` asks it).
 * Nothing opens or closes on a slide.
 */
function insideClosedSection(
  chain: readonly BlockNode[],
  root: BlockNode,
  mode: EffectiveMode,
  tier: Tier,
  state: Pick<DistillState, "switch" | "openSections">,
  filters: DistillState["filters"],
): boolean {
  if (mode === "slides") return false;
  return chain
    .slice(0, -1)
    .some(
      (node) =>
        node.status === "ok" &&
        node.block.type === "section" &&
        !isSectionOpen(root, state, node.block.id, { mode, tier, values: filters }),
    );
}

export interface ResolveRefsInput {
  root: BlockNode;
  refs: readonly InsightRef[];
  mode: EffectiveMode;
  tier: Tier;
  /** "print" for the print tree (and the Ctrl+P snapshot): plain text with numbers. */
  target: "screen" | "print";
  switchState: DistillState["switch"] | undefined;
  /** `state.filters`: a target hidden by `when` is not drawn. */
  filters?: DistillState["filters"];
  /** `state.openSections`: read only for a print view on a screen page (`page`). */
  openSections?: DistillState["openSections"];
  /**
   * The tree the refs line is printed in, when it is not the view's own: the edit form's print copy is a
   * print view inside a screen renderer and is printed only with that live screen tree, so its numbers and
   * what counts as printed follow the screen tree's tier, its mode's order and its closed sections.
   * Defaults to `tier`/`target`.
   */
  page?: { tier: Tier; target: "screen" | "print" };
}

/** One `RefView` per ref, in order. A ref with no `path` is plain text. */
export function resolveRefs({
  root,
  refs,
  mode,
  tier,
  target,
  switchState,
  filters,
  openSections,
  page = { tier, target },
}: ResolveRefsInput): RefView[] {
  // A slide deck hands down its tree without the hidden blocks; a ref to one is still named.
  const tree = wholeTree(root);
  const known = chainsOf(tree);
  const numbers = target === "print" ? sectionNumbers(tree, mode, page.tier, filters) : undefined;
  const seen: Seen = { nothing: new Map(), shown: new Map() };
  return refs.map((ref): RefView => {
    const chain = known.get(ref.blockId);
    const leaf = chain?.[chain.length - 1];
    const title = leaf ? titleOf(leaf)?.trim() : undefined;
    const label = ref.label?.trim();
    const view: RefView = {
      blockId: ref.blockId,
      name: label ? label : title ? title : ref.blockId,
    };
    if (!chain || !leaf) return view;
    if (numbers) {
      if (!drawn(chain, mode, page.tier, page.target, switchState, filters, seen)) return view;
      if (
        page.target === "screen" &&
        insideClosedSection(
          chain,
          tree,
          mode,
          page.tier,
          { switch: switchState ?? {}, openSections },
          filters,
        )
      )
        return view;
      for (let i = chain.length - 1; i >= 0; i -= 1) {
        const number = numbers.get(chain[i]!.path);
        if (number) {
          view.number = number.join(".");
          break;
        }
      }
      return view;
    }
    if (leaf.status === "ok" && drawn(chain, mode, tier, target, switchState, filters, seen))
      view.path = leaf.path;
    return view;
  });
}
