// The edit form that replaces a block's content while it is edited (m3.md 3.17): a labelled textarea per
// field (a list field is one item per line), the preview of what the block will draw (the adapter's parts, each
// through the block's own markdown part; side by side from the medium tier up, as an edit / preview tab pair
// below it), the remaining characters or the list's hint and limits (a list is counted by the items it will send,
// see limits.ts `fieldItems`), a note under a list that editing would split or drop items of, and save / cancel
// with the discard question in the same place. The form's state is the reducer's (machine.ts); this part draws it and routes the keys, and
// keeps only the edit / preview tab of the narrow layout (a view choice, not form state). The fields stay at the
// same place in the tree in both layouts, so crossing between them keeps the textarea, its caret and its focus.
// Next to the form sits a copy of the block as it looks now, hidden on screen and drawn instead of the form when
// the live screen tree is printed with the form open (styles/print/edit.css).
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { MarkdownContent } from "../blocks/markdown/index.tsx";
import { getMessages, interpolate } from "../i18n/index.ts";
import type { Messages } from "../internal/contracts.ts";
import type { Tier } from "../types.ts";
import { choicePanelId, choiceTabId, Tabs } from "../ui/index.tsx";
import { fieldProblem, remainingChars, splitsOnEdit } from "./limits.ts";
import { basisAt, canSave, type FormState } from "./machine.ts";
import type { EditAdapter } from "./registry.ts";

export interface EditFormProps {
  messages: Messages;
  adapter: EditAdapter;
  state: FormState;
  tier: Tier;
  /** The block id: the base of the ids this form hands out. */
  blockId: string;
  /** A review action is waiting for the host: Save waits for it (it would be refused, silently, otherwise). */
  busy: boolean;
  /** The block as it looks now (its own component), for print: hidden here, shown instead of the form there. */
  printed: ReactNode;
  onChange(index: number, value: string): void;
  onSave(): void;
  onCancel(): void;
  onDiscard(): void;
  onKeepEditing(): void;
  /** Esc was pressed; true when the form acted on it (otherwise the key is left to the page). */
  onEscape(): boolean;
}

const TEXTAREA =
  "ds:box-border ds:block ds:min-h-40 ds:w-full ds:resize-y ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-bg) ds:p-3 ds:text-base ds:leading-relaxed ds:text-(color:--ds-fg) ds:[font:inherit] ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring) ds:aria-invalid:border-(color:--ds-negative)";
const BUTTON =
  "ds:inline-flex ds:min-h-[44px] ds:min-w-[44px] ds:cursor-pointer ds:items-center ds:justify-center ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:px-4 ds:text-sm ds:text-(color:--ds-fg) ds:[font:inherit] ds:hover:bg-(--ds-muted) ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring) ds:disabled:cursor-not-allowed ds:disabled:opacity-60";
const PRIMARY =
  "ds:border-(color:--ds-primary) ds:bg-(--ds-primary) ds:text-(color:--ds-primary-fg) ds:hover:bg-(--ds-primary)";

/**
 * The hint under a list whose items editing would split or drop (limits.ts `splitsOnEdit`). It is the form's own
 * text, not a `Messages` key: i18n/index.ts and messages-type.ts are outside the edit UI (the key to add there is
 * in the report). The language follows the messages in use: the Japanese ones, else English.
 */
const LIST_REWRITE_NOTE = {
  ja: "この一覧を編集すると、改行を含む項目は分割され、空の項目は削除されます。",
  en: "Editing this list splits items that have line breaks and drops empty items.",
} as const;

const listRewriteNote = (messages: Messages): string =>
  messages.editListHint === getMessages("ja").editListHint
    ? LIST_REWRITE_NOTE.ja
    : LIST_REWRITE_NOTE.en;

/** An IME composition is in progress: Esc and Enter then belong to the input method, not to the form. */
const composing = (event: KeyboardEvent): boolean =>
  event.nativeEvent.isComposing || event.keyCode === 229;

