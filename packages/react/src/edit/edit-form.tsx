// The edit form that replaces a block's content while it is edited (m3.md 3.17): a labelled textarea per
// field, the preview of the markdown the block will draw (side by side from the medium tier up, as an
// edit / preview tab pair below it), the remaining characters, and save / cancel with the discard question
// in the same place. All state lives in the hook (machine.ts); this part only draws it and routes the keys.
// Next to the form sits the text the block shows now, hidden on screen and drawn instead of the form when the
// live screen tree is printed with the form open (styles/print/edit.css).
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { MarkdownContent } from "../blocks/markdown/index.tsx";
import { interpolate } from "../i18n/index.ts";
import type { Messages } from "../internal/contracts.ts";
import type { Tier } from "../types.ts";
import { choicePanelId, choiceTabId, Tabs } from "../ui/index.tsx";
import { fieldProblem, remainingChars } from "./limits.ts";
import { canSave, type FormState } from "./machine.ts";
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
  onChange(index: number, value: string): void;
  onSave(): void;
  onCancel(): void;
  onDiscard(): void;
  onKeepEditing(): void;
  onEscape(): void;
}

const TEXTAREA =
  "ds:box-border ds:block ds:min-h-40 ds:w-full ds:resize-y ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-bg) ds:p-3 ds:text-base ds:leading-relaxed ds:text-(color:--ds-fg) ds:[font:inherit] ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring) ds:aria-invalid:border-(color:--ds-negative)";
const BUTTON =
  "ds:inline-flex ds:min-h-[44px] ds:min-w-[44px] ds:cursor-pointer ds:items-center ds:justify-center ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:px-4 ds:text-sm ds:text-(color:--ds-fg) ds:[font:inherit] ds:hover:bg-(--ds-muted) ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring) ds:disabled:cursor-not-allowed ds:disabled:opacity-60";
const PRIMARY =
  "ds:border-(color:--ds-primary) ds:bg-(--ds-primary) ds:text-(color:--ds-primary-fg) ds:hover:bg-(--ds-primary)";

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
  const previewText = adapter.preview(state.values);

  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (composing(event)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (saveable) onSave();
    }
  };

  const fields = adapter.fields.map((spec, index) => {
    const value = state.values[index] ?? "";
    const left = remainingChars(spec, value);
    const problem = fieldProblem(spec, value);
    const fieldId = `${base}-field-${index}`;
    const counterId = `${fieldId}-count`;
    return (
      <div key={spec.label} className="ds:flex ds:min-w-0 ds:flex-col ds:gap-1">
        <label htmlFor={fieldId} className="ds:text-sm ds:font-medium">
          {messages[spec.label]}
        </label>
        <textarea
          id={fieldId}
          data-distill-edit-field=""
          dir="auto"
          rows={8}
          value={value}
          readOnly={state.saving}
          aria-invalid={problem === "over" ? true : undefined}
          aria-describedby={counterId}
          className={TEXTAREA}
          onChange={(event) => onChange(index, event.target.value)}
        />
        <p
          id={counterId}
          data-distill-edit-count=""
          className={`ds:m-0 ds:text-xs ${left < 0 ? "ds:text-(color:--ds-negative)" : "ds:text-(color:--ds-muted-fg)"}`}
        >
          {left < 0
            ? interpolate(messages.charsOver, { count: -left })
            : interpolate(messages.charsRemaining, { count: left })}
        </p>
      </div>
    );
  });

  const preview = (
    <div data-distill-edit-preview="" dir="auto" className="ds:min-w-0 ds:text-sm ds:wrap-anywhere">
      <MarkdownContent content={previewText} variant={adapter.previewVariant} />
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
        {sideBySide ? (
          <div className="ds:grid ds:grid-cols-2 ds:gap-4">
            <div className="ds:flex ds:min-w-0 ds:flex-col ds:gap-3">{fields}</div>
            <div className="ds:flex ds:min-w-0 ds:flex-col ds:gap-1">
              <span className="ds:text-sm ds:font-medium">{messages.editPreview}</span>
              {preview}
            </div>
          </div>
        ) : (
          <>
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
            {/* Both panels stay mounted (the textarea keeps its caret and undo history); the other is hidden. */}
            <div
              role="tabpanel"
              id={choicePanelId(base, "source")}
              aria-labelledby={choiceTabId(base, "source")}
              hidden={tab !== "source"}
            >
              {/* The panel itself has no display class: `hidden` only works while nothing sets `display`. */}
              <div className="ds:flex ds:flex-col ds:gap-3">{fields}</div>
            </div>
            <div
              role="tabpanel"
              id={choicePanelId(base, "preview")}
              aria-labelledby={choiceTabId(base, "preview")}
              hidden={tab !== "preview"}
            >
              {preview}
            </div>
          </>
        )}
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
      {/* What the block shows now, for print (the form is hidden there). `hidden` keeps it off the screen and
        out of the accessibility tree; the print stylesheet shows it. */}
      <div data-distill-edit-print="" hidden dir="auto" className="ds:text-sm ds:wrap-anywhere">
        <MarkdownContent
          content={adapter.preview(state.initial)}
          variant={adapter.previewVariant}
        />
      </div>
    </>
  );
}
