// How the slide planner divides a `repeat` (m6.md 3.2): one block that continues on the next slide at
// replica row boundaries.
import { describe, expect, test } from "bun:test";
import { defineSchemaBlock, parseDocument } from "@8sk-tty/distill-schema";
import { z } from "zod";
import { ROW_HEIGHT_PX } from "../src/internal/constants.ts";
import {
  CHART_HEIGHT_PX,
  CONTENT_HEIGHT_PX,
  FALLBACK_HEIGHT_PX,
  GAP_PX,
  SMALL_LINE_PX,
} from "../src/slides/plan/constants.ts";
import { planSlides, type PlanInput, type SlidePlan } from "../src/slides/plan/index.ts";
import { replicaPlotWidth } from "../src/slides/slide.tsx";
import type { Raw } from "./slides-plan-helpers.ts";

const REGIONS = ["East", "West", "North", "South", "Center", "Islands"];
const columns = [
  { key: "region", type: "string", label: "Region" },
  { key: "sales", type: "number", label: "Sales" },
];
const rows = REGIONS.map((region, i) => ({ region, sales: i }));

const custom = defineSchemaBlock({ name: "n", props: z.unknown() });

const chart: Raw = {
  id: "c",
  type: "chart",
  props: { chartType: "bar", x: "region", series: [{ field: "sales" }] },
};
const tableTemplate: Raw = { id: "t", type: "table", props: {} };
/** A template whose planned height is `minHeight`. */
const tall = (minHeight: number): Raw => ({
  id: "c",
  type: "custom",
  name: "n",
  props: {},
  layout: { minHeight },
});
const md = (id: string): Raw => ({ id, type: "markdown", props: { content: id } });

const repeat = (template: Raw, props: Raw = {}): Raw => ({
  id: "rep",
  type: "repeat",
  dataset: "d",
  props: { by: "region", template, ...props },
});

const plan = (
  children: Raw[],
  options: Omit<PlanInput, "document"> = {},
  dataset: Raw = { type: "inline", columns, rows },
): SlidePlan =>
  planSlides({
    ...options,
    document: parseDocument(
      {
        version: "1",
        meta: { title: "Deck" },
        datasets: { d: dataset },
        root: { id: "root", type: "grid", children },
      },
      { blocks: [custom] },
    ),
  });

/** Measured heights by block id. */
const measured = (heights: Record<string, number>): PlanInput["measure"] => ({
  block: (node) => (node.status === "ok" ? heights[node.block.id] : undefined),
});

const repeatItems = (result: SlidePlan) =>
  result.slides.flatMap((slide) =>
    slide.items.filter((i) => i.node.status === "ok" && i.node.block.id === "rep"),
  );
const ranges = (result: SlidePlan) =>
  repeatItems(result).map((i) => i.replicas && [i.replicas.start, i.replicas.end, i.replicas.last]);
const codes = (result: SlidePlan) => result.diagnostics.map((d) => `${d.code}:${d.blockId}`);

/** Table facts by replica number: the replica `rep#2` has `rowsOf[1]` rows. */
const facts = (rowsOf: number[]) => (id: string) => {
  const count = rowsOf[Number(id.replace("rep#", "")) - 1];
  return count === undefined ? undefined : { rows: count, omitted: 0, filtered: false };
};

describe("a repeat that fits one slide", () => {
  test("is one item as tall as its replica row, without a range", () => {
    const result = plan([repeat(chart, { values: REGIONS.slice(0, 3) })]);
    expect(result.slides).toHaveLength(1);
    expect(repeatItems(result)[0]!.height).toBe(CHART_HEIGHT_PX);
    expect(ranges(result)).toEqual([undefined]);
    expect(codes(result)).toEqual([]);
  });

  test("puts `columns` replicas in a row", () => {
    const result = plan([repeat(tall(100), { columns: 2 })]);
    expect(repeatItems(result)[0]!.height).toBe(100 * 3 + GAP_PX * 2);
  });
});

