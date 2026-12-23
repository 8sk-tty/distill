/**
 * Where a print tree breaks pages (ADR 0002 D-4). It is computed over the whole parsed tree, in the
 * order the document prints, because CSS alone cannot do three of the rules: breaks that meet must
 * become one (no blank page), a break before a container's first block must move the container (its
 * heading goes with it), and only the 2nd and later top-level sections break by default. A
 * horizontal stack prints as one row, so a break asked for anywhere under it, at any depth, is lifted
 * to one break before the outermost row.
 *
 * The result is `data-ds-break` per element; `styles/print/base.css` turns it into CSS.
 */
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import { stableStringify } from "@8sk-tty/distill-schema/internal";
import {
  ATTR,
  type EffectiveMode,
  type RenderContextValue,
  type SpanWidth,
} from "../internal/contracts.ts";
import { orderWithBreaks, planGrid } from "../layout/plan.ts";
import { FLOW_FULL, FLOW_HALF, widthFor } from "../layout/span.ts";
import { visibleNodes } from "../layout/visible.ts";
import type { FilterState } from "../types.ts";
import { holdsPageBreak, isPageBreak, rendersNothing, resolveSwitch } from "./switch-logic.ts";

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
  values?: FilterState,
): ReadonlyMap<string, string> {
  const before = new Set<string>();
  const avoid = new Set<string>();
  /** Elements entered that have printed nothing yet, outermost first. */
  let unstarted: string[] = [];
  /** How many blocks have printed content. */
  let printed = 0;
  /** A break was asked for since the last content. Asking twice is still one break. */
  let pending = false;
  /** Set inside a horizontal stack, where a break is not taken but handed to the outermost row. */
  let inRow = false;
  let rowAsked = false;
  let underHeading = false;
  let topSections = 0;

  const printContent = (node: BlockNode) => {
    // The outermost element that begins here takes the break, so no heading stays behind. Before the
    // first content there is nothing to break from.
    if (pending && printed > 0) before.add(unstarted[0]!);
    if (underHeading && node.status === "ok" && KEPT_WITH_HEADING.has(node.block.type))
      avoid.add(node.path);
    pending = false;
    underHeading = false;
    printed += 1;
    unstarted = [];
  };

  const askForBreak = () => {
    if (inRow) rowAsked = true;
    else pending = true;
  };

  /** Runs `body` with `key` as the innermost element that a break can go on. */
  const within = (key: string, body: () => void) => {
    const depth = unstarted.length;
    unstarted.push(key);
    body();
    if (unstarted.length > depth) unstarted.length = depth;
  };

  const visit = (node: BlockNode, width: SpanWidth, topLevel: boolean): void =>
    within(node.path, () => {
      if (node.status !== "ok") return printContent(node);
      const b = node.block;
      if (b.type === "page_break") return askForBreak();
      if (rendersNothing(node, mode, true, "print", values)) {
        if (holdsPageBreak(node, mode, "print", values)) askForBreak();
        return;
      }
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
      if (b.print?.breakBefore) askForBreak();
      if (b.print?.keepTogether) avoid.add(node.path);

      if (b.type === "grid") return cells(node, width, topLevel);
      if (b.type === "section") {
        if (b.title?.trim()) underHeading = true;
        return cells(node, width, false);
      }
      if (b.type === "stack") {
        const children = visibleNodes(node.children, mode, "print", values);
        if (b.props?.direction === "horizontal") return row(children, width);
        for (const child of children) visit(child, width, topLevel);
        return;
      }
      if (b.type === "switch") {
        const childNodes = visibleNodes(node.children, mode, "print", values);
        const output = resolveSwitch({
          childNodes,
          allChildren: node.children,
          mode,
          tier: "print",
          isStatic: true,
          props: b.props,
          stateId: selection[b.id],
          values,
        });
        if (!output) return;
        const all = output.printAs === "all";
        // The sequence of `switchSequence`, the rule the screen uses too (with its own `order` key on a
        // dashboard); a candidate that is dropped stays where it is written, as in a grid.
        for (const child of output.sequence) {
          const cell = output.plan.cells.find(({ candidate }) => candidate.node === child);
          if (!cell) {
            // A dropped candidate leaves no heading, but its page break stays where it was.
            if (all && !isPageBreak(child) && holdsPageBreak(child, mode, "print", values))
              askForBreak();
            continue;
          }
          const show = () => visit(child, width, topLevel);
          if (cell.heading)
            within(switchCellKey(child.path), () => {
              underHeading = true;
              show();
              underHeading = false;
            });
          else show();
        }
        return;
      }
      printContent(node);
    });

  /**
   * A horizontal stack. It does not wrap: its children sit under a heading as one, and a break asked
   * for anywhere inside goes before the whole row.
   */
  const row = (children: readonly BlockNode[], width: SpanWidth) => {
    const columns = children.filter(
      (child) => !isPageBreak(child) && !rendersNothing(child, mode, true, "print", values),
    );
    const childWidth = columns.length > 1 ? FLOW_HALF : width;
    const outermost = !inRow;
    const rowKey = unstarted[0]!;
    const printedBefore = printed;
    const heading = underHeading;
    if (outermost) rowAsked = false;
    inRow = true;
    for (const child of children) {
      underHeading = heading;
      visit(child, childWidth, false);
    }
    underHeading = heading && printed === printedBefore;
    if (!outermost) return;
    inRow = false;
    // The row has content (an empty one is never visited), so the break has an element to go on.
    if (rowAsked && printedBefore > 0) before.add(rowKey);
  };

  /** A grid or a section body: the cells of the report flow, where two halves share a row. */
  const cells = (node: OkBlockNode, width: SpanWidth, topLevel: boolean) => {
    const children = visibleNodes(node.children, mode, "print", values);
    const plan = planGrid(children, mode, "print", width, values);
    if (plan.kind !== "flow") return;
    /** A half-width cell whose row still has room. */
    let open: string | undefined;
    for (const child of orderWithBreaks(children, mode, "print", values)) {
      const cell = plan.cells.find((c) => c.node === child);
      // No cell: a container that holds only page breaks.
      if (!cell || isPageBreak(child)) {
        visit(child, width, topLevel);
        if (cell) open = undefined;
        continue;
      }
      visit(child, cell.width, topLevel);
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

const MAX_KEYS_PER_SELECTION = 16;
const cache = new WeakMap<
  BlockNode,
  WeakMap<Selection, Map<string, ReadonlyMap<string, string>>>
>();

/** `computePrintBreaks`, computed once per parsed tree, switch selection, mode and filter values. */
function cachedBreaks(
  root: BlockNode,
  mode: EffectiveMode,
  selection: Selection,
  values?: FilterState,
): ReadonlyMap<string, string> {
  let bySelection = cache.get(root);
  if (!bySelection) cache.set(root, (bySelection = new WeakMap()));
  let byKey = bySelection.get(selection);
  if (!byKey) bySelection.set(selection, (byKey = new Map()));
  const key = `${mode} ${stableStringify(values ?? null)}`;
  let breaks = byKey.get(key);
  if (!breaks) {
    if (byKey.size >= MAX_KEYS_PER_SELECTION) byKey.clear();
    byKey.set(key, (breaks = computePrintBreaks(root, mode, selection, values)));
  }
  return breaks;
}

type BreakContext = Pick<RenderContextValue, "document" | "mode" | "target" | "state">;

/** The `data-ds-break` value of an element; always undefined on screen. */
function breakHint(ctx: BreakContext, key: string): string | undefined {
  // Slides have their own page per slide: no A4 break hints.
  if (ctx.target !== "print" || ctx.mode === "slides") return undefined;
  return cachedBreaks(ctx.document.root, ctx.mode, ctx.state.switch, ctx.state.filters).get(key);
}

/** Props that put the break hints on an element. */
export function breakAttributes(ctx: BreakContext, key: string): Record<string, string> {
  const hint = breakHint(ctx, key);
  return hint === undefined ? {} : { [ATTR.break]: hint };
}

export function startsPage(ctx: BreakContext, key: string): boolean {
  return breakHint(ctx, key)?.startsWith("before") ?? false;
}
