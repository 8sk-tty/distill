/**
 * The items of the report's table of contents (m4.md 3.8): the sections that draw a heading, down to
 * `tocDepth`, in the order the page shows them. A closed collapsible section and what is inside it
 * stay listed; a switch contributes only the candidates it draws.
 */
import type { BlockNode, FilterState } from "@8sk-tty/distill-schema";
import { sectionNumbers } from "../containers/section-numbering.ts";
import {
  rendersNothing,
  resolveSwitch,
  type Control,
  type PrintAs,
} from "../containers/switch-logic.ts";
import { shownInOrder } from "../layout/plan.ts";
import { visibleNodes } from "../layout/visible.ts";
import type { Tier } from "../types.ts";

export interface TocItem {
  /** Block id of the section. */
  id: string;
  path: string;
  /** 1 for a section with no titled section around it. */
  depth: number;
  /** The heading text: number and title, or the title alone for an unnumbered section. */
  label: string;
}

export interface TocOptions {
  mode: "report";
  tier: Tier;
  tocDepth: number;
  /** `state.switch`: the chosen candidate of each switch. An untyped host may leave it out. */
  switchState: Readonly<Record<string, string>> | undefined;
  /** `state.filters`, for `when`. */
  filters?: FilterState | undefined;
}

export function tocItems(root: BlockNode, options: TocOptions): TocItem[] {
  const { mode, tier, tocDepth, switchState, filters } = options;
  const numbers = sectionNumbers(root, mode, tier, filters);
  const items: TocItem[] = [];
  // `depth` counts the titled sections around `node`, as the headings do (containers/section.tsx).
  const walk = (node: BlockNode, depth: number): void => {
    // An invalid node draws its fallback: no heading, and nothing inside it.
    if (node.status !== "ok" || rendersNothing(node, mode, true, tier, filters)) return;
    const { block } = node;
    let inside = depth;
    if (block.type === "section" && block.title?.trim()) {
      inside = depth + 1;
      if (inside > tocDepth) return;
      const number = numbers.get(node.path);
      const label = number ? `${number.join(".")} ${block.title}` : block.title;
      items.push({ id: block.id, path: node.path, depth: inside, label });
    }
    let children: readonly BlockNode[];
    if (block.type === "switch") {
      const output = resolveSwitch({
        childNodes: visibleNodes(node.children, mode, tier, filters),
        allChildren: node.children,
        mode,
        tier,
        isStatic: true,
        values: filters,
        props: block.props as { control: Control; printAs?: PrintAs; defaultValue?: string },
        stateId:
          switchState && Object.hasOwn(switchState, block.id) ? switchState[block.id] : undefined,
      });
      children = output?.plan.cells.map((cell) => cell.candidate.node) ?? [];
    } else if (block.type === "grid" || block.type === "section") {
      // The two containers that reorder their children (`layout.report.order`).
      children = shownInOrder(node.children, mode, tier, filters);
    } else {
      children = visibleNodes(node.children, mode, tier, filters);
    }
    for (const child of children) walk(child, inside);
  };
  walk(root, 0);
  return items;
}
