// The slide plan (m4.md §3.1–3.3): a pure function of the document, the switch selection, the table
// facts and the measured heights. `when` (M5) does not exist yet, so no rule depends on it.
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import { areaHeight, type Pager } from "./paginate.ts";
import { cellHeight } from "./rows.ts";
import { applyTemplate, paginate } from "./templates.ts";
import {
  holdsSection,
  isDrawn,
  isSection,
  resolveNode,
  sequence,
  templateOf,
  type Entry,
  type Selection,
} from "./tree.ts";
import type {
  PlanInput,
  PlannedItem,
  PlannedSlide,
  SlideDiagnostic,
  SlidePlan,
  SlideTemplate,
} from "./types.ts";

/** A top-level section, or a run of blocks outside sections. */
interface Group {
  section?: OkBlockNode;
  entries: Entry[];
}

function groupsOf(root: BlockNode, selection: Selection): Group[] {
  const groups: Group[] = [];
  let loose: Entry[] = [];
  const close = () => {
    if (loose.length > 0) groups.push({ entries: loose });
    loose = [];
  };
  const walk = (entries: readonly Entry[]) => {
    for (const entry of entries) {
      if (entry === "break") {
        loose.push(entry);
        continue;
      }
      const node = resolveNode(entry.node, selection);
      if (!node) continue;
      if (isSection(node)) {
        close();
        groups.push({ section: node, entries: sequence(node.children) });
      } else if (node.status === "ok" && holdsSection(node, selection)) {
        const children = sequence(node.children);
        const column = node.block.type === "stack";
        walk(column ? children.map((e) => (e === "break" ? e : { ...e, full: true })) : children);
      } else loose.push(entry);
    }
  };
  if (isDrawn(root)) walk([{ node: root }]);
  close();
  return groups;
}

/** "root.children[2]" → ["root", "children", 2], the shape of parser diagnostic paths. */
const diagnosticPath = (path: string): (string | number)[] =>
  [...path.matchAll(/([^.[\]]+)|\[(\d+)\]/g)].map((m) =>
    m[2] !== undefined ? Number(m[2]) : m[1]!,
  );

const blockIdOf = (node: BlockNode): string | undefined =>
  node.status === "ok" ? node.block.id : node.id;

function diagnostic(
  code: SlideDiagnostic["code"],
  node: BlockNode,
  message: string,
): SlideDiagnostic {
  const blockId = blockIdOf(node);
  return {
    code,
    severity: "warning",
    category: "semantic",
    path: diagnosticPath(node.path),
    message,
    ...(blockId === undefined ? {} : { blockId }),
  };
}

const overflowDiagnostic = (node: BlockNode) =>
  diagnostic("slide_block_overflow", node, "The block does not fit on one slide and is clipped.");

/** `layout.slides.template` on a drawn block that is not a section whose template was applied. */
function ignoredTemplates(
  node: BlockNode,
  applied: ReadonlySet<BlockNode>,
  selection: Selection,
  out: SlideDiagnostic[],
): void {
  if (!isDrawn(node)) return;
  if (templateOf(node) !== undefined && !applied.has(node))
    out.push(
      diagnostic(
        "slide_template_ignored",
        node,
        "The slide template applies only to a top-level section that meets its condition.",
      ),
    );
  if (node.status !== "ok") return;
  if (node.block.type === "switch") {
    const selected = resolveNode(node, selection);
    if (selected) ignoredTemplates(selected, applied, selection, out);
  } else for (const child of node.children) ignoredTemplates(child, applied, selection, out);
}

export function planSlides(input: PlanInput): SlidePlan {
  const { document } = input;
  const selection = input.selection ?? {};
  const slides: PlannedSlide[] = [];
  const applied = new Set<BlockNode>();

  for (const [group, { section, entries }] of groupsOf(document.root, selection).entries()) {
    const template = section && (templateOf(section) as SlideTemplate | undefined);
    let pager: Pager | false = false;
    if (section && template) pager = applyTemplate(template, section, input, document.meta);
    const templated = pager !== false;
    if (templated) applied.add(section!);
    pager ||= paginate(entries, input);
    pager.expandCharts();

    const drafts = pager.drafts.filter((d, i) => d.items.length > 0 || (i === 0 && !d.titleArea));
    drafts.forEach((draft, i) =>
      slides.push({
        group,
        ...(section ? { section } : {}),
        ...(templated && i === 0 ? { template } : {}),
        part: i + 1,
        total: drafts.length,
        titleArea: draft.titleArea,
        items: draft.items,
      }),
    );
  }

  const diagnostics: SlideDiagnostic[] = [];
  ignoredTemplates(document.root, applied, selection, diagnostics);
  const clipped = new Map<BlockNode, SlideDiagnostic>();
  for (const slide of slides)
    for (const item of slide.items)
      if (item.overflow) clipped.set(item.node, overflowDiagnostic(item.node));
  return { slides, diagnostics: [...diagnostics, ...clipped.values()] };
}

/** The height a block is planned at when nothing is measured. */
export const computedHeight = (node: BlockNode, widthPx: number): number =>
  cellHeight(node, widthPx, {});

/**
 * Blocks whose real height leaves the slide although the plan placed them inside it. One per block;
 * a block `planSlides` already reported (on any slide) is left out.
 */
export function overflowAfterRender(
  plan: SlidePlan,
  actualHeight: (item: PlannedItem) => number,
): SlideDiagnostic[] {
  const items = plan.slides.flatMap((slide) =>
    slide.items.map((item) => ({ item, area: areaHeight(slide.titleArea) })),
  );
  const reported = new Set(items.filter((i) => i.item.overflow).map((i) => i.item.node));
  const clipped = new Map<BlockNode, SlideDiagnostic>();
  for (const { item, area } of items)
    if (!reported.has(item.node) && item.y + actualHeight(item) + item.footerHeight > area)
      clipped.set(item.node, overflowDiagnostic(item.node));
  return [...clipped.values()];
}
