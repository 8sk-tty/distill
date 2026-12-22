// Page breaks of the page preview: ADR 0002 D-4 print rules on units measured in the unbroken flow.

/** A piece of the drawn document that a page break cannot cut. */
export interface Unit {
  top: number;
  bottom: number;
  /** A break before this unit is required. */
  force?: boolean;
  /** No break between the unit before and this one, unless the two cannot share a page. */
  glue?: boolean;
  /** Height repeated at the top of a page that starts with this unit (a table header). */
  repeat?: number;
  /**
   * A row of cells side by side that is taller than a page: the pieces of each cell, which are cut on their own.
   * Without this the unit is one piece.
   */
  lanes?: Unit[][];
}

export interface PageStart {
  /** Index of the unit that starts the page. */
  unit: number;
  /** 0-based sheet the unit starts on. */
  paper: number;
}

/** Where a unit has to be moved to, so that the screen matches the sheets. */
export interface Place<U extends Unit = Unit> {
  unit: U;
  paper: number;
  /** Distance from the top margin of that sheet. */
  offset: number;
}

export interface Layout<U extends Unit = Unit> {
  /** The units that start a page after a break, in order. */
  starts: PageStart[];
  /**
   * The units to move, in order: the ones that start a page (of the document or of a cell), and the ones that
   * follow a unit that ran onto further sheets, since on screen nothing tells them about the margins and gaps
   * that it ran across. Each unit is here once.
   */
  places: Place<U>[];
  /** Sheets of paper, counting every sheet that a unit taller than a page runs over. */
  pages: number;
}

export function paginate<U extends Unit>(units: readonly U[], pageHeight: number): Layout<U> {
  const starts: PageStart[] = [];
  const placed: Placed = new Map();
  const from = { paper: 0, origin: units[0]?.top ?? 0 };
  const { paper } = flow(units, pageHeight, from, placed, starts);
  const places = [...placed].map(([unit, place]) => ({ unit: unit as U, ...place }));
  return { starts, places, pages: paper + 1 };
}

type Placed = Map<Unit, { paper: number; offset: number }>;

/** A page: the sheet, and the flow position of its top edge. */
interface Page {
  paper: number;
  origin: number;
}

/** Flows units from a page position on, and returns the page position where they end. */
function flow(
  units: readonly Unit[],
  pageHeight: number,
  from: Page,
  placed: Placed,
  starts?: PageStart[],
): Page {
  let { paper, origin } = from;
  // The unit that started the current page.
  let first = 0;
  // Set after a unit that ran onto further sheets.
  let ran = false;
  for (let i = 0; i < units.length; i++) {
    const unit = units[i]!;
    // A row that can be cut only has to start on the page.
    // A cell with nothing to see has no pieces.
    const lanes = unit.lanes?.filter((lane) => lane.length > 0);
    const bottom = lanes?.length ? rowStartBottom(lanes) : unit.bottom;
    const over = bottom - origin > pageHeight;
    if (i > first && (unit.force || over)) {
      let at = i;
      if (!unit.force) {
        while (at > first && units[at]!.glue) at--;
        if (at === first) at = i;
      }
      paper++;
      starts?.push({ unit: at, paper });
      // Moving back for a glued unit drops the places from there on; they are worked out again.
      for (const moved of units.slice(at, i)) placed.delete(moved);
      placed.set(units[at]!, { paper, offset: units[at]!.repeat ?? 0 });
      ran = false;
      first = at;
      origin = units[at]!.top - (units[at]!.repeat ?? 0);
      i = at - 1;
      continue;
    }
    if (ran) placed.set(unit, { paper, offset: unit.top - origin });
    ran = false;
    if (lanes?.length) {
      const end = flowLanes(unit, lanes, pageHeight, { paper, origin }, placed);
      if (end.paper > paper) {
        first = i;
        ran = true;
      }
      ({ paper, origin } = end);
    } else if (over) {
      // Taller than a page: it runs over the following sheets, and what comes next shares its last one.
      const extra = Math.ceil((unit.bottom - origin) / pageHeight) - 1;
      paper += extra;
      origin += extra * pageHeight;
      first = i;
      ran = true;
    }
  }
  return { paper, origin };
}

/** The cells that start at the top of the row. Centred or bottom-aligned cells start further down. */
export function topLanes(lanes: readonly Unit[][]): readonly Unit[][] {
  const top = Math.min(...lanes.map((lane) => lane[0]!.top));
  return lanes.filter((lane) => lane[0]!.top - top <= 1);
}

/**
 * The page a cell that starts further down the row begins on: the one its first piece falls on, or the next when
 * the head would be cut there. It always gets a place of its own: the sheets take its alignment away.
 */
function lowerStart(lane: readonly Unit[], pageHeight: number, from: Page, placed: Placed): Page {
  const head = lane[0]!;
  const repeat = head.repeat ?? 0;
  // Nothing breaks before a cell's first piece: where the head ends with a row that can be cut, the heads in
  // that row are what must not be cut here, not the whole row.
  const end = headEnd(lane);
  const inner = end.lanes?.filter((cell) => cell.length > 0);
  const bottom = inner?.length ? rowStartBottom(inner) : end.bottom;
  let skipped = Math.max(Math.floor((head.top - from.origin) / pageHeight), 0);
  let origin = from.origin + skipped * pageHeight;
  if (bottom - origin > pageHeight && bottom - head.top + repeat <= pageHeight) {
    skipped++;
    origin = head.top - repeat;
  }
  const page = { paper: from.paper + skipped, origin };
  placed.set(head, { paper: page.paper, offset: head.top - origin });
  return page;
}

/** The end of a cell's head: its first piece and what is glued to it (a title, a table header, the first row). */
function headBottom(lane: readonly Unit[]): number {
  return headEnd(lane).bottom;
}

function headEnd(lane: readonly Unit[]): Unit {
  let end = 0;
  while (lane[end + 1]?.glue) end++;
  return lane[end]!;
}

/** What has to share a page with the start of a row that can be cut: the heads of the cells at its top. */
function rowStartBottom(lanes: readonly Unit[][]): number {
  return Math.max(...topLanes(lanes).map(headBottom));
}

/** Flows each cell on its own; the row ends where the cell that reaches furthest down does. */
function flowLanes(
  row: Unit,
  lanes: readonly Unit[][],
  pageHeight: number,
  from: Page,
  placed: Placed,
): Page {
  let paper = from.paper;
  let down = -Infinity;
  const atTop = new Set(topLanes(lanes));
  for (const lane of lanes) {
    const start = atTop.has(lane) ? from : lowerStart(lane, pageHeight, from, placed);
    const end = flow(lane, pageHeight, start, placed);
    const reach = lane[lane.length - 1]!.bottom - end.origin;
    if (end.paper > paper || (end.paper === paper && reach > down)) {
      paper = end.paper;
      down = reach;
    }
  }
  // What the row has below its longest cell (padding, borders) stays below the cell that reaches furthest.
  const tail = row.bottom - Math.max(...lanes.map((lane) => lane[lane.length - 1]!.bottom));
  return { paper, origin: row.bottom - down - tail };
}