export function EditForm({
  messages,
  adapter,
  state,
  tier,
  blockId,
  busy,
  printed,
  onChange,
  onSave,
  onCancel,
  onDiscard,
  onKeepEditing,
  onEscape,
}: EditFormProps) {
  const base = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  // The caret goes to the first field when the form opens (it replaced the block the person clicked in).
  useEffect(() => {
    formRef.current?.querySelector("textarea")?.focus();
  }, []);
  const [tab, setTab] = useState<"source" | "preview">("source");
  // The discard question takes the focus (the button that asked it is gone); "Keep editing" is the safe answer.
  useEffect(() => {
    if (state.confirming) keepRef.current?.focus();
  }, [state.confirming]);
  const sideBySide = tier !== "narrow";
  const saveable = canSave(state, adapter.fields, busy);
  const previewParts = adapter.preview(state.values);

  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (composing(event)) return;
    if (event.key === "Escape") {
      // Only a key the form used is kept from the page: a host modal around the report closes on the rest.
      if (onEscape()) {
        event.preventDefault();
        event.stopPropagation();
      }
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (saveable) onSave();
    }
  };

  const fields = adapter.fields.map((spec, index) => {
    const value = state.values[index] ?? "";
    // A list the person did not change is counted by the items `toEdit` will send (the document's own), a changed
    // one by its lines, so the numbers here are the ones the host will check.
    const basis = basisAt(state, index);
    const left = remainingChars(spec, value, basis);
    // Every field is checked whether or not it changed: the host validates the whole edit on each save, so a
    // field already over a limit (an AI list longer than the limits) blocks Save until it is shortened.
    const problem = fieldProblem(spec, value, basis);
    const flagged = problem === "over" || problem === "tooMany";
    const fieldId = `${base}-field-${index}`;
    const counterId = `${fieldId}-count`;
    const isList = spec.list !== undefined;
    // One hint per list field, about how the list opened (so it stays while the person types).
    const rewrites = isList && splitsOnEdit(state.own[index]);
    const noteId = `${fieldId}-note`;
    // A list says "one item per line" while it fits; over, it says how many characters the longest item is
    // over, and how many items are allowed when there are too many (both can show at once).
    const counter =
      left < 0
        ? interpolate(messages.charsOver, { count: -left })
        : isList
          ? messages.editListHint
          : interpolate(messages.charsRemaining, { count: left });
    return (
      <div key={spec.label} className="ds:flex ds:min-w-0 ds:flex-col ds:gap-1">
        <label htmlFor={fieldId} className="ds:text-sm ds:font-medium">
          {messages[spec.label]}
        </label>
        <textarea
          id={fieldId}
          data-distill-edit-field=""
          dir="auto"
          rows={isList ? 4 : 8}
          value={value}
          readOnly={state.saving}
          aria-invalid={flagged ? true : undefined}
          aria-describedby={rewrites ? `${counterId} ${noteId}` : counterId}
          className={TEXTAREA}
          onChange={(event) => onChange(index, event.target.value)}
        />
        <p
          id={counterId}
          data-distill-edit-count=""
          className={`ds:m-0 ds:text-xs ${flagged ? "ds:text-(color:--ds-negative)" : "ds:text-(color:--ds-muted-fg)"}`}
        >
          {counter}
          {problem === "tooMany" && spec.list ? (
            <>
              {" "}
              <span data-distill-edit-items-over="">
                {interpolate(messages.itemsOver, { max: spec.list.maxItems })}
              </span>
            </>
          ) : null}
        </p>
        {rewrites ? (
          <p
            id={noteId}
            data-distill-edit-note=""
            className="ds:m-0 ds:text-xs ds:text-(color:--ds-muted-fg)"
          >
            {listRewriteNote(messages)}
          </p>
        ) : null}
      </div>
    );
  });

  const preview = (
    <div
      data-distill-edit-preview=""
      dir="auto"
      className="ds:flex ds:min-w-0 ds:flex-col ds:gap-2 ds:text-sm ds:wrap-anywhere"
    >
      {previewParts.map((part, index) => (
        // The parts are positional (their number and order follow the adapter), never reordered.
        // oxlint-disable-next-line react/no-array-index-key
        <div key={index} className="ds:min-w-0">
          {part.label === undefined ? null : (
            <span className="ds:text-xs ds:font-medium ds:text-(color:--ds-muted-fg)">
              {messages[part.label]}
            </span>
          )}
          {"items" in part ? (
            <ul className="ds:m-0 ds:list-disc ds:pl-5">
              {part.items.map((item, i) => (
                // oxlint-disable-next-line react/no-array-index-key
                <li key={i}>
                  <MarkdownContent content={item} variant={part.variant} />
                </li>
              ))}
            </ul>
          ) : (
            <MarkdownContent content={part.markdown} variant={part.variant} />
          )}
        </div>
      ))}
    </div>
  );

  return (
    <>
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- one place for Esc and Ctrl+Enter of every control inside the form */}
      <form
        ref={formRef}
        data-distill-edit-form=""
        data-block-id={blockId}
        className="ds:flex ds:min-w-0 ds:flex-col ds:gap-3 ds:p-1"
        onKeyDown={onKeyDown}
        onSubmit={(event) => {
          event.preventDefault();
          if (saveable) onSave();
        }}
      >
        {/* One tree for both layouts: the grid / column, the tab strip (narrow only, null otherwise) and the two
            panels are always children 0, 1 and 2, so the textarea is never remounted when the width crosses the
            tier. Narrow makes the panels tab panels and hides the one that is not selected. */}
        <div
          className={
            sideBySide ? "ds:grid ds:grid-cols-2 ds:gap-4" : "ds:flex ds:flex-col ds:gap-3"
          }
        >
          {sideBySide ? null : (
            <Tabs
              id={base}
              label={messages.edit}
              items={[
                { id: "source", label: messages.editSource },
                { id: "preview", label: messages.editPreview },
              ]}
              value={tab}
              onChange={(id) => setTab(id === "preview" ? "preview" : "source")}
            />
          )}
          {/* The panels have no display class: `hidden` only works while nothing sets `display`. Both stay
              mounted (the textarea keeps its caret and undo history); the other is hidden. */}
          <div
            role={sideBySide ? undefined : "tabpanel"}
            id={sideBySide ? undefined : choicePanelId(base, "source")}
            aria-labelledby={sideBySide ? undefined : choiceTabId(base, "source")}
            hidden={!sideBySide && tab !== "source"}
            className="ds:min-w-0"
          >
            <div className="ds:flex ds:min-w-0 ds:flex-col ds:gap-3">{fields}</div>
          </div>
          <div
            role={sideBySide ? undefined : "tabpanel"}
            id={sideBySide ? undefined : choicePanelId(base, "preview")}
            aria-labelledby={sideBySide ? undefined : choiceTabId(base, "preview")}
            hidden={!sideBySide && tab !== "preview"}
            className="ds:min-w-0"
          >
            <div className="ds:flex ds:min-w-0 ds:flex-col ds:gap-1">
              {sideBySide ? (
                <span className="ds:text-sm ds:font-medium">{messages.editPreview}</span>
              ) : null}
              {preview}
            </div>
          </div>
        </div>
        {state.failed && (
          <p
            role="alert"
            data-distill-edit-failed=""
            className="ds:m-0 ds:text-sm ds:text-(color:--ds-negative)"
          >
            {messages.saveFailed}
          </p>
        )}
        {state.confirming ? (
          <fieldset
            data-distill-edit-confirm=""
            className="ds:m-0 ds:flex ds:min-w-0 ds:flex-wrap ds:items-center ds:gap-2 ds:border-0 ds:p-0"
          >
            <legend className="ds:float-left ds:mr-2 ds:p-0 ds:text-sm">
              {messages.discardChanges}
            </legend>
            <button type="button" className={BUTTON} onClick={onDiscard}>
              {messages.discardConfirm}
            </button>
            <button type="button" ref={keepRef} className={BUTTON} onClick={onKeepEditing}>
              {messages.continueEditing}
            </button>
          </fieldset>
        ) : (
          <div className="ds:flex ds:flex-wrap ds:items-center ds:gap-2">
            <button
              type="submit"
              data-distill-edit-save=""
              disabled={!saveable}
              className={`${BUTTON} ${PRIMARY}`}
            >
              {state.saving ? messages.saving : messages.save}
            </button>
            <button
              type="button"
              data-distill-edit-cancel=""
              disabled={state.saving}
              className={BUTTON}
              onClick={onCancel}
            >
              {messages.cancel}
            </button>
          </div>
        )}
      </form>
      {/* The block as it looks now, for print (the form is hidden there). `hidden` keeps it off the screen and out
        of the accessibility tree; the print stylesheet shows it. */}
      <div data-distill-edit-print="" hidden>
        {printed}
      </div>
    </>
  );
}
