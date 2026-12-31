// The slide plan (m4.md §3.1–3.3): a pure function of the document, the switch selection, the table
// facts and the measured heights. The blocks `when` hides are removed first (`shown.ts`, m5.md 3.2).
import { lowest } from "./extrema.ts";
import type { BlockNode, OkBlockNode, ParsedDocument } from "@8sk-tty/distill-schema";
import { areaHeight, type Pager } from "./paginate.ts";
import { documentBlockIds } from "../../renderer/replica.tsx";
import { cellHeight, controlsHeight } from "./rows.ts";
import { stackGap } from "./heights.ts";
import { applyTemplate, paginate } from "./templates.ts";
import { shownTree } from "./shown.ts";
import {
  holdsSection,
  isDrawn,
  isHorizontal,
  isSection,
  isTopDrawn,
  resolveNode,
  sequence,
  templateOf,
  unwrap,
  type BlockEntry,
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
  /** The section and the wrappers that end with it: their notes go below its last row. */
  tail: OkBlockNode[];
  /** Switches whose controls go above the section's heading, innermost first. */
  switches?: OkBlockNode[];
}

/** How the blocks being walked were reached. */
interface Walk {
  /** A switch candidate: page breaks do nothing. */
  noBreaks?: boolean;
  /** Switches that opened the wrapper being walked: the first thing it gives takes their controls. */
  controls?: OkBlockNode[];
}

function groupsOf(root: BlockNode, selection: Selection): Group[] {
  const groups: Group[] = [];
  let loose: Entry[] = [];
  const close = () => {
    if (loose.length > 0) groups.push({ entries: loose, tail: [] });
    loose = [];
  };
  /** Puts a wrapper's notes on the last thing it gave: a loose block, or a section. */
  const footnote = (nodes: readonly OkBlockNode[], from: number) => {
    const last = loose
      .slice(from)
      .reverse()
      .find((e): e is BlockEntry => e !== "break");
    if (last) last.footers = [...(last.footers ?? []), ...nodes];
    else for (const node of nodes) groups.at(-1)?.tail.push(node);
  };
  const walk = (entries: readonly Entry[], how: Walk) => {
    for (const entry of entries) {
      if (entry === "break") {
        if (!how.noBreaks) loose.push(entry);
        continue;
      }
      const found = unwrap(entry.node, selection);
      if (!found) continue;
      const { node, switches } = found;
      const noBreaks = how.noBreaks || switches.length > 0;
      const opened = how.controls?.splice(0) ?? [];
      if (isSection(node)) {
        close();
        const children = sequence(node.children);
        groups.push({
          section: node,
          entries: noBreaks
            ? children.flatMap((e) => (e === "break" ? [] : { ...e, noBreaks }))
            : children,
          tail: [node, ...switches],
          switches: [...switches, ...opened],
        });
      } else if (node.status === "ok" && holdsSection(node, selection)) {
        const column = node.block.type === "stack" && !isHorizontal(node);
        const gap = column ? stackGap(node) : undefined;
        let first = true;
        const children = sequence(node.children, isTopDrawn).map((e): Entry => {
          if (e === "break") return e;
          // The first block keeps the gap above the wrapper.
          const above = first ? entry.gap : gap;
          first = false;
          return {
            ...e,
            ...(column ? { full: true } : {}),
            ...(above === undefined ? {} : { gap: above }),
          };
        });
        const groupCount = groups.length;
        const from = loose.length;
        walk(children, { noBreaks, controls: [...switches, ...opened] });
        footnote([node, ...switches], groups.length > groupCount ? 0 : from);
      } else
        loose.push({
          ...entry,
          ...(noBreaks ? { noBreaks } : {}),
          ...(opened.length > 0 ? { switches: opened } : {}),
        });
    }
  };
  if (isTopDrawn(root)) walk([{ node: root }], {});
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
  reached: (node: BlockNode) => boolean,
  out: SlideDiagnostic[],
): void {
  if (!isDrawn(node)) return;
  if (templateOf(node) !== undefined && !applied.has(node) && reached(node))
    out.push(
      diagnostic(
        "slide_template_ignored",
        node,
        "The slide template applies only to a top-level section that meets its condition and is not cut off by it.",
      ),
    );
  if (node.status !== "ok") return;
  if (node.block.type === "switch") {
    const selected = resolveNode(node, selection);
    if (selected) ignoredTemplates(selected, applied, selection, reached, out);
  } else
    for (const child of node.children) ignoredTemplates(child, applied, selection, reached, out);
}

