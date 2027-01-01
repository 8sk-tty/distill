// Focus and announcement across a retry, shared by the table (blocks/table/settle.tsx) and the chart block.
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
} from "react";
import { fullRetryOf, retryOutcomeOf } from "../data/columns.ts";
import type { Messages } from "../internal/contracts.ts";
import type { DatasetState } from "../types.ts";
import { useIsomorphicLayoutEffect } from "../layout/tier.ts";

/** A retry press that still holds the block. */
export interface RetryHandoff {
  /** The `data` of the press while its result is not announced yet. */
  press: { data: unknown } | null;
  /** The press moved the focus to the table root. */
  focus: boolean;
  note: string;
}

/**
 * Kept by the table above its views. A retry can replace the view that was pressed (a url table
 * changes from the ref view to the inline one, a "cards" table from rows to cards): the `TableRoot`
 * of the new view takes the focus and the announcement over. `null` once the result is in, or once the
 * focus has left the table. A chart has no provider: its one root outlives the retry.
 */
export const RetryHandoffContext = createContext<{ current: RetryHandoff | null } | null>(null);

/** What a retry button carries: the table finds it by this, so `parts.tsx` and the cards need no callback. */
const RETRY_BUTTON = "[data-distill-retry]";
/** A row whose page failed: what a retry can leave behind on screen. */
const FAILED_ROW = '[data-distill-row-state="failed"]';

/**
 * Retry of a ref table (m3.md 3.19) or of a chart on a `url` dataset: a press on a retry button
 * (for a table: whole-table failure or one failed page), or a call of the `retry` a `blockError` slot
 * was given (`press`), keeps the focus in the block and announces the way to the result with
 * `aria-live="polite"`. The pressed button leaves the DOM as soon as the rows load again, and the
 * focus would fall back to the page, so the press moves the focus to the root of the block (a table
 * does it on the click, which has already called `retry()` when it reaches the root; a chart calls
 * `press` from its button). The root is not a tab stop: it gets `tabindex="-1"` for the press only and
 * loses it when the focus moves elsewhere, so a click on a cell is never taken in by it. A switch to
 * another window or tab blurs the root too, but leaves it the active element: the `tabindex` and the
 * handoff stay. While the root
 * holds it, the root shows the same keyboard focus ring as the controls (`FOCUS`: only for a
 * keyboard press, a mouse press shows none). The note says "loading" until none of the pages the
 * retry restarted is loading any more (asked of the store, `retryOutcomeOf`: a row that scrolled out
 * of the rendered range is no longer in the DOM, but its page may still be loading; the trailing
 * loading row of a cursor table is not one of them), then "could not be displayed" when a restarted
 * page failed again or a failed row is on screen, or nothing when the rows arrived.
 * The note also goes when the data stops being failed with no press pending (another block retried the
 * shared dataset, or the host replaced it).
 * A slot's `retry` is `press`, and the host may keep it: it calls the `retry` of the latest committed
 * state, not of the one the kept closure saw, so it asks for what the block shows now (after a new
 * document, sort or filter). It does nothing and returns false when that state has nothing to retry
 * (the data recovered) or the block is gone: there is no note without a request.
 * A slot's `retry` may also be called by the host itself: `press` moves the focus only where
 * `pressTakesFocus` allows it (by default: the focus is in the block or nowhere).
 * A view mounted while a press still holds the table (`RetryHandoffContext`) carries on from it.
 * Returns undefined for a dataset that cannot be retried and was not handed a press.
 */