describe("a repeat that does not fit", () => {
  test("continues on the next slide at a replica row boundary", () => {
    const result = plan([repeat(chart)]);
    expect(ranges(result)).toEqual([
      [0, 3, false],
      [3, 6, true],
    ]);
    expect(result.slides.map((s) => `${s.part}/${s.total}`)).toEqual(["1/2", "2/2"]);
    expect(codes(result)).toEqual([]);
  });

  test("keeps an uneven last row on its own", () => {
    const result = plan([repeat(chart, { columns: 2, values: REGIONS.slice(0, 5) })]);
    expect(ranges(result)).toEqual([
      [0, 2, false],
      [2, 4, false],
      [4, 5, true],
    ]);
  });

  test("takes as many rows as fit", () => {
    const result = plan([repeat(tall(200), { columns: 1 })]);
    expect(ranges(result)).toEqual([
      [0, 2, false],
      [2, 4, false],
      [4, 6, true],
    ]);
  });

  test("starts on the next slide when it fits there whole", () => {
    const result = plan([md("a"), repeat(chart, { values: ["East"] })], {
      measure: measured({ a: 400 }),
    });
    expect(result.slides).toHaveLength(2);
    expect(ranges(result)).toEqual([undefined]);
  });

  test("lets the following block sit under its last part", () => {
    const result = plan([repeat(tall(200), { columns: 1, values: REGIONS.slice(0, 3) }), md("z")], {
      measure: measured({ z: 100 }),
    });
    expect(result.slides.map((s) => s.items.length)).toEqual([1, 2]);
    expect(result.slides[1]!.items[1]!.y).toBe(200 + GAP_PX);
  });

  test("is divided in the hero and two-column templates", () => {
    for (const template of ["hero", "two-column"]) {
      const result = plan([
        {
          id: "s",
          type: "section",
          title: "S",
          props: {},
          layout: { slides: { template } },
          children: [repeat(tall(200), { columns: 1 }), md("b")],
        },
      ]);
      expect(ranges(result)).toEqual([
        [0, 2, false],
        [2, 4, false],
        [4, 6, true],
      ]);
    }
  });
});

describe("table templates", () => {
  test("make each replica row as tall as its longest table", () => {
    const height = (rowsOf: number[]) =>
      repeatItems(
        plan([repeat(tableTemplate, { columns: 2, values: REGIONS.slice(0, 2) })], {
          tables: facts(rowsOf),
        }),
      )[0]!.height;
    expect(height([1, 3])).toBe(height([3, 3]));
    expect(height([1, 1])).toBeLessThan(height([1, 3]));
  });

  test("a row higher than a whole slide is clipped and reported once", () => {
    const result = plan([repeat(tableTemplate, { columns: 1, values: REGIONS.slice(0, 3) })], {
      tables: facts([40, 40, 2]),
    });
    expect(ranges(result)).toEqual([
      [0, 1, false],
      [1, 2, false],
      [2, 3, true],
    ]);
    expect(repeatItems(result).map((i) => i.overflow ?? false)).toEqual([true, true, false]);
    expect(codes(result)).toEqual(["slide_block_overflow:rep"]);
  });
});

describe("`max`", () => {
  test("plans only the replicas drawn, with the omitted line after the last", () => {
    const result = plan([repeat(tall(250), { columns: 1, max: 3 })]);
    expect(ranges(result)).toEqual([
      [0, 2, false],
      [2, 3, true],
    ]);
    expect(repeatItems(result).map((i) => i.height)).toEqual([
      250 * 2 + GAP_PX,
      250 + GAP_PX + SMALL_LINE_PX,
    ]);
  });

  test("moves the last row on when the omitted line does not fit under it", () => {
    const result = plan([repeat(tall(260), { columns: 1, max: 2 })]);
    expect(ranges(result)).toEqual([
      [0, 1, false],
      [1, 2, true],
    ]);
  });
});

