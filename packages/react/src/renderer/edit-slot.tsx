/**
 * The edit button, review menu and form of a block (m3.md 3.17, T7), through the overlay seam:
 * `actions` (button + menu + live region), `replaceContent` (the form while it is open) and `propsOverride`
 * (the text a saved operation shows until `document` changes, held by the renderer in `provisionalEdits`).
 *
 * Conditions of the edit UI (edit/visibility.ts): `editable` && `onBlockEdit` && mode report/dashboard &&
 * target !== "print" && not presenting. The print tree has `editable: false`; the Ctrl+P snapshot renders it
 * as `target: "print"`; the button print hides the screen tree by CSS (styles/print/edit.css). The saved text
 * (provisional too) is drawn in EVERY tree, print included: `propsOverride` does not depend on the conditions.
 *
 * Which block types are editable, and how, is edit/registry.ts (a block with no adapter gets nothing). Hooks run
 * in a fixed order for every block; the early returns come after all of them.
 *
 * Also reports (useEditHandlerMissing) `edit_handler_missing` once per document version when `editable` is set without `onBlockEdit`
 * (screen tree only).
 */
import type { BlockEdit, OkBlockNode } from "@8sk-tty/distill-schema";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { presentText } from "../blocks/present-text.ts";
import { EditActions, type MenuAction } from "../edit/edit-actions.tsx";
import { EditForm } from "../edit/edit-form.tsx";
import { closedForm, formReducer, liveForm, openForm } from "../edit/machine.ts";
import { chainEdit, editAdapterFor, overrideOf } from "../edit/registry.ts";
import { editUiVisible } from "../edit/visibility.ts";
import type { BlockOverlay } from "../internal/contracts.ts";
import { useRenderContext } from "./context.ts";
import { useInternals } from "./internals.ts";

const NO_PROPS: Readonly<Record<string, unknown>> = Object.freeze({});

/**
 * Reports `edit_handler_missing` (`editable` without `onBlockEdit`, screen tree only) once per document version.
 * Apart from `useEditSlot` so a test can run it alone: it needs only the render context and the version.
 */
export function useEditHandlerMissing(): void {
  const { editable, onBlockEdit, report, target } = useRenderContext();
  const { documentVersion } = useInternals();
  // `report` is stable and its dedupe resets with each document version, while a frame keyed by
  // path stays mounted across versions: the version is a dep, so the warning comes back with it.
  const missing = editable && onBlockEdit === undefined && target === "screen";
  useEffect(() => {
    if (!missing) return;
    report({
      code: "edit_handler_missing",
      severity: "warning",
      category: "semantic",
      path: ["props", "onBlockEdit"],
      message: "`editable` is set but `onBlockEdit` is not: the edit UI is not shown.",
    });
  }, [missing, report, documentVersion]);
}

