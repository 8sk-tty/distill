// The sheets of paper of the page preview: their geometry, and the push that moves a block to its place
// on a sheet (the first block of each page, and what follows a block taller than a page). The document stays one tree; nothing is copied per page.
import { CONTENT_HEIGHT_PX, PAGE } from "../internal/geometry.ts";
import { collectUnits, type Collected } from "./collect.ts";
import { paginate, topLanes } from "./paginate.ts";

const PX_PER_MM = 96 / 25.4;
export const PAPER_WIDTH_PX = PAGE.widthMm * PX_PER_MM;
export const PAPER_HEIGHT_PX = PAGE.heightMm * PX_PER_MM;
export const MARGIN_PX = PAGE.marginMm * PX_PER_MM;
export const GAP_PX = 16;

export const paperTop = (paper: number): number => paper * (PAPER_HEIGHT_PX + GAP_PX);

const restores = new WeakMap<Element, (() => void)[]>();

/** Removes the pushes of an earlier run. */
function clear(content: Element): void {
  for (const restore of restores.get(content) ?? []) restore();
  restores.delete(content);
}

/** What takes the push: a table row or row group cannot take a margin, so the cells of its first row do. */
function targets(element: HTMLElement): { node: HTMLElement; property: string }[] {
  const display = getComputedStyle(element).display;
  if (display.startsWith("table-")) {
    const row = element.matches("tr") ? element : element.querySelector("tr");
    return Array.from(row?.children ?? []).map((cell) => ({
      node: cell as HTMLElement,
      property: "padding-top",
    }));
  }
  return [{ node: element, property: "margin-top" }];
}

/** How much a length written on `node` shrinks on screen: print CSS zooms a narrow column with a chart. */
function zoomOf(node: Element, content: Element): number {
  let zoom = 1;
  for (let el: Element | null = node; el && el !== content; el = el.parentElement)
    zoom *= parseFloat(getComputedStyle(el).getPropertyValue("zoom")) || 1;
  return zoom;
}

function push(
  content: Element,
  unit: Collected,
  offset: () => number,
  target: number,
  undo: (() => void)[],
): void {
  for (const element of unit.elements) {
    const nodes = targets(element);
    for (const { node, property } of nodes) {
      const before = node.style.getPropertyValue(property);
      undo.push(() => node.style.setProperty(property, before));
    }
    // Margins collapse with the block before, so a margin can fall short: measure again. A padded cell moves
    // its content and leaves the row where it was, so it is pushed once.
    const tries = nodes[0]?.property === "margin-top" ? 3 : 1;
    for (let i = 0; i < tries; i++) {
      const delta = target - (element.getBoundingClientRect().top - offset());
      if (Math.abs(delta) < 0.5) break;
      for (const { node, property } of nodes) {
        const now = parseFloat(getComputedStyle(node).getPropertyValue(property)) || 0;
        node.style.setProperty(property, `${Math.max(0, now + delta / zoomOf(node, content))}px`);
      }
    }
  }
}

/**
 * Puts the cells of a cut row at its top, when one is centred or bottom-aligned: every push changes the height of
 * the row, and the alignment would move the cells again. The place of each lower cell puts it back.
 */
function unalign(units: readonly Collected[], undo: (() => void)[]): void {
  for (const unit of units) {
    const lanes = unit.lanes?.filter((lane) => lane.length > 0);
    if (!lanes?.length) continue;
    if (topLanes(lanes).length < lanes.length) {
      for (const lane of lanes) {
        const cell = lane[0]!.elements[0]!;
        const before = cell.style.getPropertyValue("align-self");
        undo.push(() => cell.style.setProperty("align-self", before));
        cell.style.setProperty("align-self", "start");
      }
    }
    for (const lane of lanes) unalign(lane, undo);
  }
}

/**
 * Paginates the drawn tree inside `content`, a child of `stage`, and returns the number of sheets.
 * Measured without the stage's scale.
 */
export function layoutSheets(stage: HTMLElement, content: HTMLElement): number {
  const transform = stage.style.transform;
  stage.style.transform = "none";
  clear(content);
  const units = collectUnits(content, CONTENT_HEIGHT_PX);
  const { places, pages } = paginate(units, CONTENT_HEIGHT_PX);
  const undo: (() => void)[] = [];
  unalign(units, undo);
  const offset = () => stage.getBoundingClientRect().top;
  for (const { unit, paper, offset: down } of places)
    push(content, unit, offset, paperTop(paper) + MARGIN_PX + down, undo);
  restores.set(content, undo);
  stage.style.transform = transform;
  return pages;
}