// The view's numbers (blocks/repeat/index.tsx): a 22 px title line, 4 px and 20 px description lines under
// it, a 16 px gap under the two, 16 px between replica rows, and a 20 px omitted line or empty display.
describe("the title of a repeat", () => {
  const height = (extra: Raw) =>
    repeatItems(plan([{ ...repeat(tall(100), { values: ["East"] }), ...extra }]))[0]!.height;

  test("adds its line and the gap under it", () => {
    expect(height({ title: "Regions" })).toBe(100 + 22 + GAP_PX);
  });

  test("adds every line it wraps to", () => {
    const title = "A long title of a repeat that cannot be drawn on one line ".repeat(2).trim();
    expect(height({ title })).toBe(100 + 22 * 2 + GAP_PX);
  });

  test("adds nothing when it is blank", () => {
    expect(height({ title: "  " })).toBe(100);
  });

  test("is counted on every part, and the omitted line on the last", () => {
    const result = plan([
      { ...repeat(tall(200), { columns: 1, max: 3 }), title: "Regions" } as Raw,
    ]);
    expect(repeatItems(result).map((i) => i.height)).toEqual([
      22 + GAP_PX + 200 * 2 + GAP_PX,
      22 + GAP_PX + 200 + GAP_PX + SMALL_LINE_PX,
    ]);
  });
});

describe("the description of a repeat", () => {
  const height = (extra: Raw) =>
    repeatItems(plan([{ ...repeat(tall(100), { values: ["East"] }), ...extra }]))[0]!.height;

  test("is planned under the title", () => {
    expect(height({ title: "Regions", description: "About" })).toBe(100 + 22 + 4 + 20 + GAP_PX);
  });

  test("is planned without a title", () => {
    expect(height({ description: "About" })).toBe(100 + 20 + GAP_PX);
  });

  test("adds every line it wraps to", () => {
    const description = "A long description of a repeat that cannot be drawn on one line "
      .repeat(2)
      .trim();
    expect(height({ title: "Regions", description })).toBe(100 + 22 + 4 + 20 * 2 + GAP_PX);
  });

  test("is counted on every part of a divided repeat", () => {
    const block = {
      ...repeat(tall(200), { columns: 1, max: 3 }),
      title: "Regions",
      description: "About",
    } as Raw;
    const head = 22 + 4 + 20 + GAP_PX;
    expect(repeatItems(plan([block])).map((i) => i.height)).toEqual([
      head + 200 * 2 + GAP_PX,
      head + 200 + GAP_PX + SMALL_LINE_PX,
    ]);
  });
});

describe("a repeat with no replicas", () => {
  const empty = { type: "inline", columns, rows: [] };
  const height = (extra: Raw, options: Omit<PlanInput, "document"> = {}) =>
    repeatItems(plan([{ ...repeat(chart), ...extra }], options, empty))[0]!.height;

  test("is planned as tall as its empty display", () => {
    expect(height({})).toBe(SMALL_LINE_PX);
  });

  test("keeps its title and description over the empty display", () => {
    expect(height({ title: "Regions", description: "About" })).toBe(82);
  });

  test("is planned at its measured height, a `blockEmpty` slot included", () => {
    expect(height({ title: "Regions" }, { measure: measured({ rep: 300 }) })).toBe(300);
  });
});

describe("a url dataset without values", () => {
  const url = { type: "url", url: "https://example.com/d.json", columns };

  test("takes the fallback height while pending", () => {
    const result = plan([repeat(chart)], {}, url);
    expect(repeatItems(result).map((i) => i.height)).toEqual([FALLBACK_HEIGHT_PX]);
    expect(ranges(result)).toEqual([undefined]);
  });

  test("is divided once its rows have arrived", () => {
    const result = plan([repeat(chart)], { rows: (id) => (id === "d" ? rows : undefined) }, url);
    expect(ranges(result)).toEqual([
      [0, 3, false],
      [3, 6, true],
    ]);
  });
});

