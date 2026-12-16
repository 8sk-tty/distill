// The edit UI (m3.md 3.17, T7). `renderToString` never runs effects and `packages/react/test` has no DOM, so
// this file covers what can be decided without a click: WHEN the UI is drawn (the visibility matrix, through
// the server markup), the pure parts it is built from (limits, the per-block-type adapter, the form
// reducer, the provisional text), and the markup of the closed state. Clicking, typing, Ctrl+Enter, Esc,
// IME and the focus return are covered in a real browser: e2e/tests/edit.spec.ts and mobile/edit.spec.ts.
import { describe, expect, test } from "bun:test";
import type { BlockEdit } from "@8sk-tty/distill-schema";
import { renderToString } from "react-dom/server";
import { editAdapterFor } from "../src/edit/registry.ts";
import { codePointLength, fieldProblem, remainingChars } from "../src/edit/limits.ts";
import {
  canSave,
  closedForm,
  formReducer,
  isDirty,
  openForm,
  type FormState,
} from "../src/edit/machine.ts";
import { editUiVisible } from "../src/edit/visibility.ts";
import { DistillRenderer } from "../src/index.ts";

const doc = (props: Record<string, unknown> = { body: "AI wrote this." }) => ({
  version: "1",
  meta: { title: "t" },
  root: {
    id: "root",
    type: "grid",
    children: [
      { id: "note", type: "callout", props },
      { id: "plain", type: "markdown", props: { content: "x" } },
    ],
  },
});

const noop = () => {};

describe("editUiVisible: the conditions of m3.md 3.17", () => {
  const base = {
    editable: true,
    hasHandler: true,
    mode: "report",
    target: "screen",
    presenting: false,
  } as const;
  test("shown when editable, with a handler, in report or dashboard on screen", () => {
    expect(editUiVisible(base)).toBe(true);
    expect(editUiVisible({ ...base, mode: "dashboard" })).toBe(true);
  });
  test.each([
    ["not editable", { editable: false }],
    ["no handler", { hasHandler: false }],
    ["slides mode", { mode: "slides" }],
    ["print target", { target: "print" }],
    ["presenting", { presenting: true }],
  ] as const)("hidden: %s", (_name, change) => {
    expect(editUiVisible({ ...base, ...change })).toBe(false);
  });
});

describe("the edit button in the server markup", () => {
  const BUTTON = "data-distill-edit-button";
  test("a callout gets an edit button when the host opts in", () => {
    const html = renderToString(<DistillRenderer document={doc()} editable onBlockEdit={noop} />);
    expect(html).toContain(BUTTON);
    // One button: the markdown block is not editable in M3.
    expect(html.split(BUTTON).length - 1).toBe(1);
  });
  test("no button without editable, without a handler, or in print", () => {
    for (const el of [
      <DistillRenderer key="a" document={doc()} onBlockEdit={noop} />,
      <DistillRenderer key="b" document={doc()} editable />,
      <DistillRenderer key="c" document={doc()} editable onBlockEdit={noop} target="print" />,
    ])
      expect(renderToString(el)).not.toContain(BUTTON);
  });
  test("the closed state draws no form and no menu when nothing can be done", () => {
    const html = renderToString(
      <DistillRenderer
        document={doc({ body: "Reviewed.", reviewStatus: "reviewed" })}
        editable
        onBlockEdit={noop}
      />,
    );
    expect(html).toContain(BUTTON);
    expect(html).not.toContain("<textarea");
    // Reviewed and no original: neither "mark reviewed" nor "restore" applies, so no menu button.
    expect(html).not.toContain("data-distill-edit-menu");
  });
  test("a menu button appears when an action applies", () => {
    const ai = renderToString(<DistillRenderer document={doc()} editable onBlockEdit={noop} />);
    expect(ai).toContain("data-distill-edit-menu"); // mark reviewed (no status)
    const edited = renderToString(
      <DistillRenderer
        document={doc({
          body: "Edited.",
          reviewStatus: "edited",
          original: { body: "AI.", format: "text" },
        })}
        editable
        onBlockEdit={noop}
      />,
    );
    expect(edited).toContain("data-distill-edit-menu"); // restore
  });
  test("the polite live region is part of the actions and starts empty", () => {
    const html = renderToString(<DistillRenderer document={doc()} editable onBlockEdit={noop} />);
    expect(html).toMatch(
      /aria-live="polite"[^>]*><\/span>|<span[^>]*aria-live="polite"[^>]*><\/span>/,
    );
  });
});

