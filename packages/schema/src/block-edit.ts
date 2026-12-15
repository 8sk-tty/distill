/**
 * Types of the block-edit contract (m3.md §3.17). Type-only; the function that applies an edit is
 * `applyBlockEdit` in `edit.ts`.
 */

/** One change to the text of an `insight` or `callout` block, addressed by block id. */
export type BlockEdit =
  | {
      op: "edit";
      blockId: string;
      insight: { summary: string; highlights: string[]; concerns: string[] };
    }
  | { op: "edit"; blockId: string; callout: { body: string } }
  | { op: "markReviewed"; blockId: string }
  | { op: "restoreOriginal"; blockId: string };

/** The outcome of applying a `BlockEdit` to a document. */
export type ApplyBlockEditResult =
  | {
      ok: true;
      document: unknown;
      changed: boolean;
      /** `original_not_kept`: the AI text was too large to keep as `original`. */
      warnings: "original_not_kept"[];
    }
  | {
      ok: false;
      reason:
        | "document_invalid"
        | "block_not_found"
        | "block_not_editable"
        | "edit_invalid"
        | "no_original";
    };