describe("custom templates", () => {
  test("are as tall as each replica measures", () => {
    const asked: unknown[] = [];
    const result = plan([repeat(tall(100), { columns: 1, values: REGIONS.slice(0, 2) })], {
      measure: {
        block: (node, _width, replica) => {
          if (node.status !== "ok" || node.block.type !== "custom") return undefined;
          asked.push([replica?.repeat.path, replica?.replica.n, replica?.replica.value]);
          return 300;
        },
      },
    });
    expect(ranges(result)).toEqual([
      [0, 1, false],
      [1, 2, true],
    ]);
    expect(repeatItems(result).map((i) => i.height)).toEqual([300, 300]);
    const path = repeatItems(result)[0]!.node.path;
    expect(asked).toContainEqual([path, 2, "West"]);
  });
});

describe("a taller `blockHeader` slot", () => {
  const header: PlanInput["measure"] = {
    header: (node) => (node.status === "ok" && node.block.id.startsWith("rep#") ? 40 : undefined),
  };
  const described = (template: Raw): Raw => ({ ...template, description: "About" });

  test.each([
    ["chart", described(chart), {}],
    ["table", described(tableTemplate), { tables: facts([2]) }],
  ] as const)("adds to a %s replica", (_name, template, options) => {
    const height = (measure?: PlanInput["measure"]) =>
      repeatItems(
        plan([repeat(template, { values: ["East"] })], {
          ...options,
          ...(measure ? { measure } : {}),
        }),
      )[0]!.height;
    expect(height(header)).toBe(height() + 40);
  });
});

describe("a repeat drawn as one fallback card", () => {
  test("is one block at the fallback height", () => {
    const ref = { type: "ref", sourceKey: "s", columns };
    const result = plan(
      [repeat(tableTemplate, { values: REGIONS, columns: 1 })],
      { bare: (node) => node.status === "ok" && node.block.type === "repeat" },
      ref,
    );
    expect(result.slides).toHaveLength(1);
    expect(repeatItems(result).map((i) => i.height)).toEqual([240]);
    expect(ranges(result)).toEqual([undefined]);
    expect(codes(result)).toEqual([]);
  });
});

describe("the plot width of a replica chart", () => {
  test("is never under 1 px", () => {
    const node = {
      status: "ok",
      path: "root",
      block: { id: "rep", type: "repeat", props: { columns: 60 } },
      children: [],
    } as never;
    expect(replicaPlotWidth(node, 300)).toBe(1);
  });
});

// The slide draws a replica's title as its column formats the value (blocks/repeat), so the plan reads
// its wrapped lines and its `blockHeader` slot from that text.
describe("the title of a replica", () => {
  const long = (value: unknown) => `${String(value)} region of the whole company `.repeat(8).trim();

  test("is planned with the lines of the formatted value", () => {
    const height = (formatCell?: PlanInput["formatCell"]) =>
      repeatItems(
        plan([repeat(tableTemplate, { values: ["East"] })], {
          tables: facts([2]),
          ...(formatCell ? { formatCell } : {}),
        }),
      )[0]!.height;
    expect(height(long)).toBeGreaterThan(height());
  });

  test("is what the `blockHeader` slot is measured with", () => {
    const titles = new Set<unknown>();
    plan([repeat(chart, { values: ["East"] })], {
      formatCell: (value, column) => `${column.label} ${String(value)}`,
      measure: {
        header: (node) => {
          if (node.status === "ok") titles.add((node.block as { title?: string }).title);
          return 0;
        },
      },
    });
    expect([...titles]).toEqual(["Region East"]);
  });
});

