// applyBlockEdit (m3.md 3.17): one person's change to the text of an `insight` or `callout`, applied
// to the raw JSON a caller has stored. Pure: the input is never mutated, only the path to the changed
// block is copied, and `x-*` / unknown keys are kept as they are (the caller stores raw JSON).
//
// The document is NOT parsed first, so a document that has other problems can still be edited.
// What the edit writes is checked against the block's props schema; keys the edit does not touch
// (refs, `x-*`, unknown keys) are left out of that check, so they cannot make an edit fail.
import type { ApplyBlockEditResult, BlockEdit } from "./block-edit.ts";
import { calloutPropsSchema, insightPropsSchema } from "./blocks/props.ts";
import { CONTAINER_TYPES } from "./blocks/schemas.ts";
import { MAX_NESTING_DEPTH } from "./parse.ts";

type Obj = Record<string, unknown>;

/** The longest summary an edit may save, in characters (an edit-only limit; the schema has none). */
const SUMMARY_MAX = 20_000;
const CALLOUT_BODY_MAX = 10_000;
const ITEMS_MAX = 20;
const ITEM_MAX = 2_000;
/** The most characters the saved `original` may hold in total (m3.md 3.17). */
const ORIGINAL_MAX = 20_000;

const isObject = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

const fail = (
  reason: Extract<ApplyBlockEditResult, { ok: false }>["reason"],
): ApplyBlockEditResult => ({
  ok: false,
  reason,
});

/** Characters as code points (what the JSON Schema limits count). */
function length(s: string): number {
  // A UTF-16 length is at least the code point count, so a short string needs no spreading.
  return s.length <= 1 ? s.length : [...s].length;
}

/** An own-key copy. `defineProperty` so a raw "__proto__" key stays a key and does not set the prototype. */
function copy(o: Obj): Obj {
  const out: Obj = {};
  for (const [k, v] of Object.entries(o)) set(out, k, v);
  return out;
}

function set(o: Obj, key: string | number, value: unknown): void {
  Object.defineProperty(o, key, { value, enumerable: true, writable: true, configurable: true });
}

type Step = string | number;

const CONTAINERS: ReadonlySet<unknown> = new Set(CONTAINER_TYPES);

/**
 * The keys from the document to the first block with `id`, in document order, or undefined. Only
 * containers are descended into, as in the parser: "children" of another block is never drawn.
 */
function locate(node: unknown, id: string, depth: number, path: Step[]): Step[] | undefined {
  if (!isObject(node)) return undefined;
  if (node.id === id) return path;
  if (!CONTAINERS.has(node.type)) return undefined;
  const children = node.children;
  if (!Array.isArray(children) || depth >= MAX_NESTING_DEPTH) return undefined;
  for (let i = 0; i < children.length; i++) {
    const hit = locate(children[i], id, depth + 1, [...path, "children", i]);
    if (hit) return hit;
  }
  return undefined;
}

function getAt(root: unknown, path: readonly Step[]): unknown {
  let cur = root;
  for (const step of path) cur = (cur as Record<Step, unknown>)[step];
  return cur;
}

/** `root` with the value at `path` replaced; only the objects along the path are copied. */
function setAt(root: unknown, path: readonly Step[], value: unknown): unknown {
  const [step, ...rest] = path;
  if (step === undefined) return value;
  const next = Array.isArray(root) ? [...root] : copy(root as Obj);
  set(next as Obj, step, setAt((root as Record<Step, unknown>)[step], rest, value));
  return next;
}

type TextItem = { text: string };

function itemsOf(v: unknown): string[] {
  return Array.isArray(v)
    ? v.map((x) => (isObject(x) && typeof x.text === "string" ? x.text : ""))
    : [];
}

/** Characters of the text a block holds, for the 20,000 limit of `original`. */
const sizeOf = (summary: string, ...lists: string[][]) =>
  length(summary) + lists.reduce((n, list) => n + list.reduce((m, t) => m + length(t), 0), 0);

interface Planned {
  props: Obj;
  warnings: "original_not_kept"[];
}

function cleanItems(list: unknown): { ok: true; items: string[] } | { ok: false } {
  if (!Array.isArray(list)) return { ok: false };
  const items: string[] = [];
  for (const line of list) {
    if (typeof line !== "string") return { ok: false };
    if (line.trim() === "") continue;
    if (length(line) > ITEM_MAX) return { ok: false };
    items.push(line);
  }
  return items.length <= ITEMS_MAX ? { ok: true, items } : { ok: false };
}

function sameList(current: unknown, next: string[]): boolean {
  const cur = itemsOf(current);
  return cur.length === next.length && cur.every((t, i) => t === next[i]);
}

const asItems = (texts: string[]): TextItem[] | null =>
  texts.length === 0 ? null : texts.map((text) => ({ text }));