describe("limits (the same rule as applyBlockEdit)", () => {
  test("characters are counted as code points", () => {
    expect(codePointLength("abc")).toBe(3);
    expect(codePointLength("😀😀")).toBe(2); // 4 UTF-16 units
    expect(codePointLength("")).toBe(0);
  });
  const body = editAdapterFor("callout")!.fields[0]!;
  test("the callout body: 1 to 10,000 characters, never blank", () => {
    expect(body.limit).toBe(10_000);
    expect(fieldProblem(body, "")).toBe("empty");
    expect(fieldProblem(body, "   \n")).toBe("empty");
    expect(fieldProblem(body, "a".repeat(10_000))).toBeUndefined();
    expect(fieldProblem(body, "a".repeat(10_001))).toBe("over");
    expect(fieldProblem(body, "😀".repeat(10_000))).toBeUndefined(); // 20,000 UTF-16 units, 10,000 characters
  });
  test("the remaining count goes negative when over", () => {
    expect(remainingChars(body, "a".repeat(9_990))).toBe(10);
    expect(remainingChars(body, "a".repeat(10_003))).toBe(-3);
  });
});

describe("the callout adapter", () => {
  const adapter = editAdapterFor("callout")!;
  test("only insight-ready types are registered: callout now, an unknown type never", () => {
    expect(editAdapterFor("callout")).toBeDefined();
    expect(editAdapterFor("markdown")).toBeUndefined();
    // A lookup keyed by document data: a prototype key is not a block type.
    expect(editAdapterFor("constructor")).toBeUndefined();
    expect(editAdapterFor("__proto__")).toBeUndefined();
    expect(editAdapterFor("toString")).toBeUndefined();
  });
  test("initial values are the text as it is (a text body too)", () => {
    expect(adapter.initial({ body: "Plain **text**", format: "text" })).toEqual(["Plain **text**"]);
  });
  test("toEdit builds the BlockEdit applyBlockEdit takes", () => {
    expect(adapter.toEdit("note", ["New text"])).toEqual({
      op: "edit",
      blockId: "note",
      callout: { body: "New text" },
    });
  });

  describe("override: what a saved edit shows until the document changes", () => {
    const edit: BlockEdit = { op: "edit", blockId: "note", callout: { body: "Mine" } };
    test("an edit shows the new text as markdown, edited, and keeps the AI text for restore", () => {
      expect(adapter.override({ body: "AI", format: "text" }, edit)).toEqual({
        body: "Mine",
        format: "markdown",
        reviewStatus: "edited",
        original: { body: "AI", format: "text" },
      });
    });
    test("a second edit keeps the original the first one stored", () => {
      const props = {
        body: "First",
        format: "markdown",
        reviewStatus: "edited",
        original: { body: "AI", format: "text" },
      };
      expect(adapter.override(props, edit)).toEqual({
        body: "Mine",
        format: "markdown",
        reviewStatus: "edited",
        original: { body: "AI", format: "text" },
      });
    });
    test("an edited block with no original keeps none (nothing to restore to)", () => {
      const out = adapter.override({ body: "First", reviewStatus: "edited" }, edit);
      expect(out?.original).toBeUndefined();
      expect(out?.body).toBe("Mine");
    });
    test("markReviewed: reviewed when the status is absent or ai, nothing for edited", () => {
      const mark: BlockEdit = { op: "markReviewed", blockId: "note" };
      expect(adapter.override({ body: "AI" }, mark)).toEqual({ reviewStatus: "reviewed" });
      expect(adapter.override({ body: "AI", reviewStatus: "ai" }, mark)).toEqual({
        reviewStatus: "reviewed",
      });
      expect(adapter.override({ body: "E", reviewStatus: "edited" }, mark)).toBeUndefined();
      expect(adapter.override({ body: "R", reviewStatus: "reviewed" }, mark)).toBeUndefined();
    });
    test("restoreOriginal brings the AI text back, as ai, and drops the original", () => {
      const restore: BlockEdit = { op: "restoreOriginal", blockId: "note" };
      const out = adapter.override(
        {
          body: "Mine",
          format: "markdown",
          reviewStatus: "edited",
          original: { body: "AI", format: "text" },
        },
        restore,
      );
      expect(out).toEqual({
        body: "AI",
        format: "text",
        reviewStatus: "ai",
        original: undefined,
      });
    });
    test("restoreOriginal of an original with no format clears the format too", () => {
      const out = adapter.override(
        { body: "Mine", format: "markdown", reviewStatus: "edited", original: { body: "AI" } },
        { op: "restoreOriginal", blockId: "note" },
      );
      expect(out).toMatchObject({ body: "AI", format: undefined, reviewStatus: "ai" });
    });
    test("restoreOriginal with no original changes nothing", () => {
      expect(
        adapter.override(
          { body: "Mine", reviewStatus: "edited" },
          {
            op: "restoreOriginal",
            blockId: "note",
          },
        ),
      ).toBeUndefined();
    });
    test("an edit of another block type's shape is ignored", () => {
      expect(
        adapter.override(
          { body: "AI" },
          {
            op: "edit",
            blockId: "note",
            insight: { summary: "s", highlights: [], concerns: [] },
          },
        ),
      ).toBeUndefined();
    });
  });

  describe("which review actions apply", () => {
    test("mark reviewed: no status or ai", () => {
      expect(adapter.canMarkReviewed({ body: "x" })).toBe(true);
      expect(adapter.canMarkReviewed({ body: "x", reviewStatus: "ai" })).toBe(true);
      expect(adapter.canMarkReviewed({ body: "x", reviewStatus: "reviewed" })).toBe(false);
      expect(adapter.canMarkReviewed({ body: "x", reviewStatus: "edited" })).toBe(false);
    });
    test("restore: an original exists", () => {
      expect(adapter.canRestore({ body: "x" })).toBe(false);
      expect(adapter.canRestore({ body: "x", original: { body: "y" } })).toBe(true);
    });
  });
});

