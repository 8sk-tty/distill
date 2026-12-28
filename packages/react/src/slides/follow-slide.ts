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
  /** The first row entry of a split table's part, or the first replica of a divided repeat's. */
  start?: number;
  asked: number;
}

/** The plan before `when` hid or showed blocks or cut rows arrived, and the reader's slide of it. */
export interface ShownFollow {
  before: readonly PlannedSlide[];
  at: number;
}

/** The slide with the same block; of a divided table or repeat, the part that has the row or replica. */
function followBlock(
  slides: readonly PlannedSlide[],
  drawn: number,
  { path, start }: Pick<LateFollow, "path" | "start">,
): number | undefined {
  const same = (withRow: boolean) => (slide: PlannedSlide) =>
    slide.items.some(({ node, table, replicas }) => {
      const part = table ?? replicas;
      return (
        node.path === path &&
        (!withRow || start === undefined || !part || (part.start <= start && start < part.end))
      );
    });
  return followSlide(slides, drawn, same(true)) ?? followSlide(slides, drawn, same(false));
}

const segments = (path: string): string[] => path.split(/[.[\]]+/).filter(Boolean);

const under = (path: readonly string[], top: readonly string[]): boolean =>
  top.every((segment, i) => path[i] === segment);

/**
 * Whether two paths can show the same content in two plans. A container alone on its row is planned
 * as its children, and whole beside another block, so one may be inside the other; or `when` hid the
 * selected candidate of a switch and another candidate of it is selected.
 */
function related(a: string, b: string, switches: readonly (readonly string[])[]): boolean {
  const [x, y] = [segments(a), segments(b)];
  if (under(x, y) || under(y, x)) return true;
  return switches.some((top) => {
    // A path is "…children[i]": the two segments after the switch name the candidate.
    const candidate = top.length + 1;
    return under(x, top) && under(y, top) && x[candidate] !== y[candidate];
  });
}

/** The paths of the switches that chose something the plan shows, each once. */
const switchPaths = (slides: readonly PlannedSlide[]): string[][] => {
  const paths = new Set<string>();
  for (const slide of slides)
    for (const part of [slide, ...slide.items])
      for (const node of part.switches ?? []) paths.add(node.path);
  return [...paths].map(segments);
};

/**
 * The slide with the first block, from the reader's slide on in reading order, that the new plan
 * still has: the same block, else one related to it. A slide without blocks (a title-only cover)
 * is known by its section.
 *
 * The parts of a block split over slides share its path, and a search that found nothing for one of
 * them finds nothing for the others: each path is searched once.
 */
function followSurvivor(
  slides: readonly PlannedSlide[],
  drawn: number,
  { before, at }: ShownFollow,
): number | undefined {
  const switches = switchPaths(before);
  const gone = new Set<string>();
  const unrelated = new Set<string>();
  for (const { section, items } of before.slice(at)) {
    if (items.length === 0 && section) {
      const found =
        followSlide(slides, drawn, (slide) => slide.section?.path === section.path) ??
        followSlide(slides, drawn, ({ section: s }) =>
          s ? related(s.path, section.path, switches) : false,
        );
      if (found !== undefined) return found;
    }
    // Every block of the slide as it is first, then as related content.
    for (const { node, table, replicas } of items) {
      const { path } = node;
      if (gone.has(path)) continue;
      const start = (table ?? replicas)?.start;
      const found = followBlock(slides, drawn, { path, start });
      if (found !== undefined) return found;
      gone.add(path);
    }
    for (const { node } of items) {
      const { path } = node;
      if (unrelated.has(path)) continue;
      // The new plan's blocks repeat too: each is compared with this path once.
      const seen = new Map<string, boolean>();
      const isRelated = (other: string) => {
        let known = seen.get(other);
        if (known === undefined) seen.set(other, (known = related(other, path, switches)));
        return known;
      };
      const found = followSlide(slides, drawn, (slide) =>
        slide.items.some((item) => isRelated(item.node.path)),
      );
      if (found !== undefined) return found;
      unrelated.add(path);
    }
  }
  return undefined;
}

/**
 * The slide a new plan should move to. Neither follow moves a reader whose asked slide changed since
 * its trigger (a host that set its own slide wins); for `shown` the caller leaves it out then. The
 * used switch wins over the others: it is what the reader just did. A late block that the new plan no
 * longer has gives way to `shown`; without that, its height may have opened or closed a container, so
 * the first slide with a part or the whole of it is taken.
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
  const read = late?.asked === asked ? late : undefined;
  const found = read && followBlock(slides, drawn, read);
  if (found !== undefined) return found;
  const survivor = shown && followSurvivor(slides, drawn, shown);
  if (survivor !== undefined || !read) return survivor;
  return followSlide(slides, drawn, (slide) =>
    slide.items.some((item) => related(item.node.path, read.path, [])),
  );
}
