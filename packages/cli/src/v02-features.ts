// The document features added in v0.2 (ADR 0002 D). An older renderer cannot show them, so a
// document that uses one should declare `minRenderer`.
// Reads raw JSON and imports nothing, so it can move to the schema package as it is.

export const V02_MIN_RENDERER = "0.2.0";

const META_FIELDS = ["period", "author", "confidentiality"] as const;
const BLOCK_TYPES = ["stack", "section", "page_break"] as const;
const TABLE_PROPS = ["totalRow", "frozenColumns", "mobile", "csv"] as const;

/** Every v0.2 feature, in the order they are reported. */
const V02_FEATURES = [
  "report",
  ...META_FIELDS.map((field) => `meta.${field}` as const),
  "filters",
  ...BLOCK_TYPES,
  ...TABLE_PROPS.map((prop) => `table.props.${prop}` as const),
] as const;

export type V02Feature = (typeof V02_FEATURES)[number];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The v0.2 features a document uses. Accepts any input; the document does not have to be valid. */
export function findV02Features(document: unknown): V02Feature[] {
  if (!isObject(document)) return [];
  const used = new Set<V02Feature>();

  if (Object.hasOwn(document, "report")) used.add("report");
  const { meta, filters, root } = document;
  if (isObject(meta)) {
    for (const field of META_FIELDS) if (Object.hasOwn(meta, field)) used.add(`meta.${field}`);
  }
  if (Array.isArray(filters) && filters.length > 0) used.add("filters");

  // A stack of our own instead of recursion: the input can be nested arbitrarily deep.
  const blocks: unknown[] = [root];
  while (blocks.length > 0) {
    const block = blocks.pop();
    if (!isObject(block)) continue;
    const type = BLOCK_TYPES.find((t) => t === block.type);
    if (type) used.add(type);
    if (block.type === "table" && isObject(block.props)) {
      for (const prop of TABLE_PROPS)
        if (Object.hasOwn(block.props, prop)) used.add(`table.props.${prop}`);
    }
    if (Array.isArray(block.children)) for (const child of block.children) blocks.push(child);
  }

  return V02_FEATURES.filter((feature) => used.has(feature));
}
