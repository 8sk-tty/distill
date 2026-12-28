// Local input and output types of the slide plan. Nothing here is part of the public API.
import type { RepeatReplica } from "@8sk-tty/distill-schema/internal";
import type {
  BlockNode,
  Dataset,
  FilterState,
  OkBlockNode,
  ParsedDocument,
} from "@8sk-tty/distill-schema";

export type SlideTemplate = "cover" | "hero" | "two-column" | "kpi-chart";

/** What the data layer knows about a table once its rows have settled. */
export interface TableFacts {
  /** Rows drawn, display entries included (`groupBy` headings). */
  rows: number;
  /** The indexes among `rows` that are group headings. */
  headings?: readonly number[];
  /** Rows cut by `print.maxRows`; shown as 「他 N 件」 on the last slide. */
  omitted: number;
  /** A bound filter is on: the total row is hidden (D-5). */
  filtered: boolean;
  /** The table has a CSV button over its rows. */
  toolbar?: boolean;
  /** What a table without rows says, as its block shows it (`emptyText`): up to 200 characters that wrap. */
  emptyText?: string;
}

/** One replica of a `repeat`, as `ReplicaProvider` (renderer/replica.tsx) takes it. */
export interface MeasureReplica {
  repeat: OkBlockNode;
  replica: RepeatReplica;
  /** The column that splits the rows. */
  by: string;
  /** Every id written in the document. */
  ids: ReadonlySet<string>;
}

/**
 * Heights read from the DOM. `undefined` (or no function) → the computed height. `block` is the whole
 * frame, source and footnote included; it is not asked for charts, tables or containers holding them.
 * For charts and tables, `header` is how much taller their header is than the default one (a
 * `blockHeader` slot; negative when it is shorter).
 */
export interface Measure {
  /** `replica`: what `node` is a replica of, to draw it over the rows of its value. */
  block?(node: BlockNode, widthPx: number, replica?: MeasureReplica): number | undefined;
  heading?(section: OkBlockNode, widthPx: number): number | undefined;
  header?(node: OkBlockNode, widthPx: number, replica?: MeasureReplica): number | undefined;
}

export interface PlanInput {
  document: Pick<ParsedDocument, "meta" | "root"> & Partial<Pick<ParsedDocument, "datasets">>;
  /** `DistillState.switch`: switch block id → chosen candidate. */
  selection?: Readonly<Record<string, string>>;
  /** `DistillState.filters`: the blocks `when` hides are left out of the plan. */
  values?: FilterState | undefined;
  /** By block id. `undefined`: not loaded (failed), planned at the fallback height and never split. */
  tables?(blockId: string): TableFacts | undefined;
  /** By dataset id: the rows of a url dataset, which a `repeat` without `values` reads its values from. */
  rows?(datasetId: string): readonly Record<string, unknown>[] | undefined;
  /** A cell as the blocks write it: the titles of the replicas of a `repeat`. */
  formatCell?(value: unknown, column: NonNullable<Dataset["columns"]>[number]): string;
  measure?: Measure;
  /** The notices drawn under a block whose dataset the limits cut (m9.md 3.1). */
  notices?(block: OkBlockNode["block"], ownRepeat?: boolean): readonly string[];
  /** `limits.maxSlides`: the plan stops at this many slides. All of them without it. */
  maxSlides?: number;
  /** Whether a `repeat` is drawn as one fallback card: it is then one block, never divided. */
  bare?(node: OkBlockNode): boolean;
}

export interface SlideDiagnostic {
  code: "slide_block_overflow" | "slide_template_ignored" | "slides_limit_exceeded";
  severity: "warning";
  category: "semantic";
  path: (string | number)[];
  message: string;
  blockId?: string;
}

/** The part of a split table that one slide shows. */
export interface TableSlice {
  /** Row entries `[start, end)`. */
  start: number;
  end: number;
  last: boolean;
  showTotal: boolean;
  /** The table has a total row that a filter hides. */
  totalHidden: boolean;
  /** Omitted rows to announce (0 except on the last slide). */
  omitted: number;
}

/** Replicas `[start, end)` of a repeat, in value order. */
export interface ReplicaSlice {
  start: number;
  end: number;
  last: boolean;
}

export interface Frame {
  x: number;
  width: number;
}

export interface PlannedItem {
  /** The block to draw; for a switch, its selected candidate. */
  node: BlockNode;
  /** Position in the content area. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Nested sections whose headings are drawn above this item's row, outermost first. */
  headings: OkBlockNode[];
  /** Height reserved for `headings` above `y`. */
  headingHeight: number;
  /**
   * Wrappers whose source / footnote are drawn below, innermost first: the switches this item was
   * reached through, then the opened containers and the top-level section that end at its row.
   * A switch's notes belong to this item alone, at its width, unless the switch was opened (it then
   * has a frame). That switch, a container or a section can be listed by several items of a slide:
   * its notes are drawn once, at its own width, below the row or columns.
   */
  footers: OkBlockNode[];
  /**
   * Where each section and container in `headings` / `footers` is drawn: its own place in the
   * content area, which can be wider than this item.
   */
  frames?: ReadonlyMap<OkBlockNode, Frame>;
  /**
   * The switches this item was reached through, innermost first: their controls are drawn on top of
   * the item, inside `height`. The switches that chose a whole top-level section are on its slide
   * (`PlannedSlide.switches`).
   */
  switches?: OkBlockNode[];
  /** An item of a row the planner opened: `width` can differ from its share in the document. */
  opened?: boolean;
  /** Height reserved for `footers` under the item; not part of `height`. */
  footerHeight: number;
  table?: TableSlice;
  /** The part of a divided repeat that this slide shows. */
  replicas?: ReplicaSlice;
  /** Does not fit in the content area; it is clipped. */
  /** Content is cut at the slide edge or runs into what is under it: the slide is marked. */
  clipped?: boolean;
  overflow?: boolean;
}

export interface PlannedSlide {
  /** Index of the group (top-level section, or run of blocks outside sections). */
  group: number;
  section?: OkBlockNode;
  /** Set on the slide the template draws (the group's first). */
  template?: SlideTemplate;
  /** 1-based, within the group; `total > 1` → the title gets 「続き part/total」 from the renderer. */
  part: number;
  total: number;
  /** False on a cover: the content starts where the title area would. */
  titleArea: boolean;
  /**
   * The switches that chose this section, innermost first: their controls are drawn above its
   * heading. On the candidate's first slide only; the content area is that much lower.
   */
  switches?: OkBlockNode[];
  items: PlannedItem[];
  /** On a cover without items only: the section and the wrappers whose notes its header ends with. */
  footers?: OkBlockNode[];
}

export interface SlidePlan {
  slides: PlannedSlide[];
  /** The deck goes on past `maxSlides`; `slides` are its first ones. */
  truncated?: boolean;
  diagnostics: SlideDiagnostic[];
  /** By replica path: the height of the row each replica of a `repeat` was planned in. */
  replicaHeights?: ReadonlyMap<string, number>;
  /** By replica path: the entries a replica table draws when not all of them fit on a slide. */
  replicaRows?: ReadonlyMap<string, number>;
}
