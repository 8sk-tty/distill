// Which block types can be edited, and how (m3.md 3.17). One adapter per type: its fields, how its props
// become field values and back into a `BlockEdit`, and what a saved edit shows until the document changes.
// Registered: `callout` (one body field) and `insight` (summary, and the highlights and concerns lists).
import type { BlockEdit } from "@8sk-tty/distill-schema";
import type { ComponentType } from "react";
import { Callout } from "../blocks/callout/index.tsx";
import { Insight } from "../blocks/insight/index.tsx";
import type { MarkdownVariant } from "../blocks/markdown/index.tsx";
import type { BlockComponentProps } from "../types.ts";
import {
  CALLOUT_BODY_MAX,
  codePointLength,
  type FieldSpec,
  fieldChanged,
  LIST_ITEM_MAX,
  LIST_ITEMS_MAX,
  listItems,
  ORIGINAL_MAX,
  SUMMARY_MAX,
} from "./limits.ts";

type Props = Readonly<Record<string, unknown>>;

/**
 * One part of the preview, drawn with the markdown part the block itself uses (raw HTML off) in the variant
 * the block uses for this text: a markdown text, or a list of items (each one inline markdown). `label` names
 * the part when the preview has several.
 */
export type PreviewPart =
  | { label?: FieldSpec["label"]; markdown: string; variant: MarkdownVariant }
  | { label: FieldSpec["label"]; items: readonly string[]; variant: MarkdownVariant };

export interface EditAdapter {
  /** The text fields of the form, in order. Values are passed around as a list in this order. */
  fields: readonly FieldSpec[];
  /** The field values the form opens with: the text as it is now (a `text` body too). */
  initial(props: Props): string[];
  /**
   * The items the document holds in each list field, in the order of the values (undefined for a text field):
   * what `toEdit` sends for a list the person did not change. The form counts them against the limits, so Save
   * agrees with the host, and shows a hint when editing a list would split or drop some of them.
   */
  ownItems(props: Props): readonly (readonly string[] | undefined)[];
  /**
   * The `edit` operation for the saved values. `props` are the block's own props the form opened over: a field
   * the person did not change is sent as they have it, not as the form's text splits it (a list item with a
   * line break, or a blank one, would not survive that).
   */
  toEdit(blockId: string, values: readonly string[], props: Props): BlockEdit;
  /**
   * The props a saved operation shows until `document` changes, merged over the block's own props (the
   * overlay's `propsOverride`), or undefined when the operation changes nothing here. It mirrors what
   * `applyBlockEdit` writes, so the block looks the same before and after the host's document arrives.
   */
  override(props: Props, edit: BlockEdit): Record<string, unknown> | undefined;
  /** "Mark reviewed" applies: no `reviewStatus`, or "ai". */
  canMarkReviewed(props: Props): boolean;
  /** "Restore the AI text" applies: an `original` exists. */
  canRestore(props: Props): boolean;
  /** The preview for the values: what the block draws after the save, part by part, in the block's variants. */
  preview(values: readonly string[]): readonly PreviewPart[];
  /**
   * The block's own component. The form hides a copy of the block, as it looks now, next to itself for print
   * (edit-form.tsx), so what prints keeps the block's frame, tone and way of drawing its text.
   */
  View: ComponentType<BlockComponentProps<Props>>;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const canMarkReviewed = (props: Props): boolean =>
  props.reviewStatus === undefined || props.reviewStatus === "ai";

const calloutAdapter: EditAdapter = {
  fields: [{ label: "bodyLabel", limit: CALLOUT_BODY_MAX }],
  initial: (props) => [typeof props.body === "string" ? props.body : ""],
  ownItems: () => [undefined],
  toEdit: (blockId, values) => ({ op: "edit", blockId, callout: { body: values[0] ?? "" } }),
  override(props, edit) {
    if (edit.op === "edit") {
      if (!("callout" in edit) || typeof props.body !== "string") return undefined;
      // The text before the FIRST edit is the one to restore: a block already edited keeps its original.
      const original =
        props.original ??
        (props.reviewStatus === "edited"
          ? undefined
          : props.format === undefined
            ? { body: props.body }
            : { body: props.body, format: props.format });
      return {
        body: edit.callout.body,
        format: "markdown",
        reviewStatus: "edited",
        ...(original === undefined ? {} : { original }),
      };
    }
    if (edit.op === "markReviewed") {
      return canMarkReviewed(props) ? { reviewStatus: "reviewed" } : undefined;
    }
    const original = props.original;
    if (!isObject(original) || typeof original.body !== "string") return undefined;
    return {
      body: original.body,
      format: original.format,
      reviewStatus: "ai",
      original: undefined,
    };
  },
  canMarkReviewed,
  canRestore: (props) => isObject(props.original),
  preview: (values) => [{ markdown: values[0] ?? "", variant: "headingsAsParagraph" }],
  // The component takes its own props type; here the props are the document's, already checked by the schema.
  View: Callout as unknown as ComponentType<BlockComponentProps<Props>>,
};

// ---- insight: a summary and two lists (highlights, concerns) ----
const itemTexts = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => (isObject(x) && typeof x.text === "string" ? x.text : "")) : [];

