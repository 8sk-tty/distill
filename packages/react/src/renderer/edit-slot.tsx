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
 * The form's print preview is a second copy of the block, drawn wherever the overlay lands, which may be
 * outside the frame's block environment (a slide block, the notes panel of the slides): PreviewEnvironment
 * lends it one there. The host slots get their block there too, so that print has them.
 *
 * Also reports (useEditHandlerMissing) `edit_handler_missing` once per document version when `editable` is set without `onBlockEdit`
 * (screen tree only).
 */
import type { BlockEdit, OkBlockNode } from "@8sk-tty/distill-schema";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { presentText } from "../blocks/present-text.ts";
import { EditActions, type MenuAction } from "../edit/edit-actions.tsx";
import { EditForm } from "../edit/edit-form.tsx";
import { closedForm, escapeActs, formReducer, liveForm, openForm } from "../edit/machine.ts";
import { chainEdit, editAdapterFor, overrideOf } from "../edit/registry.ts";
import { editUiVisible } from "../edit/visibility.ts";
import {
  type BlockEnvironment,
  type BlockOverlay,
  isLeafBlockType,
} from "../internal/contracts.ts";
import { BlockSourceContext } from "../ui/block-slots.tsx";
import { useRenderContext } from "./context.ts";
import { SlotViewContext } from "./slots.tsx";
import { BlockEnvironmentContext } from "./environment.ts";
import { useInternals } from "./internals.ts";

const NO_PROPS: Readonly<Record<string, unknown>> = Object.freeze({});
const NOOP = (): void => {};
const NOTHING_HIDDEN: readonly string[] = [];
/** What the host's slots are told in the print copy of a block under edit. */
const PRINT_VIEW = { target: "print", tier: "print" } as const;

/** The environment the frame supplies, or a full-width one where there is none. */
function PreviewEnvironment({ children }: { children: ReactNode }): ReactNode {
  const inherited = useContext(BlockEnvironmentContext);
  const ctx = useRenderContext();
  const env: BlockEnvironment = inherited ?? {
    width: { kind: "grid", span: 12 },
    scrollElement: ctx.scrollElement,
    messages: ctx.messages,
    dir: ctx.dir,
    density: ctx.density,
    domId: undefined,
    palette: ctx.palette,
    preset: ctx.preset,
    colorCount: ctx.colorCount,
    imageOrigins: ctx.imageOrigins,
    reviewBadge: ctx.reviewBadge,
    hiddenSeries: NOTHING_HIDDEN,
    setHiddenSeries: NOOP,
  };
  return (
    <BlockEnvironmentContext.Provider value={env}>{children}</BlockEnvironmentContext.Provider>
  );
}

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
  const { editable, onBlockEdit, target, mode, presenting, messages, tier, formatters } = ctx;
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
    visible && adapter !== undefined ? adapter.ownItems(shown) : undefined,
  );
  const stale = rawForm.open && !form.open;
  useEffect(() => {
    if (stale) dispatch({ type: "reset" });
  }, [stale]);
  const [status, setStatus] = useState("");
  // An operation (a save or a review action) is waiting for the host. Not derived from the form: the form can
  // close under a running save (the document changed), and the operation is still running.
  const [sending, setSending] = useState(false);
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
   * Sends one operation to the host and waits for it: "sent", "failed", or "refused" (another operation of this
   * block is still running; nothing was sent and nothing went wrong, so the caller says nothing). `begin` runs
   * once the operation is really started, so a refused one leaves no trace in the form or the status.
   *
   * The provisional text is set only if the document is still the version it was sent from: a host that already
   * moved to the new document needs no stand-in, and one tagged with the NEW version would never be cleared.
   * The renderer holds `provisionalEdits` above the frame, so the text is set even when the frame went away
   * while the host worked (a switch tab, a virtualised row): it shows again when the block comes back. A frame
   * that is gone cannot see a newer version, so there the check can only compare with what it last saw.
   * The stand-in is the list of what was accepted before plus this operation (registry.ts chainEdit), so the
   * next operation starts from what is on screen.
   */
  const send = useCallback(
    async (edit: BlockEdit, begin: () => void): Promise<"sent" | "failed" | "refused"> => {
      const handler = latest.current.onBlockEdit;
      if (handler === undefined) return "failed";
      if (running.current) return "refused";
      running.current = true;
      setSending(true);
      begin();
      const sentFrom = latest.current.documentVersion;
      try {
        await handler(edit);
      } catch {
        return "failed";
      } finally {
        running.current = false;
        if (alive.current) setSending(false);
      }
      if (latest.current.documentVersion === sentFrom) {
        const { provisionalEdits: shownEdits, setProvisionalEdit: set } = latest.current;
        set(edit.blockId, chainEdit(shownEdits.get(edit.blockId), edit));
      }
      return "sent";
    },
    [],
  );

  const save = useCallback(async () => {
    if (adapter === undefined) return;
    // `shown` is what the form opened over (the form closes when its text changes), so a field the person
    // left alone goes to the host as the block has it.
    const result = await send(adapter.toEdit(blockId, form.values, shown), () =>
      dispatch({ type: "saving" }),
    );
    // The frame may have been given another block while the host worked: its form is not this one to close.
    if (result === "refused" || !alive.current || latest.current.blockId !== blockId) return;
    if (result === "sent") {
      dispatch({ type: "saved" });
      setStatus(messages.saved);
    } else dispatch({ type: "failed" });
  }, [adapter, blockId, form.values, messages.saved, send, shown]);

  const menuAction = useCallback(
    async (action: MenuAction) => {
      const result = await send({ op: action, blockId }, () => setStatus(""));
      if (result === "refused" || !alive.current || latest.current.blockId !== blockId) return;
      setStatus(result === "sent" ? messages.saved : messages.saveFailed);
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
      busy={sending}
      status={status}
      onEdit={() => {
        setStatus("");
        if (form.open) return;
        dispatch(
          openForm(blockId, adapter.initial(shown), adapter.fields, adapter.ownItems(shown)),
        );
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
              busy={sending}
              printed={
                <PreviewEnvironment>
                  {/* Drawn outside the frame's children, so the slots get the block here (leaf blocks
                      only), and are told the print target and tier. */}
                  <BlockSourceContext.Provider
                    value={isLeafBlockType(block.type) ? block : undefined}
                  >
                    <SlotViewContext.Provider value={PRINT_VIEW}>
                      <adapter.View
                        block={{ ...block, props: shown }}
                        mode={mode}
                        target="print"
                        tier="print"
                        format={formatters}
                        reportSettled={NOOP}
                      />
                    </SlotViewContext.Provider>
                  </BlockSourceContext.Provider>
                </PreviewEnvironment>
              }
              onChange={(index, value) => dispatch({ type: "change", index, value })}
              onSave={() => void save()}
              onCancel={() => dispatch({ type: "cancel" })}
              onDiscard={() => dispatch({ type: "discard" })}
              onKeepEditing={() => dispatch({ type: "keepEditing" })}
              onEscape={() => {
                dispatch({ type: "escape" });
                return escapeActs(form);
              }}
            />
          ),
        }
      : {}),
  };
}
