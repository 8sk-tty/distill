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
   * The units to move, in order: the ones that start a page, and the ones that follow a unit taller than a page,
   * since on screen nothing tells them about the margins and gaps that it ran across. Each unit is here once.
   */
  places: Place<U>[];
  /** Sheets of paper, counting every sheet that a unit taller than a page runs over. */
  pages: number;
}

export function paginate<U extends Unit>(units: readonly U[], pageHeight: number): Layout<U> {
  const starts: PageStart[] = [];
  const placed = new Map<number, { paper: number; offset: number }>();
  // Set after a unit that ran onto further sheets.
  let ran = false;
  let paper = 0;
  // The unit that started the current page, and the flow position of that page's top edge.
  let first = 0;
  let origin = units[0]?.top ?? 0;
  for (let i = 0; i < units.length; i++) {
    const unit = units[i]!;
    const over = unit.bottom - origin > pageHeight;
    if (i > first && (unit.force || over)) {
      let at = i;
      if (!unit.force) {
        while (at > first && units[at]!.glue) at--;
        if (at === first) at = i;
      }
      paper++;
      starts.push({ unit: at, paper });
      // Moving back for a glued unit drops the places from there on; they are worked out again.
      for (const index of placed.keys()) if (index >= at) placed.delete(index);
      placed.set(at, { paper, offset: units[at]!.repeat ?? 0 });
      ran = false;
      first = at;
      origin = units[at]!.top - (units[at]!.repeat ?? 0);
      i = at - 1;
      continue;
    }
    if (ran) placed.set(i, { paper, offset: unit.top - origin });
    ran = over;
    if (over) {
      // Taller than a page: it runs over the following sheets, and what comes next shares its last one.
      const extra = Math.ceil((unit.bottom - origin) / pageHeight) - 1;
      paper += extra;
      origin += extra * pageHeight;
      first = i;
    }
  }
  const places = [...placed]
    .sort(([a], [b]) => a - b)
    .map(([index, place]) => ({ unit: units[index]!, ...place }));
  return { starts, places, pages: paper + 1 };
}