/** The list as an edit leaves it: no items is `null` (what `applyBlockEdit` writes), else `{ text }` items. */
const asItems = (texts: readonly string[]): { text: string }[] | null =>
  texts.length === 0 ? null : texts.map((text) => ({ text }));

const sameTexts = (current: unknown, next: readonly string[]): boolean => {
  const cur = itemTexts(current);
  return cur.length === next.length && cur.every((t, i) => t === next[i]);
};

const insightOriginalSize = (props: Props, summary: string): number =>
  [summary, ...itemTexts(props.highlights), ...itemTexts(props.concerns)].reduce(
    (n, t) => n + codePointLength(t),
    0,
  );

const LIST_FIELD = { limit: LIST_ITEM_MAX, list: { maxItems: LIST_ITEMS_MAX } } as const;

const insightAdapter: EditAdapter = {
  fields: [
    { label: "summaryLabel", limit: SUMMARY_MAX },
    { label: "highlightsLabel", ...LIST_FIELD },
    { label: "concernsLabel", ...LIST_FIELD },
  ],
  initial: (props) => [
    typeof props.summary === "string" ? props.summary : "",
    itemTexts(props.highlights).join("\n"),
    itemTexts(props.concerns).join("\n"),
  ],
  ownItems: (props) => [undefined, itemTexts(props.highlights), itemTexts(props.concerns)],
  toEdit(blockId, values, props) {
    const opened = insightAdapter.initial(props);
    const own = insightAdapter.ownItems(props);
    // A list the person changed is split again from the text; one they did not keeps the document's items.
    // The form counts exactly these (limits.ts `fieldItems`), so what Save allows is what is sent.
    const list = (index: 1 | 2): string[] =>
      fieldChanged(insightAdapter.fields[index]!, values[index] ?? "", opened[index] ?? "")
        ? listItems(values[index] ?? "")
        : [...(own[index] ?? [])];
    return {
      op: "edit",
      blockId,
      insight: { summary: values[0] ?? "", highlights: list(1), concerns: list(2) },
    };
  },
  override(props, edit) {
    if (edit.op === "edit") {
      if (!("insight" in edit) || typeof props.summary !== "string") return undefined;
      const { summary } = edit.insight;
      const highlights = edit.insight.highlights.filter((t) => t.trim() !== "");
      const concerns = edit.insight.concerns.filter((t) => t.trim() !== "");
      const sameHighlights = sameTexts(props.highlights, highlights);
      const sameConcerns = sameTexts(props.concerns, concerns);
      if (props.summary === summary && sameHighlights && sameConcerns) return undefined;
      // The text before the FIRST edit is the one to restore: a block already edited keeps its original, and
      // one too large to keep (over 20,000 characters in all) keeps none, as applyBlockEdit decides.
      let original: Props | undefined = isObject(props.original) ? props.original : undefined;
      if (original === undefined && props.reviewStatus !== "edited") {
        if (insightOriginalSize(props, props.summary) <= ORIGINAL_MAX) {
          original = { summary: props.summary };
          for (const key of ["highlights", "concerns", "format"] as const)
            if (key in props) original = { ...original, [key]: props[key] };
        }
      }
      return {
        summary,
        format: "markdown",
        reviewStatus: "edited",
        // A list that did not change keeps the document's own value (absent, null or empty).
        ...(sameHighlights ? {} : { highlights: asItems(highlights) }),
        ...(sameConcerns ? {} : { concerns: asItems(concerns) }),
        ...(original === undefined ? {} : { original }),
      };
    }
    if (edit.op === "markReviewed") {
      return canMarkReviewed(props) ? { reviewStatus: "reviewed" } : undefined;
    }
    const original = props.original;
    if (!isObject(original) || typeof original.summary !== "string") return undefined;
    return {
      summary: original.summary,
      highlights: original.highlights,
      concerns: original.concerns,
      format: original.format,
      reviewStatus: "ai",
      original: undefined,
    };
  },
  canMarkReviewed,
  canRestore: (props) => isObject(props.original),
  preview(values) {
    const parts: PreviewPart[] = [];
    const summary = values[0] ?? "";
    if (summary.trim() !== "")
      parts.push({ label: "summaryLabel", markdown: summary, variant: "headingsAsBold" });
    for (const [index, label] of [
      [1, "highlightsLabel"],
      [2, "concernsLabel"],
    ] as const) {
      const items = listItems(values[index] ?? "");
      if (items.length > 0) parts.push({ label, items, variant: "inlineOnly" });
    }
    return parts;
  },
  View: Insight as unknown as ComponentType<BlockComponentProps<Props>>,
};