describe("a repeat divided in the two-column template", () => {
  /** A replica under `narrow` px wide is 400 px tall, a wider one 150 px. */
  const twoColumn = (props: Raw, narrow: number): SlidePlan =>
    plan(
      [
        {
          id: "s",
          type: "section",
          title: "S",
          props: {},
          layout: { slides: { template: "two-column" } },
          children: [{ ...repeat(tall(400), props), title: "Regions" } as Raw, md("b")],
        },
      ],
      {
        measure: {
          block: (node, width) =>
            node.status === "ok" && node.block.type === "custom"
              ? width < narrow
                ? 400
                : 150
              : undefined,
        },
      },
    );

  test("divides the later parts by the heights at full width", () => {
    const result = twoColumn({ columns: 1, max: 5 }, 1000);
    expect(ranges(result)).toEqual([
      [0, 1, false],
      [1, 4, false],
      [4, 5, true],
    ]);
    const items = repeatItems(result);
    expect(items.map((i) => i.width)).toEqual([576, 1168, 1168]);
    // the title and its gap on every part, the omitted line and its gap on the last
    const title = 22 + GAP_PX;
    expect(items.map((i) => i.height)).toEqual([
      title + 400,
      title + 150 * 3 + GAP_PX * 2,
      title + 150 + GAP_PX + SMALL_LINE_PX,
    ]);
    expect(codes(result)).toEqual([]);
  });

  test("keeps the replica rows of several columns", () => {
    expect(ranges(twoColumn({ columns: 2 }, 400))).toEqual([
      [0, 2, false],
      [2, 6, true],
    ]);
  });
});

