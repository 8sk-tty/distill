// The edit button and the review menu next to it (m3.md 3.17), drawn in the frame's `actions` slot.
// On wide screens and slides the slot is a zero-height row at the inline-end edge, so an editable block does
// not move; the buttons hang over the block's top corner. On narrow and medium screens the row always has the
// buttons' height, above the block, so that they cover nothing of it (styles/index.css). They are invisible
// (opacity, never display:none, so they stay in the tab order) until the block is hovered or something inside
// has focus, and always visible on a touch screen.
import { type KeyboardEvent, type RefObject, useEffect, useId, useRef, useState } from "react";
import type { Messages } from "../internal/contracts.ts";

export type MenuAction = "markReviewed" | "restoreOriginal";

export interface EditActionsProps {
  messages: Messages;
  /** The block's title (data), to tell several edit buttons apart for a screen reader. */
  blockTitle: string | undefined;
  buttonRef: RefObject<HTMLButtonElement | null>;
  formOpen: boolean;
  /** Which review actions apply right now; the menu button is left out when none does. */
  menu: readonly MenuAction[];
  /** An action or a save is waiting for the host. */
  busy: boolean;
  /** The result of the last save or action, for the polite live region (empty = nothing to say). */
  status: string;
  onEdit(): void;
  onMenuAction(action: MenuAction): void;
}

const BUTTON =
  "ds:inline-flex ds:min-h-[44px] ds:min-w-[44px] ds:cursor-pointer ds:items-center ds:justify-center ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:px-3 ds:text-sm ds:text-(color:--ds-fg) ds:[font:inherit] ds:hover:bg-(--ds-muted) ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring) ds:disabled:cursor-not-allowed ds:disabled:opacity-60";

/** Whether `target` is an ancestor of `node`, through any shadow root between them. */
function surrounds(target: EventTarget | undefined, node: Node): boolean {
  let up: Node | null = node.parentNode;
  while (up !== null && up !== target)
    up = up.parentNode ?? (up as Partial<ShadowRoot>).host ?? null;
  return up !== null;
}

export function EditActions({
  messages,
  blockTitle,
  buttonRef,
  formOpen,
  menu,
  busy,
  status,
  onEdit,
  onMenuAction,
}: EditActionsProps) {
  const menuId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuShown = menuOpen && !formOpen && menu.length > 0;
  const visible = menuShown || formOpen || busy;
  const rowRef = useRef<HTMLDivElement>(null);

  // Edit sits in the same row as the menu, so pressing it is no "outside" press: the list is closed here, during
  // the render in which the form opens (the documented way to reset state when a prop changes), or it would come
  // back by itself once the form closes.
  const [wasFormOpen, setWasFormOpen] = useState(formOpen);
  if (formOpen !== wasFormOpen) {
    setWasFormOpen(formOpen);
    if (formOpen) setMenuOpen(false);
  }

  // The list closes when the person goes elsewhere: a press outside the buttons and the list, or focus moving
  // to something outside them. NOT on blur: Safari and Firefox on macOS do not focus a button when it is
  // clicked, so a click on a list item blurs the focused menu button with `relatedTarget` null, and closing then
  // would remove the item before its click lands.
  useEffect(() => {
    if (!menuShown) return;
    const away = (event: Event) => {
      const row = rowRef.current;
      if (row !== null && !event.composedPath().includes(row)) setMenuOpen(false);
    };
    // Safari does not focus a clicked button: an Esc after it goes to the body (or another ancestor of the
    // row, as a host's focusable dialog), and never passes through the row's own handler.
    const escape = (event: globalThis.KeyboardEvent) => {
      const row = rowRef.current;
      if (event.key !== "Escape" || event.defaultPrevented || row === null) return;
      if (!surrounds(event.composedPath()[0], row)) return;
      event.preventDefault();
      event.stopPropagation();
      setMenuOpen(false);
      row.querySelector<HTMLButtonElement>("[data-distill-edit-menu]")?.focus();
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("focusin", away);
      document.removeEventListener("keydown", escape, true);
    };
  }, [menuShown]);

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || !menuShown) return;
    event.preventDefault();
    event.stopPropagation();
    setMenuOpen(false);
    event.currentTarget.querySelector<HTMLButtonElement>("[data-distill-edit-menu]")?.focus();
  };

  return (
    <div
      data-distill-edit-actions=""
      className={`ds:flex ds:h-0 ds:justify-end ds:overflow-visible ${visible ? "ds:opacity-100" : "ds:opacity-0"} ds:focus-within:opacity-100 ds:[[data-distill-block]:hover>&]:opacity-100 ds:pointer-coarse:opacity-100`}
    >
      {/* Always rendered and empty until there is something to say: a region that appears together with
          its text is often not announced. It is outside the form, which closes after a save. */}
      {/* Pinned to the start: left where the flex row puts it (the end), Safari places its margin box so that
          the page scrolls 1px sideways. */}
      <span aria-live="polite" data-distill-edit-status="" className="ds:sr-only ds:inset-s-0">
        {status}
      </span>
      {/* oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- routes Esc of the focusable buttons inside */}
      <div
        ref={rowRef}
        // The open list lies over a claim badge (z-10, later in the document).
        className={`ds:relative ${menuShown ? "ds:z-20" : "ds:z-10"} ds:flex ds:gap-1 ds:p-1`}
        onKeyDown={onMenuKeyDown}
      >
        <button
          ref={buttonRef}
          type="button"
          data-distill-edit-button=""
          aria-expanded={formOpen}
          aria-label={blockTitle === undefined ? undefined : `${messages.edit}: ${blockTitle}`}
          className={BUTTON}
          onClick={onEdit}
        >
          {messages.edit}
        </button>
        {menu.length > 0 && !formOpen && (
          <div className="ds:relative">
            <button
              type="button"
              data-distill-edit-menu=""
              aria-label={messages.editMenu}
              aria-expanded={menuShown}
              aria-controls={menuShown ? menuId : undefined}
              disabled={busy}
              className={BUTTON}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <svg
                aria-hidden="true"
                focusable="false"
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="currentColor"
              >
                <circle cx="5" cy="12" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="19" cy="12" r="1.8" />
              </svg>
            </button>
            {menuShown && (
              <div
                id={menuId}
                data-distill-edit-menu-list=""
                className="ds:absolute ds:inset-e-0 ds:top-full ds:z-20 ds:mt-1 ds:flex ds:min-w-max ds:flex-col ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:p-1"
              >
                {menu.map((action) => (
                  <button
                    key={action}
                    type="button"
                    data-distill-edit-action={action}
                    className={`${BUTTON} ds:justify-start ds:border-0`}
                    onClick={() => {
                      setMenuOpen(false);
                      // The item is about to unmount: keep the focus on the block's own button.
                      buttonRef.current?.focus();
                      onMenuAction(action);
                    }}
                  >
                    {action === "markReviewed" ? messages.markReviewed : messages.restoreOriginal}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
