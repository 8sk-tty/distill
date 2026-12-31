// Reads the drawn print tree into the units of `paginate`. The break rules come from the browser's own view of
// the styles: the computed values (utility classes) and the `break-*` declarations of the `@media print`
// rules, which do not compute on screen. So a rule added to the print stylesheet is honoured here too.
import { extentOf } from "../extent.ts";
import type { Unit } from "./paginate.ts";

/** A unit and the elements to push down when it starts a page. */
export interface Collected extends Unit {
  lanes?: Collected[][];
  elements: HTMLElement[];
}

interface Breaks {
  before: "force" | "avoid" | undefined;
  after: "force" | "avoid" | undefined;
  inside: boolean;
}

interface PrintRule {
  selector: string;
  before: string;
  after: string;
  inside: string;
}

/**
 * The `break-*` declarations under `@media print`, in cascade order as written. `scope` is the document or
 * the shadow root the tree is in: the document's own stylesheets do not reach into a shadow root.
 */
export function printBreakRules(scope: DocumentOrShadowRoot): PrintRule[] {
  const out: PrintRule[] = [];
  const walk = (rules: CSSRuleList, inPrint: boolean) => {
    for (const rule of Array.from(rules)) {
      const style = (rule as Partial<CSSStyleRule>).style;
      const selector = (rule as Partial<CSSStyleRule>).selectorText;
      if (inPrint && style && selector) {
        const before = style.breakBefore;
        const after = style.breakAfter;
        const inside = style.breakInside;
        if (before || after || inside) out.push({ selector, before, after, inside });
      }
      const media = (rule as Partial<CSSMediaRule>).media?.mediaText;
      const nested =
        (rule as Partial<CSSImportRule>).styleSheet?.cssRules ??
        (rule as Partial<CSSGroupingRule>).cssRules;
      if (nested) walk(nested, inPrint || /\bprint\b/.test(media ?? ""));
    }
  };
  for (const sheet of [...Array.from(scope.styleSheets), ...(scope.adoptedStyleSheets ?? [])]) {
    try {
      walk(sheet.cssRules, /\bprint\b/.test(sheet.media.mediaText));
    } catch {
      // A cross-origin stylesheet cannot be read.
    }
  }
  return out;
}

/** A detached tree has no scope of its own: the document's styles stand in. */
function styleScope(root: Element): DocumentOrShadowRoot {
  const scope = root.getRootNode();
  return "styleSheets" in scope ? (scope as Document | ShadowRoot) : root.ownerDocument;
}

const FORCED = ["page", "always", "left", "right", "recto", "verso"];

function side(value: string): Breaks["before"] {
  if (FORCED.includes(value)) return "force";
  return value.startsWith("avoid") ? "avoid" : undefined;
}

function matches(element: Element, selector: string): boolean {
  try {
    return element.matches(selector);
  } catch {
    return false;
  }
}

/** The computed value, or the print one where nothing computes on screen. */
const pick = (computed: string, printed: string): string =>
  computed && computed !== "auto" ? computed : printed;

function breaksOf(element: Element, style: CSSStyleDeclaration, rules: PrintRule[]): Breaks {
  let before = "";
  let after = "";
  let inside = "";
  for (const rule of rules) {
    if (!matches(element, rule.selector)) continue;
    before = rule.before || before;
    after = rule.after || after;
    inside = rule.inside || inside;
  }
  return {
    before: side(pick(style.breakBefore, before)),
    after: side(pick(style.breakAfter, after)),
    inside: pick(style.breakInside, inside).startsWith("avoid"),
  };
}

interface Piece extends Collected {
  forceNext?: boolean;
  glueNext?: boolean;
}

const rendered = (element: Element): element is HTMLElement => {
  if (!(element instanceof HTMLElement)) return element instanceof SVGElement;
  const style = getComputedStyle(element);
  return style.display !== "none" && style.position !== "absolute" && style.position !== "fixed";
};

/** The children that have boxes: a `display: contents` wrapper has none, so its own children stand in for it. */
function boxes(element: Element): Element[] {
  return Array.from(element.children).flatMap((child) => {
    if (contents(child)) return boxes(child);
    return rendered(child) ? [child] : [];
  });
}

const contents = (element: Element): boolean => getComputedStyle(element).display === "contents";

/** Text that is laid out directly in the element, through any `display: contents` wrappers. */
const hasOwnText = (element: Element): boolean =>
  Array.from(element.childNodes).some((node) =>
    node.nodeType === Node.TEXT_NODE
      ? Boolean(node.textContent?.trim())
      : node instanceof Element && contents(node) && hasOwnText(node),
  );