// A replica table is never divided over slides, so it draws the rows that fit and counts the rest.
describe("replica tables with more rows than a slide holds", () => {
  const AREA = CONTENT_HEIGHT_PX;
  const pathOf = (n: number) => `root.children[0].replicas[${n - 1}]`;
  const capped = (result: SlidePlan, n: number) => result.replicaRows?.get(pathOf(n));
  /** Blocks side by side: two cells of one slide row, never divided. */
  const sideBySide = (...children: Raw[]): Raw => ({
    id: "s",
    type: "section",
    title: "S",
    children: children.map((child) => ({ ...child, layout: { colSpan: 6 } })),
  });
  /** A horizontal stack: the same blocks side by side inside one cell. */
  const inStack = (...children: Raw[]): Raw => ({
    id: "row",
    type: "stack",
    props: { direction: "horizontal" },
    children,
  });
  /** Where the lowest item ends. */
  const bottom = (result: SlidePlan) => Math.max(...repeatItems(result).map((i) => i.y + i.height));
  /** The cap of replica `n` of child `cell` of that row. */
  const besideCap = (result: SlidePlan, n: number, cell = 0) =>
    result.replicaRows?.get(`root.children[0].children[${cell}].replicas[${n - 1}]`);
  const two = { values: REGIONS.slice(0, 2) };
  /** A `blockHeader` slot of this height on the replica of `East`: content no cut can shorten. */
  const tallEast = (extra: number): PlanInput["measure"] => ({
    header: (_node, _width, replica) => (replica?.replica.value === "East" ? extra : 0),
  });
  /** The item holds as many rows as fit: it is inside the slide, and one more row would not be. */
  const expectFull = (height: number) => {
    expect(height).toBeLessThanOrEqual(AREA);
    expect(height + ROW_HEIGHT_PX).toBeGreaterThan(AREA);
  };

  test("draws the rows that fit in one row of copies, all of the same height", () => {
    const result = plan([repeat(tableTemplate, { values: REGIONS.slice(0, 3) })], {
      tables: facts([40, 40, 2]),
    });
    expect(result.slides).toHaveLength(1);
    expectFull(repeatItems(result)[0]!.height);
    expect(capped(result, 1)).toBeGreaterThan(0);
    expect(capped(result, 1)).toBeLessThan(40);
    expect(capped(result, 2)).toBe(capped(result, 1));
    expect(capped(result, 3)).toBeUndefined();
    expect(new Set([1, 2, 3].map((n) => result.replicaHeights!.get(pathOf(n)))).size).toBe(1);
    expect(codes(result)).toEqual(["slide_block_overflow:rep"]);
  });

  test("cuts only the rows of copies that do not fit, one slide each", () => {
    const result = plan([repeat(tableTemplate, { values: REGIONS.slice(0, 2), columns: 1 })], {
      tables: facts([2, 40, 2]),
    });
    expect(capped(result, 1)).toBeUndefined();
    expect(capped(result, 2)).toBeLessThan(40);
    expect(capped(result, 3)).toBeUndefined();
    expectFull(repeatItems(result).find((i) => i.replicas?.start === 1)!.height);
    expect(codes(result)).toEqual(["slide_block_overflow:rep"]);
  });

  test("leaves room for the block beside it", () => {
    const result = plan([sideBySide(repeat(tableTemplate, two), md("side"))], {
      tables: facts([40, 40]),
    });
    expectFull(bottom(result));
    expect(besideCap(result, 1)).toBeLessThan(40);
    expect(codes(result)).toEqual(["slide_block_overflow:rep"]);
  });

  test("cuts the rows although the block beside it is too tall by itself", () => {
    const result = plan([sideBySide(repeat(tableTemplate, two), md("side"))], {
      tables: facts([40, 40]),
      measure: measured({ side: 900 }),
    });
    expect(besideCap(result, 1)).toBeLessThan(40);
    expectFull(bottom(result));
    expect(codes(result)).toEqual(["slide_block_overflow:rep", "slide_block_overflow:side"]);
  });

  test("gives two repeats side by side a cap each", () => {
    const titled: Raw = { ...repeat(tableTemplate, two), id: "other", title: "Titled" };
    const result = plan([sideBySide(repeat(tableTemplate, two), titled)], {
      tables: (id) => ({ rows: id.startsWith("rep#") ? 40 : 60, omitted: 0, filtered: false }),
    });
    expect(besideCap(result, 1, 1)).toBeLessThan(besideCap(result, 1)!);
    for (const item of result.slides[0]!.items) expectFull(item.y + item.height);
  });

  test("opens a horizontal stack whose side is too tall, and cuts the rows", () => {
    const result = plan([inStack(repeat(tableTemplate, two), md("side"))], {
      tables: facts([40, 40]),
      measure: measured({ side: 900 }),
    });
    expect(besideCap(result, 1)).toBeLessThan(40);
    expect(codes(result)).toEqual(["slide_block_overflow:rep", "slide_block_overflow:side"]);
  });

  for (const [where, beside] of [
    ["of a divided repeat", false],
    ["beside another block", true],
  ] as const)
    test(`draws one row of a copy too tall without its table, and cuts the others ${where}`, () => {
      const own = repeat(tableTemplate, two);
      const result = plan([beside ? sideBySide(own, md("side")) : own], {
        tables: facts([40, 40]),
        measure: tallEast(900),
      });
      const cap = beside ? besideCap : capped;
      expect(cap(result, 1)).toBe(1);
      expect(cap(result, 2)).toBeLessThan(40);
      expect(codes(result)).toContain("slide_block_overflow:rep");
    });

  /** Facts of grouped tables: the entries at `headings` are group headings. */
  const grouped = (headings: number[]) => () => ({
    rows: 40,
    omitted: 0,
    filtered: false,
    headings,
  });
  const one = { values: REGIONS.slice(0, 1) };

  test("never ends the drawn rows of a grouped table with a group heading", () => {
    const flat = plan([repeat(tableTemplate, one)], { tables: facts([40]) });
    const cap = capped(flat, 1)!;
    const result = plan([repeat(tableTemplate, one)], { tables: grouped([0, cap - 1]) });
    expect(capped(result, 1)).toBe(cap - 1);
    expect(repeatItems(result)[0]!.height).toBe(repeatItems(flat)[0]!.height - ROW_HEIGHT_PX);
  });

  test("cuts a grouped table with no room for a data row to a heading and a row", () => {
    const flat = plan([repeat(tableTemplate, one)], { tables: facts([40]) });
    // Room for one entry, which in a grouped table is a heading.
    const measure = tallEast((capped(flat, 1)! - 1) * ROW_HEIGHT_PX);
    expect(capped(plan([repeat(tableTemplate, one)], { tables: facts([40]), measure }), 1)).toBe(1);
    const result = plan([repeat(tableTemplate, one)], { tables: grouped([0]), measure });
    expect(capped(result, 1)).toBe(2);
    expect(codes(result)).toEqual(["slide_block_overflow:rep"]);
  });

  /** A vertical stack: several blocks in one column. */
  const column = (id: string, ...children: Raw[]): Raw => ({
    id,
    type: "stack",
    props: { direction: "vertical" },
    children,
  });
  /** Table facts by repeat: `rep`, and any other repeat of another id. */
  const byRepeat = (rep: number, other: number) => (id: string) => ({
    rows: id.startsWith("rep#") ? rep : other,
    omitted: 0,
    filtered: false,
  });
  const capAt = (result: SlidePlan, path: string) => result.replicaRows?.get(path);
  /** The paths of the two sides of a horizontal stack, alone or under a short text. */
  const STACKS = [
    ["", (row: Raw) => row, "root.children[0]"],
    [
      " under a text in one cell",
      (row: Raw) => sideBySide(column("outer", md("intro"), row), md("aside")),
      "root.children[0].children[0].children[1]",
    ],
  ] as const;

  const other = (template: Raw, props: Raw = {}): Raw => ({
    ...repeat(template, props),
    id: "other",
  });
  const tallNeighbours: [string, Raw, Record<string, number>][] = [
    ["a stack of two blocks", column("side", md("a"), md("b")), { a: 400, b: 400 }],
    ["a repeat of charts with several replica rows", other(chart, { columns: 1 }), {}],
    [
      "a stack of its own repeat and texts",
      column("side", other(tableTemplate, two), md("a"), md("b")),
      { a: 400, b: 400 },
    ],
  ];
  for (const [neighbour, block, heights] of tallNeighbours)
    for (const [where, wrap, path] of STACKS)
      test(`cuts the rows beside ${neighbour} that is too tall${where}`, () => {
        const result = plan([wrap(inStack(repeat(tableTemplate, two), block))], {
          tables: facts([40, 40]),
          measure: measured({ ...heights, intro: 50 }),
        });
        const cap = capAt(result, `${path}.children[0].replicas[0]`)!;
        // The stack is opened, so the repeat has a slide to itself, under nothing.
        const alone = plan([inStack(repeat(tableTemplate, two), md("blank"))], {
          tables: facts([40, 40]),
        });
        expect(cap).toBeLessThan(40);
        expect(cap).toBe(capAt(alone, "root.children[0].children[0].replicas[0]")!);
        expect(codes(result).length).toBe(1);
      });

  const stack = () => column("side", md("a"), md("b"));
  const wrapped: [string, Raw, Record<string, number>][] = [
    [
      "a switch showing a stack",
      { id: "sw", type: "switch", props: { control: "tabs" }, children: [stack(), md("z")] },
      { a: 400, b: 400 },
    ],
    [
      "a section holding a stack",
      { id: "sec", type: "section", children: [stack()] },
      { a: 400, b: 400 },
    ],
    ["a stack measured as a whole", stack(), { side: 800 }],
    [
      "a stack nested beside a short text",
      column("deep", { ...inStack(md("short"), stack()), id: "inner" }),
      { a: 400, b: 400 },
    ],
  ];
  for (const [neighbour, block, heights] of wrapped)
    test(`cuts the rows beside ${neighbour} that is too tall`, () => {
      const result = plan([inStack(repeat(tableTemplate, two), block)], {
        tables: facts([40, 40]),
        measure: measured(heights),
      });
      const alone = plan([inStack(repeat(tableTemplate, two), md("blank"))], {
        tables: facts([40, 40]),
      });
      const path = "root.children[0].children[0].replicas[0]";
      expect(capAt(alone, path)).toBeLessThan(40);
      expect(capAt(result, path)).toBe(capAt(alone, path)!);
    });

  test("cuts the rows beside a block that only fits without what is above the pair", () => {
    // 416px is under the slide, but not under what the 200px above leave of it.
    const pair = inStack(repeat(tableTemplate, two), column("side", md("a"), md("b")));
    const result = plan([sideBySide(column("outer", md("intro"), pair), md("aside"))], {
      tables: facts([40, 40]),
      measure: measured({ intro: 200, a: 200, b: 200 }),
    });
    const path = "root.children[0].children[0].children[1].children[0].replicas[0]";
    expect(capAt(result, path)).toBeLessThan(40);
  });

  for (const [where, wrap, path] of STACKS)
    test(`lets each repeat of a cell keep the rows it has room for${where}`, () => {
      const many = repeat(tableTemplate, { values: REGIONS.slice(0, 2), columns: 1 });
      const single = other(tableTemplate, one);
      const result = plan([wrap(inStack(many, single))], {
        tables: byRepeat(40, 40),
        measure: measured({ intro: 50 }),
      });
      const first = [0, 1].map((n) => capAt(result, `${path}.children[0].replicas[${n}]`));
      const second = capAt(result, `${path}.children[1].replicas[0]`)!;
      expect(new Set(first).size).toBe(1);
      expect(second).toBeGreaterThan(first[0]! * 2);
      const alone = plan([wrap(inStack(single, md("blank")))], {
        tables: byRepeat(40, 40),
        measure: measured({ intro: 50 }),
      });
      expect(second).toBe(capAt(alone, `${path}.children[0].replicas[0]`)!);
    });

  test("leaves a repeat whole when the cap of another one is what it takes to fit", () => {
    const many = repeat(tableTemplate, { values: REGIONS.slice(0, 2), columns: 1 });
    const result = plan([inStack(many, other(tableTemplate, one))], { tables: byRepeat(40, 6) });
    expect(capAt(result, "root.children[0].children[1].replicas[0]")).toBeUndefined();
    expect(capAt(result, "root.children[0].children[0].replicas[0]")).toBeLessThan(6);
  });

  test("cuts stacked tables down to the fewest rows of each, a grouped one needing one more", () => {
    // `rep` can be cut to 1 entry; `other` is grouped, so its fewest are a heading and a row.
    const pair = column("both", md("pad"), repeat(tableTemplate, one), other(tableTemplate, one));
    const caps = (pad: number) => {
      const result = plan([sideBySide(pair, md("aside"))], {
        tables: (id) => ({
          rows: 40,
          omitted: 0,
          filtered: false,
          headings: id.startsWith("other#") ? [0] : [],
        }),
        measure: measured({ pad }),
      });
      const path = "root.children[0].children[0]";
      return [1, 2].map((n) => capAt(result, `${path}.children[${n}].replicas[0]`));
    };
    let pad = 1;
    while (pad < AREA && caps(pad).join() !== "2,2") pad += ROW_HEIGHT_PX;
    expect(caps(pad)).toEqual([2, 2]);
    expect(caps(pad + ROW_HEIGHT_PX)).toEqual([1, 2]);
  });

  test("changes nothing for tables that fit", () => {
    const result = plan([repeat(tableTemplate, { values: REGIONS.slice(0, 3) })], {
      tables: facts([3, 3, 3]),
    });
    expect(result.replicaRows).toBeUndefined();
    expect(codes(result)).toEqual([]);
  });

  test("leaves a copy that is too tall for another reason as it was", () => {
    const result = plan([repeat(tall(900), { values: REGIONS.slice(0, 3) })]);
    expect(result.replicaRows).toBeUndefined();
    expect(repeatItems(result)[0]!.height).toBe(900);
    expect(codes(result)).toEqual(["slide_block_overflow:rep"]);
  });
});