/** Whether something on `slides` is `node` or inside it. */
function shownOn(slides: readonly PlannedSlide[]): (node: BlockNode) => boolean {
  const paths = new Set<string>();
  const add = ({ path }: BlockNode) => {
    // Its containers are shown with it.
    for (let end = path.length; end > 0; end = path.lastIndexOf(".", end - 1))
      paths.add(path.slice(0, end));
  };
  for (const { section, items } of slides) {
    if (section) add(section);
    for (const { node, headings } of items) {
      add(node);
      headings.forEach(add);
    }
  }
  return ({ path }) => paths.has(path);
}

export function planSlides(input: PlanInput): SlidePlan {
  const { document } = input;
  const selection = input.selection ?? {};
  const replicaHeights = new Map<string, number>();
  const replicaRows = new Map<string, number>();
  const ctx = {
    ...input,
    datasets: document.datasets,
    ids: documentBlockIds(document.root),
    replicaHeights,
    replicaRows,
  };
  const root = shownTree(document.root, input.values);
  if (root === undefined) return { slides: [], diagnostics: [] };
  const max = input.maxSlides ?? Number.POSITIVE_INFINITY;
  const slides: PlannedSlide[] = [];
  const applied = new Set<BlockNode>();

  for (const [group, found] of groupsOf(root, selection).entries()) {
    const { section, entries, tail, switches = [] } = found;
    // One slide more than there is room for, which tells a deck at the limit from one over it.
    if (slides.length > max) break;
    const budget = max - slides.length + 1;
    const head = controlsHeight(switches);
    const template = section && (templateOf(section) as SlideTemplate | undefined);
    let pager: Pager | false = false;
    if (section && template)
      pager = applyTemplate(template, section, entries, ctx, document.meta, tail, head, budget);
    const templated = pager !== false;
    if (templated) applied.add(section!);
    pager ||= paginate(entries, ctx, tail, head, budget);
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
        ...(i === 0 && switches.length > 0 ? { switches } : {}),
        items: draft.items,
        ...(draft.items.length === 0 ? { footers: tail } : {}),
      }),
    );
  }

  const truncated = slides.length > max;
  if (truncated) {
    slides.length = max;
    // The parts of the last group are numbered out of those that are left.
    const { group } = slides[max - 1]!;
    const left = slides.filter((slide) => slide.group === group);
    for (const slide of left) slide.total = left.length;
  }

  const diagnostics: SlideDiagnostic[] = [];
  const reached = truncated ? shownOn(slides) : () => true;
  ignoredTemplates(root, applied, selection, reached, diagnostics);
  const clipped = new Map<BlockNode, SlideDiagnostic>();
  for (const slide of slides)
    for (const item of slide.items)
      if (item.overflow) clipped.set(item.node, overflowDiagnostic(item.node));
  const over = truncated
    ? [
        diagnostic(
          "slides_limit_exceeded",
          document.root,
          `The deck has more slides than limits.maxSlides (${max}): only the first ${max} are shown.`,
        ),
      ]
    : [];
  return {
    slides,
    ...(truncated ? { truncated } : {}),
    diagnostics: [...diagnostics, ...clipped.values(), ...over],
    ...(replicaHeights.size > 0 ? { replicaHeights } : {}),
    ...(replicaRows.size > 0 ? { replicaRows } : {}),
  };
}

/** The height a block is planned at when nothing is measured. */
export const computedHeight = (
  node: BlockNode,
  widthPx: number,
  datasets?: ParsedDocument["datasets"],
): number => cellHeight(node, widthPx, { datasets });

/**
 * Blocks whose real height leaves the slide, or runs into the block (or heading) under them, although
 * the plan placed them clear. `actualHeight` excludes footers. One diagnostic per block; a block the
 * plan already cuts (on any slide) is left out. One that only lost rows is measured like any other.
 */
export function overflowAfterRender(
  plan: SlidePlan,
  actualHeight: (item: PlannedItem) => number,
): SlideDiagnostic[] {
  const planned = new Set(
    plan.slides.flatMap((slide) => slide.items.filter((i) => i.clipped).map((i) => i.node)),
  );
  const clipped = new Map<BlockNode, SlideDiagnostic>();
  for (const { items, titleArea, switches = [] } of plan.slides)
    for (const item of items) {
      if (planned.has(item.node)) continue;
      const bottom = item.y + actualHeight(item) + item.footerHeight;
      // Only what is under it: the other column of a template may be beside it.
      const under = items.filter(
        (o) => o.y > item.y && o.x < item.x + item.width && item.x < o.x + o.width,
      );
      const area = areaHeight(titleArea, controlsHeight(switches));
      const limit = lowest(
        under.map((o) => o.y - o.headingHeight),
        area,
      );
      if (bottom > limit)
        clipped.set(
          item.node,
          diagnostic(
            "slide_block_overflow",
            item.node,
            "The block is taller than the space planned for it: it is clipped or overlaps the next.",
          ),
        );
    }
  return [...clipped.values()];
}
