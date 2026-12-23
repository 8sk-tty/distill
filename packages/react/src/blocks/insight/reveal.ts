/**
 * Reveal a block from an insight ref (m3.md 3.13): open the collapsible sections around it, bring it into
 * view and move focus to it. The page address is never touched: no `href="#…"`, no `location.hash`. The
 * block's DOM id is only the key to find its element (ADR 0002 A-7); a document block id never reaches the
 * DOM, so an id such as "a b#c" works and two renderers on one page do not collide.
 *
 * The sections are opened through the renderer (`setOpenSection`, outermost first), so the accordion rule of
 * `applyOpenSection` closes the siblings. That can UNMOUNT the insight that was clicked (the insight sits in
 * one member of an accordion group and the target in another), so nothing here may depend on the insight's
 * own lifecycle: the element is looked up by id on later animation frames, from plain functions.
 */
import type { ParsedDocument } from "@8sk-tty/distill-schema";
import { openPathFor } from "../../containers/section-open.ts";
import { ATTR, type EffectiveMode } from "../../internal/contracts.ts";

/** How many animation frames to wait for the target's element to be drawn after its sections opened. */
export const MAX_REVEAL_FRAMES = 30;

/** What the renderer gives, as much as this needs. */
export interface RevealContext {
  document: ParsedDocument;
  mode: EffectiveMode;
  setOpenSection: (id: string, open: boolean) => void;
  /** The DOM id of the target's element, or undefined when there is none. */
  domId: string | undefined;
  /** Where to look the element up: the document (or shadow root) of the clicked button. */
  root: Pick<Document, "getElementById">;
}

const NATIVELY_FOCUSABLE = "button, a[href], input, select, textarea, summary";
const BLOCK = `[${ATTR.block}]`;
const NAMED = "section[aria-label], aside[aria-label]";

/**
 * The block's OWN heading: the one it draws for its title (a card title, a section heading). Those carry an
 * `id` (the block's `aria-labelledby` points at it) and have no other block between them and `element`.
 * Not a heading of a block inside it (an untitled grid around a titled chart), and not a heading in the
 * block's markdown text, which has no `id`.
 */
function ownHeading(element: HTMLElement): HTMLElement | undefined {
  for (const heading of element.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")) {
    if (heading.id !== "" && heading.closest(BLOCK) === element) return heading;
  }
  return undefined;
}

/**
 * The element that carries this block's `aria-label` (a card or KPI section, a callout): what names a block
 * whose header slot drew no heading (`useCustomHeader`). Never one of a nested block.
 */
function ownNamed(element: HTMLElement): HTMLElement | null {
  for (const named of element.querySelectorAll<HTMLElement>(NAMED))
    if (named.closest(BLOCK) === element) return named;
  return null;
}

/**
 * Scroll the frame into view and focus its own heading: the section's toggle button when the heading holds
 * one (a collapsible section), else the heading; with no heading of its own, the element the block's
 * `aria-label` is on, else the frame itself.
 */
export function focusBlockElement(element: HTMLElement): void {
  const heading = ownHeading(element);
  const inner = heading?.querySelector<HTMLElement>(":scope > button");
  const focusTarget = inner ?? heading ?? ownNamed(element) ?? element;
  // A heading, a named section or a plain frame is not focusable by itself: tabindex -1 lets a script focus it without
  // adding a tab stop. It is lent for this one focus only: it goes when focus leaves, so the block's markup
  // is as it was. An element that had a tabindex, or is natively focusable, is left as it is.
  if (!focusTarget.matches(NATIVELY_FOCUSABLE) && !focusTarget.hasAttribute("tabindex")) {
    focusTarget.setAttribute("tabindex", "-1");
    focusTarget.addEventListener("blur", () => focusTarget.removeAttribute("tabindex"), {
      once: true,
    });
  }
  element.scrollIntoView({ block: "start", inline: "nearest" });
  focusTarget.focus({ preventScroll: true });
}

/** Open the sections on the way to `blockId`, then focus the block once its element is drawn. */
export function revealBlock(blockId: string, context: RevealContext): void {
  const { document, mode, setOpenSection, domId, root } = context;
  // Slides draw every section open: writing the state would only change the other modes.
  const toOpen = mode === "slides" ? [] : openPathFor(document, blockId);
  for (const id of toOpen) setOpenSection(id, true);
  if (domId === undefined) return;
  const attempt = (framesLeft: number): void => {
    const element = root.getElementById(domId);
    if (element instanceof HTMLElement) return focusBlockElement(element);
    if (framesLeft > 0) requestAnimationFrame(() => attempt(framesLeft - 1));
  };
  // Nothing to open: the element is there or never will be, so no waiting. Otherwise wait for the next
  // frame: the element may exist already, but opening an accordion member closes its siblings and moves
  // it, so scroll after the layout has settled.
  if (toOpen.length === 0) attempt(0);
  else requestAnimationFrame(() => attempt(MAX_REVEAL_FRAMES));
}