export function useEditSlot(
  node: OkBlockNode,
): Pick<BlockOverlay, "propsOverride" | "replaceContent" | "actions"> {
  useEditHandlerMissing();
  const ctx = useRenderContext();
  const { editable, onBlockEdit, target, mode, presenting, messages, tier } = ctx;
  const { documentVersion, provisionalEdits, setProvisionalEdit } = useInternals();
  const block = node.block;
  const blockId = block.id;
  const adapter = editAdapterFor(block.type);
  const ownProps = "props" in block ? (block.props as Readonly<Record<string, unknown>>) : NO_PROPS;
  const visible =
    adapter !== undefined &&
    editUiVisible({ editable, hasHandler: onBlockEdit !== undefined, mode, target, presenting });

  // ---- the text a saved operation shows (every tree) ----
  const provisional = provisionalEdits.get(blockId);
  const propsOverride = useMemo(
    () =>
      adapter !== undefined && provisional !== undefined
        ? overrideOf(adapter, ownProps, provisional)
        : undefined,
    [adapter, ownProps, provisional],
  );
  // What the block shows now: its props with the provisional text over them. The menu and the form read this.
  const shown = useMemo(
    () => (propsOverride === undefined ? ownProps : { ...ownProps, ...propsOverride }),
    [ownProps, propsOverride],
  );

  // ---- the form and the host calls ----
  const [rawForm, dispatch] = useReducer(formReducer, closedForm);
  // The frame stays mounted when the document changes (it is keyed by path), so the form state can outlive
  // what it was opened for: it only counts for this block over the text it opened with (machine.ts liveForm).
  const form = liveForm(
    rawForm,
    blockId,
    visible && adapter !== undefined ? adapter.initial(shown) : undefined,
  );
  const stale = rawForm.open && !form.open;
  useEffect(() => {
    if (stale) dispatch({ type: "reset" });
  }, [stale]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const alive = useRef(true);
  const running = useRef(false);
  const latest = useRef({
    onBlockEdit,
    documentVersion,
    setProvisionalEdit,
    provisionalEdits,
    blockId,
  });
  latest.current = { onBlockEdit, documentVersion, setProvisionalEdit, provisionalEdits, blockId };
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Focus goes back to the edit button when the form closes (save, cancel, Esc), not at first render.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !form.open) buttonRef.current?.focus();
    wasOpen.current = form.open;
  }, [form.open]);

  /**
   * Sends one operation to the host and waits for it. True when it went through. The provisional text is set
   * only if the document is still the version it was sent from: a host that already moved to the new document
   * needs no stand-in, and one tagged with the NEW version would never be cleared. The stand-in is the list of
   * what was accepted before plus this operation (registry.ts chainEdit), so the next operation starts from
   * what is on screen.
   */
  const send = useCallback(async (edit: BlockEdit): Promise<boolean> => {
    const handler = latest.current.onBlockEdit;
    if (handler === undefined || running.current) return false;
    running.current = true;
    const sentFrom = latest.current.documentVersion;
    try {
      await handler(edit);
    } catch {
      return false;
    } finally {
      running.current = false;
    }
    if (alive.current && latest.current.documentVersion === sentFrom) {
      const { provisionalEdits: shownEdits, setProvisionalEdit: set } = latest.current;
      set(edit.blockId, chainEdit(shownEdits.get(edit.blockId), edit));
    }
    return true;
  }, []);

  const save = useCallback(async () => {
    if (adapter === undefined || running.current) return;
    dispatch({ type: "saving" });
    const ok = await send(adapter.toEdit(blockId, form.values));
    // The frame may have been given another block while the host worked: its form is not this one to close.
    if (!alive.current || latest.current.blockId !== blockId) return;
    if (ok) {
      dispatch({ type: "saved" });
      setStatus(messages.saved);
    } else dispatch({ type: "failed" });
  }, [adapter, blockId, form.values, messages.saved, send]);

  const menuAction = useCallback(
    async (action: MenuAction) => {
      setStatus("");
      setBusy(true);
      const ok = await send({ op: action, blockId });
      if (!alive.current) return;
      setBusy(false);
      if (latest.current.blockId !== blockId) return;
      setStatus(ok ? messages.saved : messages.saveFailed);
    },
    [blockId, messages.saved, messages.saveFailed, send],
  );

  if (!visible || adapter === undefined)
    return propsOverride === undefined ? {} : { propsOverride };

  const menu: MenuAction[] = [];
  if (adapter.canMarkReviewed(shown)) menu.push("markReviewed");
  if (adapter.canRestore(shown)) menu.push("restoreOriginal");

  const actions = (
    <EditActions
      messages={messages}
      blockTitle={presentText(block.title)}
      buttonRef={buttonRef}
      formOpen={form.open}
      menu={menu}
      busy={busy || form.saving}
      status={status}
      onEdit={() => {
        setStatus("");
        if (form.open) return;
        dispatch(openForm(blockId, adapter.initial(shown)));
      }}
      onMenuAction={(action) => void menuAction(action)}
    />
  );
  return {
    ...(propsOverride === undefined ? {} : { propsOverride }),
    actions,
    ...(form.open
      ? {
          replaceContent: (
            <EditForm
              messages={messages}
              adapter={adapter}
              state={form}
              tier={tier}
              blockId={blockId}
              busy={busy}
              onChange={(index, value) => dispatch({ type: "change", index, value })}
              onSave={() => void save()}
              onCancel={() => dispatch({ type: "cancel" })}
              onDiscard={() => dispatch({ type: "discard" })}
              onKeepEditing={() => dispatch({ type: "keepEditing" })}
              onEscape={() => dispatch({ type: "escape" })}
            />
          ),
        }
      : {}),
  };
}
