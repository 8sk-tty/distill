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

export interface Layout {
  /** The units that start a page after a break, in order. */
  starts: PageStart[];
  /** Sheets of paper, counting every sheet that a unit taller than a page runs over. */
  pages: number;
}

export function paginate(units: readonly Unit[], pageHeight: number): Layout {
  const starts: PageStart[] = [];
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
      first = at;
      origin = units[at]!.top - (units[at]!.repeat ?? 0);
      i = at - 1;
      continue;
    }
    if (over) {
      // Taller than a page: it runs over the following sheets, and what comes next shares its last one.
      const extra = Math.ceil((unit.bottom - origin) / pageHeight) - 1;
      paper += extra;
      origin += extra * pageHeight;
      first = i;
    }
  }
  return { starts, pages: paper + 1 };
}
