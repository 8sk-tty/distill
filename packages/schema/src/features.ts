// Which version of the renderer first shows each feature of a document. An older renderer cannot
// show it, so a document that uses it should declare `minRenderer`. `distill validate` recommends
// the version from this table, and the generated reference marks the fields with it.
// Reads raw JSON: the document does not have to be valid.
//
// The version is that of the renderer, not of the schema: chart types, `filters`, `url` datasets and
// `layout.slides` were valid v1 before a renderer could show them. ADR 0002 lists these fields
// (section C, 「フェーズごとの扱いのまとめ」); an older renderer ignores them without a notice.
//
// A new field, block type or value of schema v1 gets an entry here in the change that adds it
// (`test/features.test.ts` fails otherwise for a field or a block type).

/**
 * An entry is a path. It starts at the top of the document, at a block type (`table.props.csv`) or
 * at `block` (any block). `name[]` goes through the items of an array, `*` through the values of a
 * record, `name[1]` asks for a second item of an array, and `=value` at the end asks for that value.
 * What came together with a listed parent (the fields of a new block type) is not listed again.
 */
export const FEATURES = [
  [
    "0.2.0",
    [
      "report",
      "meta.period",
      "meta.author",
      "meta.confidentiality",
      "filters",
      "block.layout.narrow",
      "block.layout.medium",
      "block.layout.dashboard.order",
      "block.layout.report.order",
      "block.print.breakBefore",
      "block.print.keepTogether",
      "stack",
      "section",
      "page_break",
      "table.props.totalRow",
      "table.props.frozenColumns",
      "table.props.mobile",
      "table.props.csv",
    ],
  ],
  [
    "0.3.0",
    [
      "theme",
      "datasets.*.paging",
      "callout",
      "divider",
      "image",
      "block.source",
      "block.footnote",
      "block.transform",
      "block.layout.rowSpan",
      "block.layout.minHeight",
      "kpi_grid.props.items[].comparisons[1]",
      "kpi_grid.props.items[].target",
      "kpi_grid.props.items[].sparkline",
      "chart.props.chartType=pie",
      "chart.props.chartType=donut",
      "chart.props.alt",
      "chart.props.axes",
      "chart.props.annotations",
      "chart.props.referenceLines",
      "chart.props.centerValue",
      "chart.props.percentField",
      "chart.props.series[].type",
      "chart.props.series[].axis",
      "table.props.conditionalFormats",
      "table.props.groupBy",
      "table.props.rowDetail",
      "insight.props.format",
      "insight.props.refs",
      "insight.props.reviewStatus",
      "insight.props.original",
      "section.props.collapsible",
      "section.props.defaultOpen",
      "section.props.accordionGroup",
    ],
  ],
  [
    "0.4.0",
    [
      "report.toc",
      "report.tocDepth",
      "block.layout.slides",
      "block.visibility[]=slides",
      "chart.props.chartType=scatter",
      "chart.props.chartType=heatmap",
      "chart.props.chartType=funnel",
      "chart.props.chartType=waterfall",
      "chart.props.y",
      "chart.props.size",
      "chart.props.pointLabel",
      "chart.props.conversion",
      "chart.props.cumulative",
      "chart.props.totalFlag",
      "table.props.sparklines",
      "section.props.notes",
    ],
  ],
  ["0.5.0", ["datasets.*.type=url", "block.when", "chart.props.crossFilter"]],
  ["0.6.0", ["repeat", "insight.props.claims"]],
  [
    "0.7.0",
    [
      "theme.palette=colorblind",
      "theme.palette=grayscale",
      "chart.props.grid",
      "chart.props.legend",
      "chart.props.dataLabels",
    ],
  ],
  ["0.8.0", ["block.emptyMessage"]],
  ["1.0.0-rc.2", ["datasets.*.columns[].sortable", "datasets.*.paging=none"]],
] as const satisfies readonly (readonly [version: string, features: readonly string[]])[];

export type FeatureVersion = (typeof FEATURES)[number][0];

export interface FeatureUse {
  /** The first renderer version that shows all of `features`. */
  version: FeatureVersion;
  /** The features that came in that version, as they are written in `FEATURES`. */
  features: string[];
}

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The value of an own key, so that names such as `constructor` find nothing. */
const own = (object: Fields, key: string): unknown =>
  Object.hasOwn(object, key) ? object[key] : undefined;