/** Whether the element can be cut between its children. */
function divisible(element: Element, children: Element[], style: CSSStyleDeclaration): boolean {
  if (element instanceof SVGElement || style.display === "table-row") return false;
  if (hasOwnText(element)) return false;
  return (
    children.length > 0 && children.every((c) => !getComputedStyle(c).display.startsWith("inline"))
  );
}

/**
 * The pieces of children that stand side by side (a grid row) move as one: the first element of each. A row taller
 * than a page also keeps the pieces of each cell, so that the cells can be cut.
 */
function rows(groups: Piece[][], pageHeight: number): Piece[] {
  const out: Piece[] = [];
  let row: { cells: Piece[][]; top: number; bottom: number } | undefined;
  const flush = () => {
    if (!row) return;
    if (row.cells.length === 1) for (const piece of row.cells[0]!) out.push(piece);
    else {
      // Only what starts a cell speaks for the row: a source line further down must not glue the row to what is above.
      const firsts = row.cells.map((cell) => cell[0]!);
      const cut = row.bottom - row.top > pageHeight && row.cells.some((cell) => cell.length > 1);
      out.push({
        ...(cut && { lanes: row.cells.map(settle) }),
        top: row.top,
        bottom: row.bottom,
        elements: firsts.flatMap((piece) => piece.elements),
        force: firsts.some((piece) => piece.force),
        glue: firsts.some((piece) => piece.glue),
      });
    }
    row = undefined;
  };
  for (const group of groups) {
    if (group.length === 0) continue;
    const top = extentOf(group.map((p) => p.top)).min;
    const bottom = extentOf(group.map((p) => p.bottom)).max;
    if (row && top < row.bottom - 1) {
      row.cells.push(group);
      // A centred or bottom-aligned cell can come first and start below the next one.
      row.top = Math.min(row.top, top);
      row.bottom = Math.max(row.bottom, bottom);
    } else {
      flush();
      row = { cells: [group], top, bottom };
    }
  }
  flush();
  return out;
}

export function collectUnits(root: Element, pageHeight: number): Collected[] {
  const rules = printBreakRules(styleScope(root));

  const walk = (element: Element): Piece[] => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const breaks = breaksOf(element, style, rules);
    const children = boxes(element);
    const whole: Piece = {
      top: rect.top,
      bottom: rect.bottom,
      elements: [element as HTMLElement],
    };
    let pieces: Piece[];
    if (!divisible(element, children, style) || (breaks.inside && rect.height <= pageHeight)) {
      pieces = rect.height > 0 || breaks.before || breaks.after ? [whole] : [];
    } else {
      const beside =
        style.display === "grid" ||
        (style.display === "flex" && !style.flexDirection.startsWith("column"));
      pieces = beside ? rows(children.map(walk), pageHeight) : children.flatMap(walk);
      if (element.matches("table")) repeatHeader(element, pieces);
      if (pieces.length === 0 && rect.height > 0) pieces = [whole];
    }
    const first = pieces[0];
    const last = pieces[pieces.length - 1];
    if (first && last) {
      // The break belongs to the outermost element that starts with this piece: the card, not its title.
      if (element !== root) {
        first.elements = [element as HTMLElement];
        first.top = Math.min(first.top, rect.top);
      }
      if (breaks.before === "force") first.force = true;
      if (breaks.before === "avoid") first.glue = true;
      if (breaks.after === "force") last.forceNext = true;
      if (breaks.after === "avoid") last.glueNext = true;
    }
    return pieces;
  };

  return settle(walk(root));
}

/** The pieces that can be seen, each with the breaks asked for around it. */
function settle(pieces: readonly Piece[]): Piece[] {
  const units: Piece[] = [];
  let force = false;
  let glue = false;
  for (const piece of pieces) {
    force ||= piece.force === true;
    glue ||= piece.glue === true;
    // Nothing to see (a page break marker): its break passes to what follows.
    if (piece.bottom - piece.top > 0) {
      units.push({ ...piece, force, glue });
      force = false;
      glue = false;
    }
    force ||= piece.forceNext === true;
    glue ||= piece.glueNext === true;
  }
  return units;
}

/** A table header stays with the first row and is printed again on every page the table continues on. */
function repeatHeader(table: Element, pieces: Piece[]): void {
  const head = table.querySelector(":scope > thead");
  if (!head) return;
  const { height, bottom } = head.getBoundingClientRect();
  const body = pieces.filter((p) => p.bottom > bottom + 1);
  if (body[0] && body.length < pieces.length) body[0].glue = true;
  for (const piece of body.slice(1)) piece.repeat = height;
}
