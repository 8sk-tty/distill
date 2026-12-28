// Which chart texts of different kinds are written (docs/design/v1/m10.md, known limit 22). Every text box is known
// before any text is drawn, and who comes first keeps the place: the annotations, then the reference lines' texts,
// then the value labels in the order given (label-layout.ts: series in document order, after each series' own
// thinning). An authored text is never left out. A value label that would meet a box already placed is: it is not
// moved, not shrunk, and the size of its value does not decide.
import { LABEL_GAP } from "./label-thinning.ts";

export interface TextBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The box of one line of text: from `fontSize` above the baseline to the descenders (2px at 11px, 3px at 12px). */
export function textBox(
  x: number,
  baseline: number,
  width: number,
  anchor: "start" | "middle" | "end",
  fontSize: number,
): TextBox {
  const left = x - (anchor === "start" ? 0 : anchor === "end" ? width : width / 2);
  return { left, right: left + width, top: baseline - fontSize, bottom: baseline + fontSize - 9 };
}

/** Rounding of the coordinates must not turn a gap of exactly `LABEL_GAP` into a smaller one. */
const NOISE = 1e-6;

/** Side by side two texts need `LABEL_GAP`; one above the other their boxes only must not overlap. */
const meets = (a: TextBox, b: TextBox): boolean =>
  a.left < b.right + LABEL_GAP - NOISE &&
  b.left < a.right + LABEL_GAP - NOISE &&
  a.top < b.bottom - NOISE &&
  b.top < a.bottom - NOISE;

const CELL_X = 64;
const CELL_Y = 32;
/**
 * The grid covers this many px on each side of the chart's origin, far more than a chart takes. A coordinate from the
 * data can be far beyond it (or not finite): cells out there are never walked, so a box costs a bounded number of them.
 */
const REACH = 16_384;

/** The first and last cell of `size` px that the span `from`..`to` reaches into, inside `REACH`. */
const cellRange = (from: number, to: number, size: number): [number, number] => [
  Math.floor(Math.max(from, -REACH) / size),
  Math.floor(Math.min(to, REACH) / size),
];

/** The placed boxes by the cells of a grid, so that a box is compared with its neighbours only. */
function placedBoxes() {
  const cells = new Map<string, TextBox[]>();
  /** Calls `each` for the cells a box reaches into, until one call says true. */
  const over = (box: TextBox, pad: number, each: (cell: string) => boolean): boolean => {
    const [left, right] = cellRange(box.left - pad, box.right + pad, CELL_X);
    const [top, bottom] = cellRange(box.top, box.bottom, CELL_Y);
    for (let i = left; i <= right; i++)
      for (let j = top; j <= bottom; j++) if (each(`${i}:${j}`)) return true;
    return false;
  };
  return {
    meets: (box: TextBox) =>
      over(box, LABEL_GAP, (cell) => cells.get(cell)?.some((other) => meets(box, other)) ?? false),
    add(box: TextBox) {
      over(box, 0, (cell) => {
        const held = cells.get(cell);
        if (held === undefined) cells.set(cell, [box]);
        else held.push(box);
        return false;
      });
    },
  };
}

export function placeTexts(p: {
  /** The annotations' texts and number badges: they stay where they are. */
  fixed: readonly TextBox[];
  /** Each reference line's text where it is by default, and on the other side of its line. */
  references: readonly { box: TextBox; other?: TextBox | undefined }[];
  /** The value labels, the first to keep its place first. */
  values: readonly TextBox[];
}): { flipped: boolean[]; kept: boolean[] } {
  const notes = placedBoxes();
  const placed = placedBoxes();
  for (const box of p.fixed) {
    notes.add(box);
    placed.add(box);
  }
  // Only an annotation moves a reference line's text, and only to a side that meets no annotation and no other
  // reference text: the earlier ones where they ended up, the later ones where they are by default. Else it stays.
  // A chart has few reference lines, so each is compared with all of them.
  const texts = p.references.map((reference) => reference.box);
  const flipped = p.references.map(({ box, other }, i) => {
    const flip =
      other !== undefined &&
      notes.meets(box) &&
      !notes.meets(other) &&
      !texts.some((text, j) => j !== i && meets(other, text));
    if (flip) texts[i] = other;
    placed.add(texts[i]!);
    return flip;
  });
  const kept = p.values.map((box) => {
    if (placed.meets(box)) return false;
    placed.add(box);
    return true;
  });
  return { flipped, kept };
}