describe("the form reducer", () => {
  const fields = editAdapterFor("callout")!.fields;
  const opened = (text = "AI text"): FormState => formReducer(closedForm, openForm([text]));
  test("opening copies the current text; a pristine form is not dirty and cannot save", () => {
    const s = opened();
    expect(s.open).toBe(true);
    expect(s.values).toEqual(["AI text"]);
    expect(isDirty(s)).toBe(false);
    expect(canSave(s, fields)).toBe(false);
  });
  test("typing makes it dirty and saveable; a blank or over-long text is not", () => {
    let s = formReducer(opened(), { type: "change", index: 0, value: "Changed" });
    expect(isDirty(s)).toBe(true);
    expect(canSave(s, fields)).toBe(true);
    s = formReducer(s, { type: "change", index: 0, value: "  " });
    expect(canSave(s, fields)).toBe(false);
    s = formReducer(s, { type: "change", index: 0, value: "a".repeat(10_001) });
    expect(canSave(s, fields)).toBe(false);
  });
  test("typing the original text back is not dirty", () => {
    const s = formReducer(formReducer(opened("AI"), { type: "change", index: 0, value: "AI!" }), {
      type: "change",
      index: 0,
      value: "AI",
    });
    expect(isDirty(s)).toBe(false);
  });
  test("saving disables save (no double submit); failing keeps the text and says so", () => {
    let s = formReducer(opened(), { type: "change", index: 0, value: "Changed" });
    s = formReducer(s, { type: "saving" });
    expect(s.saving).toBe(true);
    expect(canSave(s, fields)).toBe(false);
    s = formReducer(s, { type: "failed" });
    expect(s).toMatchObject({ open: true, saving: false, failed: true, values: ["Changed"] });
    expect(canSave(s, fields)).toBe(true); // retry
    s = formReducer(s, { type: "change", index: 0, value: "Changed again" });
    expect(s.failed).toBe(false); // the message belongs to the text it was about
  });
  test("a successful save closes the form", () => {
    const s = formReducer(formReducer(opened(), { type: "saving" }), { type: "saved" });
    expect(s).toEqual(closedForm);
  });
  test("cancel closes at once when nothing changed, asks first when it did", () => {
    expect(formReducer(opened(), { type: "cancel" })).toEqual(closedForm);
    const dirty = formReducer(opened(), { type: "change", index: 0, value: "x" });
    const asked = formReducer(dirty, { type: "cancel" });
    expect(asked).toMatchObject({ open: true, confirming: true, values: ["x"] });
    expect(formReducer(asked, { type: "keepEditing" })).toMatchObject({
      open: true,
      confirming: false,
      values: ["x"],
    });
    expect(formReducer(asked, { type: "discard" })).toEqual(closedForm);
  });
  test("cancel is ignored while saving", () => {
    const s = formReducer(formReducer(opened(), { type: "change", index: 0, value: "x" }), {
      type: "saving",
    });
    expect(formReducer(s, { type: "cancel" })).toBe(s);
  });
  describe("Esc", () => {
    test("closes only when nothing changed", () => {
      expect(formReducer(opened(), { type: "escape", composing: false })).toEqual(closedForm);
      const dirty = formReducer(opened(), { type: "change", index: 0, value: "x" });
      expect(formReducer(dirty, { type: "escape", composing: false })).toBe(dirty);
    });
    test("during IME composition it does nothing (Esc cancels the composition, not the form)", () => {
      const s = opened();
      expect(formReducer(s, { type: "escape", composing: true })).toBe(s);
    });
    test("on the discard question it means keep editing", () => {
      const asked = formReducer(formReducer(opened(), { type: "change", index: 0, value: "x" }), {
        type: "cancel",
      });
      expect(formReducer(asked, { type: "escape", composing: false })).toMatchObject({
        open: true,
        confirming: false,
      });
    });
    test("not while saving", () => {
      const s = formReducer(opened(), { type: "saving" });
      expect(formReducer(s, { type: "escape", composing: false })).toBe(s);
    });
  });
});
