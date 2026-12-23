// Which slide to show after a replan moved what the viewer is looking at: the slide number alone can
// then point at something else.
import type { PlannedSlide } from "./plan/index.ts";

/** The drawn slide if it matches, else the first that does; undefined keeps the number as it is. */
export function followSlide(
  slides: readonly PlannedSlide[],
  drawn: number,
  matches: (slide: PlannedSlide) => boolean,
): number | undefined {
  if (slides[drawn] && matches(slides[drawn])) return drawn;
  const first = slides.findIndex(matches);
  return first < 0 ? undefined : first;
}

/** A slide that draws the control of the switch at `path`, above its heading or on an item. */
export function holdsSwitch(path: string): (slide: PlannedSlide) => boolean {
  return (slide) =>
    [slide, ...slide.items].some((part) => part.switches?.some((node) => node.path === path));
}

/** A switch used in the deck, with the slide number asked for when it was. */
export interface UsedFollow {
  path: string;
  asked: number;
}

/** What the reader was on when a late block settled: the slide's first block, and the number asked for. */
export interface LateFollow {
  path: string;
  /** The first row entry of a split table's part. */
  start?: number;
  asked: number;
}

/** The plan before `when` hid or showed blocks, and the slide of it the reader was on. */
export interface ShownFollow {
  before: readonly PlannedSlide[];
  at: number;
}

/** The slide with the same block; of a split table, the part that has the row. */
function followBlock(
  slides: readonly PlannedSlide[],
  drawn: number,
  { path, start }: Pick<LateFollow, "path" | "start">,
): number | undefined {
  const same = (withRow: boolean) => (slide: PlannedSlide) =>
    slide.items.some(
      ({ node, table }) =>
        node.path === path &&
        (!withRow || start === undefined || !table || (table.start <= start && start < table.end)),
    );
  return followSlide(slides, drawn, same(true)) ?? followSlide(slides, drawn, same(false));
}

/**
 * The slide with the first block, from the reader's slide on in reading order, that the new plan
 * still has. A slide without blocks (a title-only cover) is known by its section.
 */
function followSurvivor(
  slides: readonly PlannedSlide[],
  drawn: number,
  { before, at }: ShownFollow,
): number | undefined {
  for (const { section, items } of before.slice(at)) {
    if (items.length === 0 && section) {
      const found = followSlide(slides, drawn, (slide) => slide.section?.path === section.path);
      if (found !== undefined) return found;
    }
    for (const { node, table } of items) {
      const found = followBlock(slides, drawn, { path: node.path, start: table?.start });
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

/**
 * The slide a new plan should move to. Neither follow moves a reader whose asked slide changed since
 * its trigger (a host that set its own slide wins); for `shown` the caller leaves it out then. The
 * used switch wins over the others: it is what the reader just did.
 */
export function followTarget(
  slides: readonly PlannedSlide[],
  drawn: number,
  asked: number,
  used: UsedFollow | undefined,
  late: LateFollow | undefined,
  shown?: ShownFollow,
): number | undefined {
  if (used && used.asked === asked) return followSlide(slides, drawn, holdsSwitch(used.path));
  if (late && late.asked === asked) return followBlock(slides, drawn, late);
  if (shown) return followSurvivor(slides, drawn, shown);
  return undefined;
}
