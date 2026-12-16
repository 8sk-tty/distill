// Which block types can be edited, and how (m3.md 3.17). One adapter per type: its fields, how its props
// become field values and back into a `BlockEdit`, and what a saved edit shows until the document changes.
// Only `callout` is registered in this task; the insight block adds its adapter here.
import type { BlockEdit } from "@8sk-tty/distill-schema";
import type { ComponentType } from "react";
import { Callout } from "../blocks/callout/index.tsx";
import type { MarkdownVariant } from "../blocks/markdown/index.tsx";
import type { BlockComponentProps } from "../types.ts";
import { CALLOUT_BODY_MAX, type FieldSpec } from "./limits.ts";

type Props = Readonly<Record<string, unknown>>;

export interface EditAdapter {
  /** The text fields of the form, in order. Values are passed around as a list in this order. */
  fields: readonly FieldSpec[];
  /** The field values the form opens with: the text as it is now (a `text` body too). */
  initial(props: Props): string[];
  /** The `edit` operation for the saved values. */
  toEdit(blockId: string, values: readonly string[]): BlockEdit;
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
  /** Markdown of the preview for the values (what the block draws after the save). */
  preview(values: readonly string[]): string;
  /** What the preview may draw, the same variant the block uses for this text. */
  previewVariant: MarkdownVariant;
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
  preview: (values) => values[0] ?? "",
  previewVariant: "headingsAsParagraph",
  // The component takes its own props type; here the props are the document's, already checked by the schema.
  View: Callout as unknown as ComponentType<BlockComponentProps<Props>>,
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
const ADAPTERS: ReadonlyMap<string, EditAdapter> = new Map([["callout", calloutAdapter]]);

export function editAdapterFor(blockType: string): EditAdapter | undefined {
  return ADAPTERS.get(blockType);
}
