// Focus and announcement across a retry, shared by the table (blocks/table/settle.tsx) and the chart block.
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
} from "react";
import { retryOutcomeOf } from "../data/columns.ts";
import type { Messages } from "../internal/contracts.ts";
import type { DatasetState } from "../types.ts";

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
 * loses it when it loses the focus, so a click on a cell is never taken in by it. While the root
 * holds it, the root shows the same keyboard focus ring as the controls (`FOCUS`: only for a
 * keyboard press, a mouse press shows none). The note says "loading" until none of the pages the
 * retry restarted is loading any more (asked of the store, `retryOutcomeOf`: a row that scrolled out
 * of the rendered range is no longer in the DOM, but its page may still be loading; the trailing
 * loading row of a cursor table is not one of them), then "could not be displayed" when a restarted
 * page failed again or a failed row is on screen, or nothing when the rows arrived.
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
      press(): void;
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
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (taken?.focus && root && focusIsFreeFor(root)) focusRoot(root);
  }, [taken, rootRef]);
  useEffect(() => {
    const press = pressed.current;
    const root = rootRef.current;
    if (!press || !root || !messages || press.data === data) return;
    const status = (data as { status?: string }).status;
    const outcome = retryOutcomeOf(data as DatasetState);
    const waiting = status === "loading" || outcome === "waiting";
    if (!waiting) pressed.current = null;
    const failed = status === "error" || outcome === "failed" || root.querySelector(FAILED_ROW);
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
  const start = (takeFocus: boolean) => {
    const root = rootRef.current;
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
      start(rootRef.current !== null && pressTakesFocus(rootRef.current));
    },
    onClick(event) {
      if (!(event.target instanceof Element) || !event.target.closest(RETRY_BUTTON)) return;
      start(true);
    },
    onBlur(event) {
      // Not for a removed view: React delivers no events while it commits.
      if (handoffRef && !event.currentTarget.contains(event.relatedTarget))
        handoffRef.current = null;
      // blur bubbles in React: only the root losing the focus itself ends its tabindex.
      if (event.target === event.currentTarget) event.currentTarget.removeAttribute("tabindex");
    },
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
  return root.contains((root.getRootNode() as Document | ShadowRoot).activeElement);
}

function isRef(data: unknown): boolean {
  return typeof data === "object" && data !== null && (data as { kind?: unknown }).kind === "ref";
}