/** The new props for `edit`, undefined when the text is the same as it was. */
function planEdit(
  type: "insight" | "callout",
  props: Obj,
  edit: Obj,
): Planned | undefined | "invalid" {
  const warnings: "original_not_kept"[] = [];
  const next = copy(props);
  const keepOriginal = props.original === undefined && props.reviewStatus !== "edited";
  let originalSize: number;
  let original: Obj;
  if (type === "insight") {
    const body = edit.insight;
    if (!isObject(body) || typeof body.summary !== "string") return "invalid";
    if (body.summary === "" || length(body.summary) > SUMMARY_MAX) return "invalid";
    const highlights = cleanItems(body.highlights);
    const concerns = cleanItems(body.concerns);
    if (!highlights.ok || !concerns.ok) return "invalid";
    if (
      props.summary === body.summary &&
      sameList(props.highlights, highlights.items) &&
      sameList(props.concerns, concerns.items)
    )
      return undefined;
    original = { summary: props.summary };
    for (const key of ["highlights", "concerns", "format"] as const)
      if (Object.hasOwn(props, key)) set(original, key, props[key]);
    originalSize =
      typeof props.summary === "string"
        ? sizeOf(props.summary, itemsOf(props.highlights), itemsOf(props.concerns))
        : 0;
    // Keep the representation of a list that did not change (absent, null or empty).
    next.summary = body.summary;
    if (!sameList(props.highlights, highlights.items)) next.highlights = asItems(highlights.items);
    if (!sameList(props.concerns, concerns.items)) next.concerns = asItems(concerns.items);
  } else {
    const body = edit.callout;
    if (!isObject(body) || typeof body.body !== "string") return "invalid";
    if (body.body === "" || length(body.body) > CALLOUT_BODY_MAX) return "invalid";
    if (props.body === body.body) return undefined;
    original = { body: props.body };
    if (Object.hasOwn(props, "format")) set(original, "format", props.format);
    originalSize = typeof props.body === "string" ? length(props.body) : 0;
    next.body = body.body;
  }
  next.format = "markdown";
  next.reviewStatus = "edited";
  if (keepOriginal) {
    if (originalSize > ORIGINAL_MAX) warnings.push("original_not_kept");
    else next.original = original;
  }
  return { props: next, warnings };
}

/** The part of the new props this edit wrote; the rest is not this edit's business. */
function written(type: "insight" | "callout", props: Obj): Obj {
  const keys =
    type === "insight"
      ? ["summary", "highlights", "concerns", "format", "reviewStatus", "original"]
      : ["body", "format", "reviewStatus", "original"];
  const probe: Obj = {};
  for (const key of keys) if (Object.hasOwn(props, key)) set(probe, key, props[key]);
  return probe;
}

function fits(type: "insight" | "callout", props: Obj): boolean {
  const schema = type === "insight" ? insightPropsSchema : calloutPropsSchema;
  return schema.safeParse(written(type, props)).success;
}

function restore(type: "insight" | "callout", props: Obj): Obj | undefined {
  const original = props.original;
  if (!isObject(original)) return undefined;
  const next = copy(props);
  delete next.original;
  const keys =
    type === "insight" ? ["summary", "highlights", "concerns", "format"] : ["body", "format"];
  for (const key of keys) {
    if (Object.hasOwn(original, key)) set(next, key, original[key]);
    else delete next[key];
  }
  next.reviewStatus = "ai";
  return next;
}

/**
 * Applies one edit to the block with `edit.blockId` and returns a new document (m3.md 3.17).
 * The input is not changed; when nothing changes the same document comes back with `changed: false`.
 *
 * - `edit`: saves the text as markdown, keeps the text before the first edit in `original` (not when
 *   that is over 20,000 characters: `warnings: ["original_not_kept"]`) and sets `reviewStatus: "edited"`.
 * - `markReviewed`: `"ai"` or no status becomes `"reviewed"`; `"edited"` stays.
 * - `restoreOriginal`: puts `original` back, removes it and sets `"ai"`; without one, `no_original`.
 */
export function applyBlockEdit(document: unknown, edit: BlockEdit): ApplyBlockEditResult {
  if (!isObject(document) || !isObject(document.root)) return fail("document_invalid");
  if (!isObject(edit)) return fail("edit_invalid");
  const blockId = edit.blockId;
  const path =
    typeof blockId === "string" ? locate(document.root, blockId, 0, ["root"]) : undefined;
  if (!path) return fail("block_not_found");
  const block = getAt(document, path) as Obj;
  const type = block.type;
  if (type !== "insight" && type !== "callout") return fail("block_not_editable");
  const props = block.props;
  if (!isObject(props)) return fail("edit_invalid");

  let next: Obj | undefined;
  let warnings: "original_not_kept"[] = [];
  switch ((edit as { op?: unknown }).op) {
    case "edit": {
      const planned = planEdit(type, props, edit as unknown as Obj);
      if (planned === "invalid") return fail("edit_invalid");
      if (planned && !fits(type, planned.props)) return fail("edit_invalid");
      next = planned?.props;
      warnings = planned?.warnings ?? [];
      break;
    }
    case "markReviewed": {
      const status = props.reviewStatus;
      if (status === undefined || status === "ai") {
        next = copy(props);
        next.reviewStatus = "reviewed";
      }
      break;
    }
    case "restoreOriginal": {
      next = restore(type, props);
      if (!next) return fail("no_original");
      if (!fits(type, next)) return fail("edit_invalid");
      break;
    }
    default:
      return fail("edit_invalid");
  }
  if (!next) return { ok: true, document, changed: false, warnings: [] };
  const edited = setAt(document, [...path, "props"], next);
  return { ok: true, document: edited, changed: true, warnings };
}
