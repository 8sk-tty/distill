/**
 * Where a print tree breaks pages (ADR 0002 D-4). It is computed over the whole parsed tree, in the
 * order the document prints, because CSS alone cannot do three of the rules: breaks that meet must
 * become one (no blank page), a break before a container's first block must move the container (its
 * heading goes with it), and only the 2nd and later top-level sections break by default. A break on
 * a child of a horizontal stack moves the whole row, as the browser prints it.
 *
 * The result is `data-ds-break` per element; `styles/print.css` turns it into CSS.
 */
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import {
  ATTR,
  type EffectiveMode,
  type RenderContextValue,
  type SpanWidth,
} from "../internal/contracts.ts";
import { planGrid } from "../layout/plan.ts";
import { FLOW_FULL, FLOW_HALF, widthFor } from "../layout/span.ts";
import { visibleNodes } from "../layout/visible.ts";
import { isPageBreak, rendersNothing, resolveSwitch } from "./switch-logic.ts";

type Selection = Readonly<Record<string, string>>;

/** Key of the switch cell that holds a candidate under its own heading (`printAs: "all"`). */
export const switchCellKey = (path: string) => `cell:${path}`;

/** Blocks that cannot be split anyway, so keeping them with a section heading costs no extra page. */
const KEPT_WITH_HEADING: ReadonlySet<string> = new Set(["chart", "kpi_grid"]);

/** `node.path` (or `switchCellKey`) → the `data-ds-break` value. Elements without hints are absent. */
export function computePrintBreaks(
  root: BlockNode,
  mode: EffectiveMode,
  selection: Selection,
): ReadonlyMap<string, string> {
  const before = new Set<string>();
  const avoid = new Set<string>();
  /** Elements entered that have printed nothing yet, outermost first. */
  let unstarted: string[] = [];
  let printed = false;
  /** A break was asked for since the last content. Asking twice is still one break. */
  let pending = false;
  let underHeading = false;
  let topSections = 0;

  const printContent = (node: BlockNode) => {
    // The outermost element that begins here takes the break, so no heading stays behind. Before the
    // first content there is nothing to break from.
    if (pending && printed) before.add(unstarted[0]!);
    if (underHeading && node.status === "ok" && KEPT_WITH_HEADING.has(node.block.type))
      avoid.add(node.path);
    pending = false;
    underHeading = false;
    printed = true;
    unstarted = [];
  };

  /** Runs `body` with `key` as the innermost element that a break can go on. */
  const within = (key: string, body: () => void) => {
    const depth = unstarted.length;
    unstarted.push(key);
    body();
    if (unstarted.length > depth) unstarted.length = depth;
  };

  /** `inRow`: a child of a horizontal stack, whose own `breakBefore` the row has already taken. */
  const visit = (node: BlockNode, width: SpanWidth, topLevel: boolean, inRow = false): void =>
    within(node.path, () => {
      if (node.status !== "ok") return printContent(node);
      const b = node.block;
      if (b.type === "section" && topLevel) {
        topSections += 1;
        // Full width by its own span, and in a full-width column: a half column never breaks.
        if (
          topSections > 1 &&
          b.print?.breakBefore !== false &&
          width === FLOW_FULL &&
          widthFor(b.layout, mode, "print") === FLOW_FULL
        )
          pending = true;
      }
      if (b.print?.breakBefore && !inRow) pending = true;
      if (b.print?.keepTogether) avoid.add(node.path);

      if (b.type === "grid") return cells(node, width, topLevel);
      if (b.type === "section") {
        if (b.title?.trim()) underHeading = true;
        return cells(node, width, false);
      }
      if (b.type === "stack") {
        const horizontal = b.props?.direction === "horizontal";
        const shown = visibleNodes(node.children, mode, "print").filter(
          (child) =>
            !(horizontal && isPageBreak(child)) && !rendersNothing(child, mode, true, "print"),
        );
        if (horizontal) return row(shown, shown.length > 1 ? FLOW_HALF : width);
        for (const child of shown) {
          if (isPageBreak(child)) pending = true;
          else visit(child, width, topLevel);
        }
        return;
      }
      if (b.type === "switch") {
        const output = resolveSwitch({
          childNodes: visibleNodes(node.children, mode, "print"),
          mode,
          tier: "print",
          isStatic: true,
          props: b.props,
          stateId: selection[b.id],
        });
        for (const { candidate, heading } of output?.plan.cells ?? []) {
          const show = () => visit(candidate.node, width, topLevel);
          if (heading)
            within(switchCellKey(candidate.node.path), () => {
              underHeading = true;
              show();
              // A candidate that printed nothing leaves no heading for what follows.
              underHeading = false;
            });
          else show();
        }
        return;
      }
      printContent(node);
    });

  /** A horizontal stack. It does not wrap: its children break, and sit under a heading, as one. */
  const row = (children: readonly BlockNode[], width: SpanWidth) => {
    if (children.some((child) => child.status === "ok" && child.block.print?.breakBefore))
      pending = true;
    const heading = underHeading;
    let nothingPrinted = true;
    for (const child of children) {
      underHeading = heading;
      visit(child, width, false, true);
      nothingPrinted &&= underHeading;
    }
    underHeading = heading && nothingPrinted;
  };

  /** A grid or a section body: the cells of the report flow, where two halves share a row. */
  const cells = (node: OkBlockNode, width: SpanWidth, topLevel: boolean) => {
    const plan = planGrid(visibleNodes(node.children, mode, "print"), mode, "print", width);
    if (plan.kind !== "flow") return;
    /** A half-width cell whose row still has room. */
    let open: string | undefined;
    for (const cell of plan.cells) {
      if (isPageBreak(cell.node)) {
        pending = true;
        open = undefined;
        continue;
      }
      visit(cell.node, cell.width, topLevel);
      const { path } = cell.node;
      if (plan.stacked || cell.width.width === "full") open = undefined;
      else if (open === undefined || before.has(path)) open = path;
      else {
        // The two halves of a row move to the next page together.
        avoid.add(open);
        avoid.add(path);
        open = undefined;
      }
    }
  };

  visit(root, FLOW_FULL, true);

  const hints = new Map<string, string>();
  for (const key of before) hints.set(key, "before");
  for (const key of avoid) hints.set(key, before.has(key) ? "before avoid" : "avoid");
  return hints;
}

const cache = new WeakMap<
  BlockNode,
  WeakMap<Selection, Partial<Record<EffectiveMode, ReadonlyMap<string, string>>>>
>();

type BreakContext = Pick<RenderContextValue, "document" | "mode" | "target" | "state">;

/** The `data-ds-break` value of an element; always undefined on screen. */
function breakHint(ctx: BreakContext, key: string): string | undefined {
  if (ctx.target !== "print") return undefined;
  const { root } = ctx.document;
  const selection = ctx.state.switch;
  let bySelection = cache.get(root);
  if (!bySelection) cache.set(root, (bySelection = new WeakMap()));
  let byMode = bySelection.get(selection);
  if (!byMode) bySelection.set(selection, (byMode = {}));
  return (byMode[ctx.mode] ??= computePrintBreaks(root, ctx.mode, selection)).get(key);
}

/** Props that put the break hints on an element. */
export function breakAttributes(ctx: BreakContext, key: string): Record<string, string> {
  const hint = breakHint(ctx, key);
  return hint === undefined ? {} : { [ATTR.break]: hint };
}

export function startsPage(ctx: BreakContext, key: string): boolean {
  return breakHint(ctx, key)?.startsWith("before") ?? false;
}