interface Entry {
  version: FeatureVersion;
  feature: string;
  /** Where the path starts: a block type, `block`, or undefined for the top of the document. */
  owner: string | undefined;
  steps: string[];
  /** The value asked for. */
  value: string | undefined;
}

/** The keys of a document. A path that starts with anything else starts at a block. */
const TOP = new Set(["meta", "datasets", "filters", "report", "theme"]);

/** Splits an entry of `FEATURES`. The reference generator follows the same steps in the schema. */
export function featurePath(feature: string): Pick<Entry, "owner" | "steps" | "value"> {
  const [path, value] = feature.split("=") as [string, string | undefined];
  const steps = path.split(".");
  const owner = TOP.has(steps[0]!) ? undefined : steps.shift()!;
  return { owner, steps, value };
}

/** Splits a step such as `comparisons[1]`: the name and the index. Undefined for another step. */
export function indexStep(step: string): { name: string; index: number } | undefined {
  const at = step.indexOf("[");
  if (at === -1 || step.endsWith("[]")) return undefined;
  return { name: step.slice(0, at), index: Number(step.slice(at + 1, -1)) };
}

const ENTRIES: Entry[] = FEATURES.flatMap(([version, features]) =>
  features.map((feature) => ({ version, feature, ...featurePath(feature) })),
);

/** An empty list shows nothing, so it asks for nothing. */
const isUsed = (value: unknown) =>
  value !== undefined && !(Array.isArray(value) && value.length === 0);

/** Whether something in `start` is at `steps`. The depth is that of the path, not of the input. */
function reaches(start: unknown, steps: readonly string[], value: string | undefined): boolean {
  const [step, ...rest] = steps;
  if (step === undefined) return value === undefined ? isUsed(start) : start === value;
  if (!isObject(start)) return false;
  if (step === "*") return Object.values(start).some((item) => reaches(item, rest, value));
  const nth = indexStep(step);
  if (nth !== undefined) {
    const list = own(start, nth.name);
    return Array.isArray(list) && reaches(list[nth.index], rest, value);
  }
  if (!step.endsWith("[]")) return reaches(own(start, step), rest, value);
  const items = own(start, step.slice(0, -2));
  return Array.isArray(items) && items.some((item) => reaches(item, rest, value));
}

/** The parser drops these when they are not objects. */
const OBJECTS = new Set(["report", "theme"]);

/**
 * The newest features that a document uses: those of the version it needs. Undefined when every
 * renderer can show the document. Accepts any input.
 */
export function newestFeatures(document: unknown): FeatureUse | undefined {
  if (!isObject(document)) return undefined;
  const used = new Set<Entry>();
  const pending = new Set<Entry>();
  for (const entry of ENTRIES) {
    if (entry.owner !== undefined) pending.add(entry);
    else if (entry.steps.length === 1 && OBJECTS.has(entry.feature)) {
      if (isObject(own(document, entry.feature))) used.add(entry);
    } else if (reaches(document, entry.steps, entry.value)) used.add(entry);
  }

  // A stack of our own instead of recursion: the input can be nested arbitrarily deep.
  const blocks: unknown[] = [own(document, "root")];
  while (blocks.length > 0) {
    const block = blocks.pop();
    if (!isObject(block)) continue;
    const type = own(block, "type");
    for (const entry of pending) {
      if (entry.owner !== type && entry.owner !== "block") continue;
      if (!reaches(block, entry.steps, entry.value)) continue;
      used.add(entry);
      pending.delete(entry);
    }
    const children = own(block, "children");
    if (Array.isArray(children)) for (const child of children) blocks.push(child);
    const props = own(block, "props");
    if (type === "repeat" && isObject(props)) blocks.push(own(props, "template"));
  }

  // `FEATURES` goes from old to new.
  const found = ENTRIES.filter((entry) => used.has(entry));
  const version = found.at(-1)?.version;
  if (version === undefined) return undefined;
  const features = found.filter((entry) => entry.version === version);
  return { version, features: features.map((entry) => entry.feature) };
}