// ---- operations that follow each other before the host sends a new document ----
// The renderer keeps ONE `BlockEdit` per block (`provisionalEdits`). A second operation (Restore, then Mark
// reviewed) must start from what is on screen, not from the document's own props, so the entry stored for the
// block is a fresh object that stands for the whole list, and `overrideOf` folds the list over the block's own
// props. The list is looked up by the entry's identity: the store hands back the object it was given.
const HISTORY = new WeakMap<BlockEdit, readonly BlockEdit[]>();

const historyOf = (entry: BlockEdit): readonly BlockEdit[] => HISTORY.get(entry) ?? [entry];

/** The entry to store after `edit` was accepted: everything accepted before it for this block, then `edit`. */
export function chainEdit(prev: BlockEdit | undefined, edit: BlockEdit): BlockEdit {
  const entry = { ...edit } as BlockEdit;
  HISTORY.set(entry, prev === undefined ? [edit] : [...historyOf(prev), edit]);
  return entry;
}

/** What a stored entry shows over the block's own props: each operation applied to the result of the one before. */
export function overrideOf(
  adapter: EditAdapter,
  props: Props,
  entry: BlockEdit,
): Record<string, unknown> | undefined {
  let shown = props;
  let merged: Record<string, unknown> | undefined;
  for (const edit of historyOf(entry)) {
    const next = adapter.override(shown, edit);
    if (next === undefined) continue;
    merged = { ...merged, ...next };
    shown = { ...shown, ...next };
  }
  return merged;
}

// A Map, not an object literal: the key is a block type from the document, and "constructor" or
// "__proto__" must not find something on the prototype.
const ADAPTERS: ReadonlyMap<string, EditAdapter> = new Map([
  ["callout", calloutAdapter],
  ["insight", insightAdapter],
]);

export function editAdapterFor(blockType: string): EditAdapter | undefined {
  return ADAPTERS.get(blockType);
}
