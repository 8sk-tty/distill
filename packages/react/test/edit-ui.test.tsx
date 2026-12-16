// The edit UI (m3.md 3.17, T7). `renderToString` never runs effects and `packages/react/test` has no DOM, so
// this file covers what can be decided without a click: WHEN the UI is drawn (the visibility matrix, through
// the server markup), the pure parts it is built from (limits, the per-block-type adapter, the form
// reducer, the provisional text), and the markup of the closed state. Clicking, typing, Ctrl+Enter, Esc,
// IME and the focus return are covered in a real browser: e2e/tests/edit.spec.ts and mobile/edit.spec.ts.
import { describe, expect, test } from "bun:test";
import { applyBlockEdit, type BlockEdit } from "@8sk-tty/distill-schema";
import { renderToString } from "react-dom/server";
import { EditForm } from "../src/edit/edit-form.tsx";
import { getMessages } from "../src/i18n/index.ts";
import { chainEdit, editAdapterFor, overrideOf } from "../src/edit/registry.ts";
import {
  codePointLength,
  fieldProblem,
  type FieldSpec,
  LIST_ITEM_MAX,
  LIST_ITEMS_MAX,
  fieldChanged,
  listItems,
  ORIGINAL_MAX,
  remainingChars,
  splitsOnEdit,
  SUMMARY_MAX,
} from "../src/edit/limits.ts";
import {
  canSave,
  closedForm,
  escapeActs,
  formReducer,
  isDirty,
  liveForm,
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
  test("only callout and insight are registered; any other type, and a prototype key, never", () => {
    expect(editAdapterFor("callout")).toBeDefined();
    expect(editAdapterFor("insight")).toBeDefined();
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
    expect(adapter.toEdit("note", ["New text"], { body: "AI text" })).toEqual({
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

describe("operations that follow each other before the host sends a new document", () => {
  const adapter = editAdapterFor("callout")!;
  const edited = {
    body: "Mine",
    format: "markdown",
    reviewStatus: "edited",
    original: { body: "AI", format: "text" },
  };
  const restore: BlockEdit = { op: "restoreOriginal", blockId: "note" };
  const mark: BlockEdit = { op: "markReviewed", blockId: "note" };
  const edit = (body: string): BlockEdit => ({ op: "edit", blockId: "note", callout: { body } });

  test("restore, then mark reviewed: the AI text, reviewed (the second starts from the first, not from the document)", () => {
    const entry = chainEdit(chainEdit(undefined, restore), mark);
    expect(overrideOf(adapter, edited, entry)).toMatchObject({
      body: "AI",
      format: "text",
      reviewStatus: "reviewed",
    });
  });
  test("mark reviewed, then edit: the new text, edited, with the AI text kept for restore", () => {
    const ai = { body: "AI", format: "text" };
    const entry = chainEdit(chainEdit(undefined, mark), edit("Mine"));
    expect(overrideOf(adapter, ai, entry)).toEqual({
      body: "Mine",
      format: "markdown",
      reviewStatus: "edited",
      original: { body: "AI", format: "text" },
    });
  });
  test("edited text is not marked reviewed: the second operation sees the first one's result", () => {
    // `markReviewed` applies to no status or "ai" only, so after an edit it changes nothing.
    const entry = chainEdit(chainEdit(undefined, edit("Mine")), mark);
    expect(overrideOf(adapter, { body: "AI", format: "text" }, entry)).toMatchObject({
      reviewStatus: "edited",
    });
  });
  test("restore, then edit again: the second edit keeps the restored AI text as its original", () => {
    const entry = chainEdit(chainEdit(undefined, restore), edit("Again"));
    expect(overrideOf(adapter, edited, entry)).toMatchObject({
      body: "Again",
      reviewStatus: "edited",
      original: { body: "AI", format: "text" },
    });
  });
  test("one operation is what override says; none that changes anything is undefined", () => {
    expect(overrideOf(adapter, edited, chainEdit(undefined, restore))).toEqual(
      adapter.override(edited, restore),
    );
    expect(
      overrideOf(adapter, { body: "AI", reviewStatus: "reviewed" }, chainEdit(undefined, mark)),
    ).toBe(undefined);
  });
  test("an entry that was not chained (a plain edit) still works, as a list of one", () => {
    expect(overrideOf(adapter, edited, restore)).toEqual(adapter.override(edited, restore));
  });
  test("chaining never changes the entries it was built from", () => {
    const first = chainEdit(undefined, restore);
    const second = chainEdit(first, mark);
    expect(second).not.toBe(first);
    expect(overrideOf(adapter, edited, first)).toMatchObject({ reviewStatus: "ai" });
  });
});

describe("the form reducer", () => {
  const fields = editAdapterFor("callout")!.fields;
  const opened = (text = "AI text"): FormState => formReducer(closedForm, openForm("note", [text]));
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
  test("a form belongs to the block it opened for", () => {
    expect(opened().blockId).toBe("note");
    expect(closedForm.blockId).toBe("");
  });
  test("save is blocked while a review action is running (never a silent no-op)", () => {
    const s = formReducer(opened(), { type: "change", index: 0, value: "Changed" });
    expect(canSave(s, fields)).toBe(true);
    expect(canSave(s, fields, true)).toBe(false);
  });
  test("save is off while the discard question shows, so Ctrl+Enter and submit cannot save what is being discarded", () => {
    const dirty = formReducer(opened(), { type: "change", index: 0, value: "Changed" });
    expect(canSave(dirty, fields)).toBe(true);
    const asked = formReducer(dirty, { type: "cancel" });
    expect(asked.confirming).toBe(true);
    expect(canSave(asked, fields)).toBe(false);
    // "Keep editing" answers the question: the same text can be saved again.
    expect(canSave(formReducer(asked, { type: "keepEditing" }), fields)).toBe(true);
  });
  test("reset closes the form whatever it was doing", () => {
    const s = formReducer(formReducer(opened(), { type: "change", index: 0, value: "x" }), {
      type: "saving",
    });
    expect(formReducer(s, { type: "reset" })).toEqual(closedForm);
  });
  describe("liveForm: a form is only live for the block and the text it opened with", () => {
    const dirty = formReducer(opened("AI"), { type: "change", index: 0, value: "Mine" });
    test("the same block with the same text keeps its form, edits and all (a document change that left it alone)", () => {
      expect(liveForm(dirty, "note", ["AI"])).toBe(dirty);
    });
    test("another block at the same place gets no form: its values were typed for the first one", () => {
      expect(liveForm(dirty, "other", ["AI"])).toBe(closedForm);
    });
    test("a block whose text changed under the form gets no form (the edits were made on text that is gone)", () => {
      expect(liveForm(dirty, "note", ["AI, rewritten"])).toBe(closedForm);
    });
    test("nothing editable (no adapter, UI hidden) means no form", () => {
      expect(liveForm(dirty, "note", undefined)).toBe(closedForm);
    });
    test("a closed form stays as it is", () => {
      expect(liveForm(closedForm, "note", ["AI"])).toBe(closedForm);
    });
  });
  describe("Esc", () => {
    test("closes only when nothing changed", () => {
      expect(formReducer(opened(), { type: "escape" })).toEqual(closedForm);
      const dirty = formReducer(opened(), { type: "change", index: 0, value: "x" });
      expect(formReducer(dirty, { type: "escape" })).toBe(dirty);
    });
    test("on the discard question it means keep editing", () => {
      const asked = formReducer(formReducer(opened(), { type: "change", index: 0, value: "x" }), {
        type: "cancel",
      });
      expect(formReducer(asked, { type: "escape" })).toMatchObject({
        open: true,
        confirming: false,
      });
    });
    test("not while saving", () => {
      const s = formReducer(opened(), { type: "saving" });
      expect(formReducer(s, { type: "escape" })).toBe(s);
    });
  });
  describe("escapeActs: Esc is the form's only when it does something", () => {
    const changed = formReducer(opened(), { type: "change", index: 0, value: "x" });
    test("a form with no changes (it closes) and the discard question (it is answered) act", () => {
      expect(escapeActs(opened())).toBe(true);
      expect(escapeActs(formReducer(changed, { type: "cancel" }))).toBe(true);
    });
    test("a form with changes, one that is saving and a closed one do nothing, so the host may use the key", () => {
      expect(escapeActs(changed)).toBe(false);
      expect(escapeActs(formReducer(opened(), { type: "saving" }))).toBe(false);
      expect(escapeActs(closedForm)).toBe(false);
    });
    test("it agrees with the reducer in every state: acts exactly when Esc changes the state", () => {
      const states = [
        closedForm,
        opened(),
        changed,
        formReducer(changed, { type: "cancel" }),
        formReducer(changed, { type: "saving" }),
        formReducer(formReducer(changed, { type: "saving" }), { type: "failed" }),
      ];
      for (const s of states) expect(escapeActs(s)).toBe(formReducer(s, { type: "escape" }) !== s);
    });
  });
});

// ---- the insight (m3.md 3.17, T7 part 2) ----

describe("limits of the insight fields (the same rule as applyBlockEdit)", () => {
  const [summary, highlights, concerns] = editAdapterFor("insight")!.fields as [
    FieldSpec,
    FieldSpec,
    FieldSpec,
  ];
  test("the numbers are the schema's: summary 20,000, 20 items of 2,000", () => {
    expect([SUMMARY_MAX, LIST_ITEMS_MAX, LIST_ITEM_MAX]).toEqual([20_000, 20, 2_000]);
    expect(summary).toMatchObject({ label: "summaryLabel", limit: 20_000 });
    expect(highlights).toMatchObject({ label: "highlightsLabel", limit: 2_000 });
    expect(concerns).toMatchObject({ label: "concernsLabel", limit: 2_000 });
    expect(highlights.list?.maxItems).toBe(20);
    expect(concerns.list?.maxItems).toBe(20);
    expect(summary.list).toBeUndefined();
  });
  test("the summary: 1 to 20,000 characters, never blank", () => {
    expect(fieldProblem(summary, "")).toBe("empty");
    expect(fieldProblem(summary, " \n ")).toBe("empty");
    expect(fieldProblem(summary, "a".repeat(20_000))).toBeUndefined();
    expect(fieldProblem(summary, "a".repeat(20_001))).toBe("over");
    expect(fieldProblem(summary, "😀".repeat(20_000))).toBeUndefined();
  });
  test("a list is one item per line: blank lines (and CR) are skipped, spaces inside are kept", () => {
    expect(listItems("")).toEqual([]);
    expect(listItems("a\n\n   \nb\r\nc\r\n")).toEqual(["a", "b", "c"]);
    expect(listItems("  keep  spaces ")).toEqual(["  keep  spaces "]);
  });
  test("a list may be empty; up to 20 items; blank lines do not count", () => {
    expect(fieldProblem(highlights, "")).toBeUndefined();
    expect(fieldProblem(highlights, "\n\n")).toBeUndefined();
    const twenty = Array.from({ length: 20 }, (_, i) => `item ${i}`);
    expect(fieldProblem(highlights, twenty.join("\n"))).toBeUndefined();
    expect(fieldProblem(highlights, `${twenty.join("\n\n\n")}\n\n`)).toBeUndefined();
    expect(fieldProblem(highlights, [...twenty, "one more"].join("\n"))).toBe("tooMany");
  });
  test("each item: at most 2,000 characters, counted as code points", () => {
    expect(fieldProblem(concerns, "a".repeat(2_000))).toBeUndefined();
    expect(fieldProblem(concerns, `ok\n${"a".repeat(2_001)}`)).toBe("over");
    expect(fieldProblem(concerns, "😀".repeat(2_000))).toBeUndefined();
    // Two items of 1,500 are fine: the cap is per item, not for the field.
    expect(fieldProblem(concerns, `${"a".repeat(1_500)}\n${"b".repeat(1_500)}`)).toBeUndefined();
  });
  test("the remaining count of a list is that of its longest item", () => {
    expect(remainingChars(highlights, `short\n${"a".repeat(1_990)}`)).toBe(10);
    expect(remainingChars(highlights, "a".repeat(2_003))).toBe(-3);
    expect(remainingChars(highlights, "")).toBe(2_000);
  });
});

describe("the insight adapter", () => {
  const adapter = editAdapterFor("insight")!;
  const props = {
    summary: "Sales rose.",
    format: "text",
    highlights: [{ text: "Up 5%" }, { text: "Stable" }],
    concerns: null,
  };

  test("fields: summary, highlights, concerns, in that order", () => {
    expect(adapter.fields.map((f) => f.label)).toEqual([
      "summaryLabel",
      "highlightsLabel",
      "concernsLabel",
    ]);
  });
  test("initial values: the summary as it is, each list one item per line (null or absent: empty)", () => {
    expect(adapter.initial(props)).toEqual(["Sales rose.", "Up 5%\nStable", ""]);
    expect(adapter.initial({ summary: "s" })).toEqual(["s", "", ""]);
    expect(adapter.initial({ summary: "s", highlights: [], concerns: [{ text: "x" }] })).toEqual([
      "s",
      "",
      "x",
    ]);
  });
  test("toEdit sends the insight shape of BlockEdit: items as strings, blank lines left out", () => {
    expect(adapter.toEdit("in", ["New", "a\n\n b \r\nc", ""], props)).toEqual({
      op: "edit",
      blockId: "in",
      insight: { summary: "New", highlights: ["a", " b ", "c"], concerns: [] },
    });
  });

  // The provisional text must be what applyBlockEdit writes, or the block would change when the host's
  // document arrives. Each case runs the real function and compares what the block shows.
  describe("override mirrors applyBlockEdit", () => {
    const docOf = (p: Record<string, unknown>) => ({
      version: "1",
      meta: { title: "t" },
      root: { id: "root", type: "grid", children: [{ id: "in", type: "insight", props: p }] },
    });
    const KEYS = ["summary", "highlights", "concerns", "format", "reviewStatus", "original"];
    const check = (p: Record<string, unknown>, edit: BlockEdit) => {
      const result = applyBlockEdit(docOf(p), edit);
      if (!result.ok) throw new Error(`applyBlockEdit refused: ${result.reason}`);
      const shown = adapter.override(p, edit);
      if (!result.changed) {
        expect(shown).toBeUndefined();
        return;
      }
      const next = (result.document as ReturnType<typeof docOf>).root.children[0]!.props as Record<
        string,
        unknown
      >;
      const merged: Record<string, unknown> = { ...p, ...shown };
      for (const k of KEYS) expect([k, merged[k]]).toEqual([k, next[k]]);
    };
    const edit = (
      summary: string,
      highlights: string[] = [],
      concerns: string[] = [],
    ): BlockEdit => ({
      op: "edit",
      blockId: "in",
      insight: { summary, highlights, concerns },
    });

    test("an edit of the summary only: lists keep what the document has", () => {
      check(props, edit("New summary", ["Up 5%", "Stable"], []));
    });
    test("lists changed: items become { text }, an emptied list becomes null", () => {
      check(props, edit("Sales rose.", ["Only one"], ["New concern"]));
      check(props, edit("Sales rose.", [], []));
    });
    test("the AI text before the first edit is kept, with its lists and format", () => {
      check(props, edit("Mine", ["Up 5%", "Stable"], []));
      check({ summary: "s" }, edit("Mine"));
    });
    test("an already edited block keeps its original; an edited one with none keeps none", () => {
      const original = { summary: "AI", highlights: [{ text: "ai item" }], format: "text" };
      check(
        { summary: "First", format: "markdown", reviewStatus: "edited", original },
        edit("Mine"),
      );
      check({ summary: "First", format: "markdown", reviewStatus: "edited" }, edit("Mine"));
    });
    test("the same text changes nothing (changed: false)", () => {
      check(props, edit("Sales rose.", ["Up 5%", "Stable"], []));
      check({ summary: "s", highlights: null }, edit("s"));
    });
    test("an original over 20,000 characters is not kept (original_not_kept)", () => {
      const big = { summary: "a".repeat(15_000), highlights: [{ text: "b".repeat(5_001) }] };
      check(big, edit("Short"));
      expect(adapter.override(big, edit("Short"))?.original).toBeUndefined();
    });
    test("restoreOriginal: the AI text, its lists and its format, ai, original gone", () => {
      const edited = {
        summary: "Mine",
        format: "markdown",
        highlights: [{ text: "mine" }],
        concerns: [{ text: "my concern" }],
        reviewStatus: "edited",
        original: { summary: "AI", highlights: [{ text: "ai" }], format: "text" },
      };
      check(edited, { op: "restoreOriginal", blockId: "in" });
      // An original without a list or format: the key is gone after the restore, as applyBlockEdit does it.
      check({ ...edited, original: { summary: "AI" } }, { op: "restoreOriginal", blockId: "in" });
    });
    test("markReviewed", () => {
      const mark: BlockEdit = { op: "markReviewed", blockId: "in" };
      check({ summary: "s" }, mark);
      check({ summary: "s", reviewStatus: "ai" }, mark);
      check({ summary: "s", reviewStatus: "edited" }, mark);
      check({ summary: "s", reviewStatus: "reviewed" }, mark);
    });
  });

  describe("which review actions apply", () => {
    test("mark reviewed: no status or ai", () => {
      expect(adapter.canMarkReviewed({ summary: "x" })).toBe(true);
      expect(adapter.canMarkReviewed({ summary: "x", reviewStatus: "ai" })).toBe(true);
      expect(adapter.canMarkReviewed({ summary: "x", reviewStatus: "reviewed" })).toBe(false);
      expect(adapter.canMarkReviewed({ summary: "x", reviewStatus: "edited" })).toBe(false);
    });
    test("restore needs an original; without one the host says no_original and the UI offers nothing", () => {
      expect(adapter.canRestore({ summary: "x", reviewStatus: "edited" })).toBe(false);
      expect(adapter.canRestore({ summary: "x", original: { summary: "y" } })).toBe(true);
      const edited = {
        version: "1",
        meta: { title: "t" },
        root: {
          id: "root",
          type: "grid",
          children: [
            { id: "in", type: "insight", props: { summary: "x", reviewStatus: "edited" } },
          ],
        },
      };
      expect(applyBlockEdit(edited, { op: "restoreOriginal", blockId: "in" })).toEqual({
        ok: false,
        reason: "no_original",
      });
      // The provisional text is not changed either.
      expect(
        adapter.override(
          { summary: "x", reviewStatus: "edited" },
          { op: "restoreOriginal", blockId: "in" },
        ),
      ).toBeUndefined();
    });
  });

  test("operations in a row: edit, then restore, then edit again start from what is on screen", () => {
    const edit = (summary: string): BlockEdit => ({
      op: "edit",
      blockId: "in",
      insight: { summary, highlights: [], concerns: [] },
    });
    const restore: BlockEdit = { op: "restoreOriginal", blockId: "in" };
    const ai = { summary: "AI", format: "text", highlights: [{ text: "ai item" }] };
    const first = chainEdit(undefined, edit("Mine"));
    expect(overrideOf(adapter, ai, first)).toMatchObject({
      summary: "Mine",
      reviewStatus: "edited",
      highlights: null,
      original: { summary: "AI", highlights: [{ text: "ai item" }], format: "text" },
    });
    const restored = chainEdit(first, restore);
    expect(overrideOf(adapter, ai, restored)).toMatchObject({
      summary: "AI",
      reviewStatus: "ai",
      highlights: [{ text: "ai item" }],
      format: "text",
    });
    const again = chainEdit(restored, edit("Again"));
    expect(overrideOf(adapter, ai, again)).toMatchObject({
      summary: "Again",
      reviewStatus: "edited",
      original: { summary: "AI", format: "text" },
    });
  });

  test("the preview parts: summary as headingsAsBold markdown, each list one inline-only item per line", () => {
    expect(adapter.preview(["# Title\n\ntext", "a\n\n**b**", ""])).toEqual([
      { label: "summaryLabel", markdown: "# Title\n\ntext", variant: "headingsAsBold" },
      { label: "highlightsLabel", items: ["a", "**b**"], variant: "inlineOnly" },
    ]);
    expect(adapter.preview(["", "", "x"])).toEqual([
      { label: "concernsLabel", items: ["x"], variant: "inlineOnly" },
    ]);
  });
  test("the callout preview is one part with no label", () => {
    expect(editAdapterFor("callout")!.preview(["**b**"])).toEqual([
      { markdown: "**b**", variant: "headingsAsParagraph" },
    ]);
  });
});

describe("the insight form (server markup)", () => {
  const messages = getMessages("en");
  const adapter = editAdapterFor("insight")!;
  const draw = (values: string[], tier: "wide" | "narrow" = "wide") => {
    const state: FormState = { ...formReducer(closedForm, openForm("in", ["s", "", ""])), values };
    return renderToString(
      <EditForm
        messages={messages}
        adapter={adapter}
        state={state}
        tier={tier}
        blockId="in"
        busy={false}
        printed={null}
        onChange={noop}
        onSave={noop}
        onCancel={noop}
        onDiscard={noop}
        onKeepEditing={noop}
        onEscape={() => false}
      />,
    );
  };
  // The class of the button holds "disabled:" variants, so the attribute itself is matched (`disabled=""`).
  const saveDisabled = (html: string) =>
    /<button[^>]*data-distill-edit-save=""[^>]*\sdisabled=""/.test(html) ||
    /<button[^>]*\sdisabled=""[^>]*data-distill-edit-save=""/.test(html);

  test("three labelled textareas (Summary, Highlights, Concerns); the lists say one item per line", () => {
    const html = draw(["Changed", "a", ""]);
    expect(html.match(/<textarea/g)).toHaveLength(3);
    for (const label of ["Summary", "Highlights", "Concerns"])
      expect(html).toContain(`>${label}</label>`);
    expect(html.split("One item per line").length - 1).toBe(2);
    // The summary keeps its remaining-characters counter.
    expect(html).toContain("Characters left: 19993");
    expect(saveDisabled(html)).toBe(false);
  });
  test("more than 20 items: the message names the limit and Save is disabled", () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `i${i}`).join("\n");
    const over = draw(["s2", lines(21), ""]);
    expect(over).toContain("Up to 20 items");
    expect(saveDisabled(over)).toBe(true);
    const fits = draw(["s2", lines(20), ""]);
    expect(fits).not.toContain("Up to 20 items");
    expect(saveDisabled(fits)).toBe(false);
  });
  test("an item over 2,000 characters says how many are over and disables Save", () => {
    const html = draw(["s2", "", "a".repeat(2_003)]);
    expect(html).toContain("Characters over: 3");
    expect(saveDisabled(html)).toBe(true);
  });
  test("a changed list with too many items and an item over 2,000 characters shows both messages", () => {
    const items = Array.from({ length: 21 }, (_, i) => `i${i}`);
    items[0] = "a".repeat(2_003);
    const html = draw(["s2", items.join("\n"), ""]);
    expect(html).toContain("Up to 20 items");
    expect(html).toContain("Characters over: 3");
    expect(saveDisabled(html)).toBe(true);
  });
  test("a blank summary disables Save even when a list changed", () => {
    expect(saveDisabled(draw(["  ", "a", ""]))).toBe(true);
  });
  test("emptying both lists is a valid edit", () => {
    const state: FormState = {
      ...formReducer(closedForm, openForm("in", ["s", "a", "b"])),
      values: ["s", "", ""],
    };
    expect(canSave(state, adapter.fields)).toBe(true);
  });
  test("the preview draws markdown the way the block does: headings as bold, items inline, no raw HTML", () => {
    const html = draw([
      "# Heading\n\nBody with <img src=x onerror=alert(1)>",
      "**bold** item\n# not a heading",
      "",
    ]);
    const preview = html.slice(html.indexOf("data-distill-edit-preview"));
    expect(preview).not.toMatch(/<h[1-6]/);
    expect(preview).toContain("<strong>Heading</strong>");
    expect(preview).toContain("<strong>bold</strong> item");
    expect(preview).not.toContain("<img");
    expect(preview).toContain("<li");
  });
});

// ---- round 1 fixes: an untouched list is not the person's edit ----
// The form opens a list as one item per line and splits it back on save. That round trip is not lossless (an item
// with a line break, a blank item), so a list the person did not change is not re-split: it goes back as the
// document has it. The limits are still checked on every field, changed or not: applyBlockEdit validates the whole
// edit (see "a field over its limit blocks Save, changed or not" below).

describe("a list the person did not change is sent back as it was (finding 1)", () => {
  const adapter = editAdapterFor("insight")!;
  const docOf = (p: Record<string, unknown>) => ({
    version: "1",
    meta: { title: "t" },
    root: { id: "root", type: "grid", children: [{ id: "in", type: "insight", props: p }] },
  });
  // An item that holds a line break, which the form shows as two lines.
  const broken = { summary: "Sales.", highlights: [{ text: "Sales up\n51%" }, { text: "Stable" }] };

  test("untouched: the items are the document's own, a line break inside one item kept", () => {
    const values = adapter.initial(broken);
    const sent = adapter.toEdit("in", ["New summary", values[1]!, values[2]!], broken);
    expect(sent).toEqual({
      op: "edit",
      blockId: "in",
      insight: { summary: "New summary", highlights: ["Sales up\n51%", "Stable"], concerns: [] },
    });
  });
  test("untouched: blank and space-only items are sent as they are, not dropped here", () => {
    const props = { summary: "s", highlights: [{ text: "a" }, { text: "" }, { text: "  " }] };
    const sent = adapter.toEdit("in", ["s2", ...adapter.initial(props).slice(1)], props);
    expect("insight" in sent && sent.insight.highlights).toEqual(["a", "", "  "]);
  });
  test("changed: only that list is split again, the other keeps the document's items", () => {
    const props = { ...broken, concerns: [{ text: "x\ny" }] };
    const [summary, , concerns] = adapter.initial(props) as [string, string, string];
    const sent = adapter.toEdit("in", [summary, "one\n\ntwo", concerns], props);
    expect("insight" in sent && sent.insight).toEqual({
      summary: "Sales.",
      highlights: ["one", "two"],
      concerns: ["x\ny"],
    });
  });
  test("a summary-only save leaves the document's highlights as one item with the line break", () => {
    const sent = adapter.toEdit("in", ["New summary", ...adapter.initial(broken).slice(1)], broken);
    const result = applyBlockEdit(docOf(broken), sent);
    if (!result.ok) throw new Error(result.reason);
    const props = (result.document as ReturnType<typeof docOf>).root.children[0]!.props as Record<
      string,
      unknown
    >;
    expect(props.summary).toBe("New summary");
    expect(props.highlights).toEqual([{ text: "Sales up\n51%" }, { text: "Stable" }]);
    // And the provisional text is the same as what the host stored.
    expect(adapter.override(broken, sent)).not.toHaveProperty("highlights");
  });
  test("a list typed back to what it was (blank lines only) counts as untouched", () => {
    const [, highlights, concerns] = adapter.initial(broken) as [string, string, string];
    const sent = adapter.toEdit("in", ["N", `${highlights}\n\n`, concerns], broken);
    expect("insight" in sent && sent.insight.highlights).toEqual(["Sales up\n51%", "Stable"]);
  });
});

describe("a field over its limit blocks Save, changed or not (the host checks the whole edit)", () => {
  // applyBlockEdit validates the WHOLE edit on every save (m3.md 3.17: the summary, the item count and every
  // item), so a field over a limit blocks Save and shows its message even when the person did not touch it.
  const adapter = editAdapterFor("insight")!;
  const items = (n: number) => Array.from({ length: n }, (_, i) => ({ text: `item ${i}` }));
  // The generator wrote 25 highlights and an item of 2,500 characters; the document's schema allows both.
  const long = { summary: "s", highlights: items(25), concerns: [{ text: "x".repeat(2_500) }] };
  const open = (props: Record<string, unknown>): FormState =>
    formReducer(
      closedForm,
      openForm("in", adapter.initial(props), adapter.fields, adapter.ownItems(props)),
    );
  const render = (state: FormState) =>
    renderToString(
      <EditForm
        messages={getMessages("en")}
        adapter={adapter}
        state={state}
        tier="wide"
        blockId="in"
        busy={false}
        printed={null}
        onChange={noop}
        onSave={noop}
        onCancel={noop}
        onDiscard={noop}
        onKeepEditing={noop}
        onEscape={() => false}
      />,
    );

  test("fieldChanged: a text by its characters, a list by its items", () => {
    const [summary, highlights] = adapter.fields as [FieldSpec, FieldSpec];
    expect(fieldChanged(summary, "a\n", "a")).toBe(true);
    expect(fieldChanged(summary, "a", "a")).toBe(false);
    expect(fieldChanged(highlights, "a\nb\n", "a\nb")).toBe(false);
    expect(fieldChanged(highlights, "a\n\n  \nb", "a\nb")).toBe(false);
    expect(fieldChanged(highlights, "a\nc", "a\nb")).toBe(true);
  });
  test("fieldProblem checks the value whether or not it changed", () => {
    const [, highlights, concerns] = adapter.fields as [FieldSpec, FieldSpec, FieldSpec];
    const [, h, c] = adapter.initial(long) as [string, string, string];
    expect(fieldProblem(highlights, h)).toBe("tooMany");
    expect(fieldProblem(concerns, c)).toBe("over");
    expect(fieldProblem(highlights, h.split("\n").slice(0, 20).join("\n"))).toBeUndefined();
  });
  test("an untouched list over the limits blocks a summary-only save", () => {
    const state = formReducer(open(long), { type: "change", index: 0, value: "Fixed typo" });
    expect(isDirty(state)).toBe(true);
    expect(canSave(state, adapter.fields)).toBe(false);
  });
  test("an untouched summary over its limit blocks a save of a list", () => {
    const props = { summary: "s".repeat(SUMMARY_MAX + 1), highlights: [{ text: "a" }] };
    const state = formReducer(open(props), { type: "change", index: 1, value: "a\nb" });
    expect(canSave(state, adapter.fields)).toBe(false);
  });
  test("fixing the list lets the save through", () => {
    let state = formReducer(open(long), { type: "change", index: 0, value: "Fixed typo" });
    state = formReducer(state, {
      type: "change",
      index: 1,
      value: (state.values[1] ?? "").split("\n").slice(0, 20).join("\n"),
    });
    state = formReducer(state, { type: "change", index: 2, value: "short" });
    expect(canSave(state, adapter.fields)).toBe(true);
  });
  test("the form flags the untouched over-limit list: both messages, aria-invalid, Save off", () => {
    const state = formReducer(open(long), { type: "change", index: 0, value: "Fixed typo" });
    const html = render(state);
    expect(html).toContain("Up to 20 items");
    expect(html).toContain("Characters over: 500");
    // (the class list holds "aria-invalid:" variants, so the attribute value is matched)
    expect(html.match(/aria-invalid="true"/g)).toHaveLength(2);
    expect(html).toMatch(/data-distill-edit-save=""[^>]*\sdisabled=""/);
  });
  test("a list that fits keeps the hint and no message", () => {
    const fits = { summary: "s", highlights: items(3), concerns: [{ text: "ok" }] };
    const html = render(formReducer(open(fits), { type: "change", index: 0, value: "t" }));
    expect(html).not.toContain("Up to 20 items");
    expect(html).not.toContain('aria-invalid="true"');
    expect(html).not.toMatch(/data-distill-edit-save=""[^>]*\sdisabled=""/);
  });
  test("the host (schema) refuses the same document, so the form is right to block it", () => {
    const sent = adapter.toEdit("in", ["Fixed typo", ...adapter.initial(long).slice(1)], long);
    const longDoc = {
      version: "1",
      meta: { title: "t" },
      root: { id: "root", type: "grid", children: [{ id: "in", type: "insight", props: long }] },
    };
    expect(applyBlockEdit(longDoc, sent)).toEqual({ ok: false, reason: "edit_invalid" });
  });
});

// A summary-only save of a document whose lists the form cannot round-trip: an item with a line break, a list that
// is null. The REAL applyBlockEdit (not the adapter's override) must keep both lists, and the block's own refs
// (refs belong to the block: a list item is `{ text }` only, so an item with refs is not a valid document), as they are.
describe("a summary-only save keeps the lists as the document has them (real applyBlockEdit)", () => {
  const adapter = editAdapterFor("insight")!;
  const props = {
    summary: "Sales.",
    format: "markdown",
    highlights: [{ text: "Sales up\n51 percent" }, { text: "Stable in April" }],
    concerns: null,
    refs: [{ blockId: "sales-chart", label: "Sales trend" }],
    reviewStatus: "ai",
  };
  const listDoc = {
    version: "1",
    meta: { title: "t" },
    root: { id: "root", type: "grid", children: [{ id: "in", type: "insight", props }] },
  };
  const propsOf = (document: unknown) =>
    (document as typeof listDoc).root.children[0]!.props as Record<string, unknown>;

  test("ok, and highlights (the line break), concerns (null) and refs are deep-equal to the original", () => {
    const [, highlights, concerns] = adapter.initial(props) as [string, string, string];
    const sent = adapter.toEdit("in", ["A person's reading.", highlights, concerns], props);
    const result = applyBlockEdit(listDoc, sent);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = propsOf(result.document);
    expect(next.summary).toBe("A person's reading.");
    expect(next.highlights).toEqual(props.highlights);
    expect(next.concerns).toBeNull();
    expect(next.refs).toEqual(props.refs);
    expect(next.reviewStatus).toBe("edited");
  });
  test("the provisional text leaves the same lists alone", () => {
    const [, highlights, concerns] = adapter.initial(props) as [string, string, string];
    const sent = adapter.toEdit("in", ["A person's reading.", highlights, concerns], props);
    const own = adapter.override(props, sent) ?? {};
    expect(own.summary).toBe("A person's reading.");
    expect(own).not.toHaveProperty("highlights");
    expect(own).not.toHaveProperty("concerns");
  });
});

// ---- round 3 fixes ----
// Finding 1: for a list the person did not change, the limit checks count the items `toEdit` will send (the
// document's own, blank ones skipped as the host does), not the lines of the textarea. A changed list is counted by
// its lines, because that is what is sent. Save must agree with the real applyBlockEdit in both cases.
// Finding 2: a list that holds a line break or an empty item shows a hint, because editing it splits and drops.

const roundDoc = (props: Record<string, unknown>) => ({
  version: "1",
  meta: { title: "t" },
  root: { id: "root", type: "grid", children: [{ id: "in", type: "insight", props }] },
});
const textItems = (...texts: string[]) => texts.map((text) => ({ text }));
const filler = (n: number) => textItems(...Array.from({ length: n }, (_, i) => `item ${i}`));

describe("Save agrees with the real applyBlockEdit for a list the person did not change (round 3, finding 1)", () => {
  const adapter = editAdapterFor("insight")!;
  const [, highlights] = adapter.fields as [FieldSpec, FieldSpec, FieldSpec];
  const open = (props: Record<string, unknown>): FormState =>
    formReducer(
      closedForm,
      openForm("in", adapter.initial(props), adapter.fields, adapter.ownItems(props)),
    );
  const change = (state: FormState, index: number, value: string) =>
    formReducer(state, { type: "change", index, value });
  /** What the form says (Save enabled) and what the host says (ok), after the same change. */
  const verdict = (props: Record<string, unknown>, edit: (s: FormState) => FormState) => {
    const state = edit(open(props));
    const sent = adapter.toEdit("in", state.values, props);
    return {
      save: canSave(state, adapter.fields),
      host: applyBlockEdit(roundDoc(props), sent).ok,
    };
  };

  test("case 1: 20 items, one with a line break: 21 lines, but Save is on and the host accepts", () => {
    const props = { summary: "s", highlights: [...filler(19), { text: "a\nb" }] };
    expect(listItems(adapter.initial(props)[1]!)).toHaveLength(21);
    expect(verdict(props, (s) => change(s, 0, "Fixed typo"))).toEqual({ save: true, host: true });
  });
  test("case 2: one item of 3,000 characters with a line break in it: Save is off and the host refuses", () => {
    const props = {
      summary: "s",
      highlights: textItems(`${"a".repeat(1_500)}\n${"b".repeat(1_500)}`),
    };
    // Each line is 1,500 characters, so counting the lines would say "fits".
    expect(remainingChars(highlights, adapter.initial(props)[1]!)).toBe(500);
    expect(verdict(props, (s) => change(s, 0, "Fixed typo"))).toEqual({ save: false, host: false });
  });
  test("blank and space-only items are not counted: 20 real items and two blank ones fit", () => {
    const props = { summary: "s", highlights: [...filler(20), { text: "" }, { text: "  " }] };
    expect(verdict(props, (s) => change(s, 0, "Fixed typo"))).toEqual({ save: true, host: true });
  });
  test("21 real items are too many, whatever the lines are", () => {
    const props = { summary: "s", highlights: filler(21) };
    expect(verdict(props, (s) => change(s, 0, "Fixed typo"))).toEqual({ save: false, host: false });
  });
  test("a changed list is counted by its lines: 21 lines is refused, 20 lines is accepted", () => {
    const props = { summary: "s", highlights: [...filler(19), { text: "a\nb" }] };
    const twenty = filler(20).map((i) => i.text);
    expect(verdict(props, (s) => change(s, 1, [...twenty, "one more"].join("\n")))).toEqual({
      save: false,
      host: false,
    });
    expect(verdict(props, (s) => change(s, 1, twenty.join("\n")))).toEqual({
      save: true,
      host: true,
    });
  });
  test("a changed list that fixes an over-long item lets the save through", () => {
    const props = {
      summary: "s",
      highlights: textItems(`${"a".repeat(1_500)}\n${"b".repeat(1_500)}`),
    };
    expect(
      verdict(props, (s) => change(s, 1, `${"a".repeat(1_500)}\n${"b".repeat(1_500)}\nc`)),
    ).toEqual({
      save: true,
      host: true,
    });
  });
  test("the checks take the document's items for an untouched list, the typed lines for a changed one", () => {
    const own = ["x".repeat(1_500) + "\n" + "y".repeat(1_500)];
    const text = own.join("\n");
    expect(remainingChars(highlights, text, { initial: text, own })).toBe(-1_001);
    expect(fieldProblem(highlights, text, { initial: text, own })).toBe("over");
    expect(fieldProblem(highlights, text)).toBeUndefined(); // no basis: the lines, as before
    // Changed: the typed lines count, the document's items do not.
    expect(fieldProblem(highlights, "short", { initial: text, own })).toBeUndefined();
  });
  test("the form draws what Save says: no limit message for the case 1 list, one for the case 2 list", () => {
    const render = (props: Record<string, unknown>) =>
      renderToString(
        <EditForm
          messages={getMessages("en")}
          adapter={adapter}
          state={change(open(props), 0, "Fixed typo")}
          tier="wide"
          blockId="in"
          busy={false}
          printed={null}
          onChange={noop}
          onSave={noop}
          onCancel={noop}
          onDiscard={noop}
          onKeepEditing={noop}
          onEscape={() => false}
        />,
      );
    const fits = render({ summary: "s", highlights: [...filler(19), { text: "a\nb" }] });
    expect(fits).not.toContain("Up to 20 items");
    expect(fits).not.toContain('aria-invalid="true"');
    expect(fits).not.toMatch(/data-distill-edit-save=""[^>]*\sdisabled=""/);
    const over = render({
      summary: "s",
      highlights: textItems(`${"a".repeat(1_500)}\n${"b".repeat(1_500)}`),
    });
    expect(over).toContain("Characters over: 1001");
    expect(over).toMatch(/data-distill-edit-save=""[^>]*\sdisabled=""/);
  });
  test("liveForm closes the form when the items under it were split differently, the text being the same", () => {
    const joined = open({ summary: "s", highlights: textItems("a\nb") });
    const current = ["s", "a\nb", ""];
    expect(liveForm(joined, "in", current, [undefined, ["a\nb"], []])).toBe(joined);
    expect(liveForm(joined, "in", current, [undefined, ["a", "b"], []])).toBe(closedForm);
  });
});

describe("a list that editing would split or empty shows a hint (round 3, finding 2)", () => {
  const adapter = editAdapterFor("insight")!;
  const NOTE_EN = "Editing this list splits items that have line breaks and drops empty items.";
  const open = (props: Record<string, unknown>): FormState =>
    formReducer(
      closedForm,
      openForm("in", adapter.initial(props), adapter.fields, adapter.ownItems(props)),
    );
  const render = (state: FormState, locale: "en" | "ja" = "en") =>
    renderToString(
      <EditForm
        messages={getMessages(locale)}
        adapter={adapter}
        state={state}
        tier="wide"
        blockId="in"
        busy={false}
        printed={null}
        onChange={noop}
        onSave={noop}
        onCancel={noop}
        onDiscard={noop}
        onKeepEditing={noop}
        onEscape={() => false}
      />,
    );
  const count = (html: string, text: string) => html.split(text).length - 1;
  /** The aria-describedby ids of each textarea, in order (summary, highlights, concerns). */
  const describedBy = (html: string) =>
    [...html.matchAll(/<textarea[^>]*>/g)].map(
      (m) => /aria-describedby="([^"]*)"/.exec(m[0])?.[1]?.split(" ") ?? [],
    );

  test("splitsOnEdit: a line break or a blank item, in the opening items", () => {
    expect(splitsOnEdit(["a\nb"])).toBe(true);
    expect(splitsOnEdit(["a\r\nb"])).toBe(true);
    expect(splitsOnEdit(["a", ""])).toBe(true);
    expect(splitsOnEdit(["a", "  "])).toBe(true);
    expect(splitsOnEdit(["a", "b"])).toBe(false);
    expect(splitsOnEdit([])).toBe(false);
    expect(splitsOnEdit(undefined)).toBe(false);
  });
  test("a multi-line item: the hint shows once, under that list only, and the textarea points at it", () => {
    const html = render(
      open({ summary: "s", highlights: textItems("a\nb", "c"), concerns: textItems("d") }),
    );
    expect(count(html, NOTE_EN)).toBe(1);
    const [summary, highlights, concerns] = describedBy(html);
    expect(summary).toHaveLength(1);
    expect(concerns).toHaveLength(1);
    expect(highlights).toHaveLength(2); // the counter and the hint
    const hintId = highlights![1]!;
    expect(html).toMatch(new RegExp(`<p[^>]*id="${hintId}"[^>]*>[^<]*${NOTE_EN}`));
  });
  test("an empty or space-only item shows it too, in each list that has one: one hint per field", () => {
    const html = render(
      open({ summary: "s", highlights: textItems("a", ""), concerns: textItems("  ", "b") }),
    );
    expect(count(html, NOTE_EN)).toBe(2);
  });
  test("plain one-line items, no list, or a form opened without the document's items: no hint", () => {
    expect(render(open({ summary: "s", highlights: textItems("a", "b") }))).not.toContain(NOTE_EN);
    expect(render(open({ summary: "s" }))).not.toContain(NOTE_EN);
    const old = formReducer(closedForm, openForm("in", ["s", "a\nb", ""], adapter.fields));
    expect(render(old)).not.toContain(NOTE_EN);
  });
  test("the hint stays while the person edits (it is about how the list opened)", () => {
    const state = formReducer(open({ summary: "s", highlights: textItems("a\nb") }), {
      type: "change",
      index: 1,
      value: "a\nb\nc",
    });
    expect(count(render(state), NOTE_EN)).toBe(1);
  });
  test("a Japanese form says it in Japanese", () => {
    const html = render(open({ summary: "s", highlights: textItems("a\nb") }), "ja");
    expect(html).not.toContain(NOTE_EN);
    expect(html).toContain("この一覧を編集すると");
  });
  test("a summary or a callout body with line breaks is no list: no hint", () => {
    expect(render(open({ summary: "one\ntwo" }))).not.toContain(NOTE_EN);
  });
});

describe("a change of blank lines only is not a change (finding 3)", () => {
  const adapter = editAdapterFor("insight")!;
  const props = { summary: "s", highlights: [{ text: "a" }, { text: "b" }] };
  const open = (): FormState =>
    formReducer(closedForm, openForm("in", adapter.initial(props), adapter.fields));
  const change = (state: FormState, index: number, value: string) =>
    formReducer(state, { type: "change", index, value });

  test("a trailing newline or an empty line in a list: not dirty, Save off", () => {
    for (const value of ["a\nb\n", "a\n\nb", "\na\nb", "a\n  \nb", "a\r\nb"]) {
      const s = change(open(), 1, value);
      expect([value, isDirty(s)]).toEqual([value, false]);
      expect([value, canSave(s, adapter.fields)]).toEqual([value, false]);
    }
  });
  test("an item changed, added or removed is dirty", () => {
    for (const value of ["a\nc", "a\nb\nc", "a", ""]) {
      const s = change(open(), 1, value);
      expect([value, isDirty(s)]).toEqual([value, true]);
      expect([value, canSave(s, adapter.fields)]).toEqual([value, true]);
    }
  });
  test("a text field is still compared as typed: a trailing newline in the summary is a change", () => {
    expect(isDirty(change(open(), 0, "s\n"))).toBe(true);
  });
  test("so Esc closes a form whose only change is blank lines, and cancel does not ask", () => {
    const s = change(open(), 1, "a\nb\n\n");
    expect(escapeActs(s)).toBe(true);
    expect(formReducer(s, { type: "escape" })).toEqual(closedForm);
    expect(formReducer(s, { type: "cancel" })).toEqual(closedForm);
  });
  test("a form opened without field specs compares as typed (old callers)", () => {
    const opened = formReducer(closedForm, openForm("n", ["a\nb"]));
    expect(isDirty(change(opened, 0, "a\nb\n"))).toBe(true);
  });
});

describe("the original's size rule lives with the other limits (finding 4)", () => {
  const adapter = editAdapterFor("insight")!;
  test("ORIGINAL_MAX is the schema's 20,000", () => {
    expect(ORIGINAL_MAX).toBe(20_000);
  });
  test("it counts code points: 19,000 emoji keep the original, 20,001 characters do not", () => {
    const docOf = (p: Record<string, unknown>) => ({
      version: "1",
      meta: { title: "t" },
      root: { id: "root", type: "grid", children: [{ id: "in", type: "insight", props: p }] },
    });
    const edit = (summary: string): BlockEdit => ({
      op: "edit",
      blockId: "in",
      insight: { summary, highlights: [], concerns: [] },
    });
    for (const [props, kept] of [
      [{ summary: "😀".repeat(10_000), highlights: [{ text: "😀".repeat(9_000) }] }, true],
      [{ summary: "😀".repeat(10_000), highlights: [{ text: "😀".repeat(10_001) }] }, false],
    ] as const) {
      const result = applyBlockEdit(docOf(props), edit("Short"));
      if (!result.ok) throw new Error(result.reason);
      const next = (result.document as ReturnType<typeof docOf>).root.children[0]!.props as Record<
        string,
        unknown
      >;
      expect(next.original !== undefined).toBe(kept);
      expect(adapter.override(props, edit("Short"))?.original !== undefined).toBe(kept);
    }
  });
});