export function useRetryAnnouncement(
  rootRef: { current: HTMLDivElement | null },
  data: unknown,
  messages: Pick<Messages, "loading" | "error"> | undefined,
  {
    retryable,
    pressTakesFocus = focusIsFreeFor,
  }: {
    retryable?: boolean | undefined;
    pressTakesFocus?: (root: HTMLElement) => boolean;
  },
):
  | {
      note: string;
      press(): boolean;
      onClick(event: MouseEvent<HTMLElement>): void;
      onBlur(event: FocusEvent<HTMLElement>): void;
    }
  | undefined {
  // A table's views hand a press over to each other.
  const handoffRef = useContext(RetryHandoffContext);
  const [taken] = useState(() => handoffRef?.current ?? null);
  const ref = retryable || isRef(data) || taken !== null;
  const [note, setNote] = useState(taken?.note ?? "");
  // `data` of the press: the note is judged on the first state after it, never on the stale failure.
  const pressed = useRef(taken?.press ?? null);
  // What is committed now, for a `press` that a slot kept from an earlier render. Null once unmounted.
  const latest = useRef<{ data: unknown; root: HTMLElement } | null>(null);
  useIsomorphicLayoutEffect(() => {
    const root = rootRef.current;
    latest.current = root && { data, root };
    return () => {
      latest.current = null;
    };
  });
  useIsomorphicLayoutEffect(() => {
    const root = rootRef.current;
    if (taken?.focus && root && focusIsFreeFor(root)) focusRoot(root);
  }, [taken, rootRef]);
  useEffect(() => {
    const press = pressed.current;
    const root = rootRef.current;
    if (!root || !messages || press?.data === data) return;
    const { waiting, failed } = progressOf(data, root);
    if (!press) {
      if (!failed) setNote("");
      return;
    }
    if (!waiting) pressed.current = null;
    const result = waiting ? messages.loading : failed ? messages.error : "";
    setNote(result);
    // Settled: nothing is left for a later view to take over.
    if (handoffRef?.current) {
      handoffRef.current = waiting
        ? { ...handoffRef.current, press: pressed.current, note: result }
        : null;
    }
  }, [data, messages, rootRef, handoffRef]);
  if (!ref) return undefined;
  const start = (takeFocus: boolean, root: HTMLElement | null, data: unknown) => {
    // The button leaves the DOM with the failure: the root keeps the focus meanwhile.
    if (root && takeFocus) focusRoot(root);
    pressed.current = { data };
    if (messages) setNote(messages.loading);
    if (handoffRef) {
      handoffRef.current = {
        press: pressed.current,
        focus: takeFocus,
        note: messages?.loading ?? "",
      };
    }
  };
  return {
    note,
    press() {
      const now = latest.current;
      const retry = now && retryOf(now.data);
      if (!now || !retry || !progressOf(now.data, now.root).failed) return false;
      start(pressTakesFocus(now.root), now.root, now.data);
      retry();
      return true;
    },
    onClick(event) {
      if (!(event.target instanceof Element) || !event.target.closest(RETRY_BUTTON)) return;
      start(true, rootRef.current, data);
    },
    onBlur(event) {
      // Not for a removed view: React delivers no events while it commits.
      const root = event.currentTarget;
      // A window or tab switch: the focus is still in the block when `blur` fires.
      if (handoffRef && !root.contains(event.relatedTarget) && !focusIsInside(root))
        handoffRef.current = null;
      // blur bubbles in React: only the root losing the focus itself ends its tabindex.
      if (event.target === root && activeElementAround(root) !== root)
        root.removeAttribute("tabindex");
    },
  };
}

/** Where the data, and the rows on screen under `root`, stand. */
function progressOf(data: unknown, root: HTMLElement): { waiting: boolean; failed: boolean } {
  const status = (data as { status?: string } | undefined)?.status;
  const outcome = retryOutcomeOf(data as DatasetState | undefined);
  return {
    waiting: status === "loading" || outcome === "waiting",
    failed: status === "error" || outcome === "failed" || root.querySelector(FAILED_ROW) !== null,
  };
}

function focusRoot(root: HTMLElement): void {
  root.setAttribute("tabindex", "-1");
  root.focus({ preventScroll: true });
}

/** The focus is nowhere (the page itself) or already inside `root`. */
function focusIsFreeFor(root: HTMLElement): boolean {
  const active = root.ownerDocument.activeElement;
  if (!active || active === root.ownerDocument.body) return true;
  return focusIsInside(root);
}

export function focusIsInside(root: HTMLElement): boolean {
  return root.contains(activeElementAround(root));
}

/** The active element of the document or shadow root `element` is in. */
function activeElementAround(element: HTMLElement): Element | null {
  return (element.getRootNode() as Document | ShadowRoot).activeElement;
}

/** The `retry` of a state: a ref one carries it, a `url` or slide one is read by `fullRetryOf`. */
function retryOf(data: unknown): (() => void) | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const state = data as DatasetState;
  return state.kind === "ref" ? state.retry : fullRetryOf(state);
}

function isRef(data: unknown): boolean {
  return typeof data === "object" && data !== null && (data as { kind?: unknown }).kind === "ref";
}
