// The planner's work on large cells: it must not grow with the square of their blocks or replicas.
// The work is counted through what the planner calls or reads, not timed.
import { describe, expect, test } from "bun:test";
import { parseDocument, type ParsedDocument } from "@8sk-tty/distill-schema";
import { planSlides } from "../src/slides/plan/index.ts";
import { md, stack, type Raw } from "./slides-plan-helpers.ts";

const names = Array.from({ length: 100 }, (_, i) => `v${i}`);

const parse = (children: Raw[]): ParsedDocument =>
  parseDocument({
    version: "1",
    meta: { title: "Deck" },
    datasets: {
      d: {
        type: "inline",
        columns: [{ key: "name", type: "string", label: "Name" }],
        rows: names.map((name) => ({ name })),
      },
    },
    root: { id: "root", type: "grid", children },
  });

/** A cell too high for a slide that is not divided: it stands beside another. */
const beside = (blocks: Raw[]): Raw[] => [
  stack("h", "horizontal", [stack("s", "vertical", blocks), md("side")]),
];

const repeat = (id: string, props: Raw = {}, extra: Raw = {}): Raw => ({
  id,
  type: "repeat",
  dataset: "d",
  props: { by: "name", max: 100, template: { id: "t", type: "table", props: {} }, ...props },
  ...extra,
});

const tables = () => ({ rows: 20, omitted: 0, filtered: false });

describe("large cells", () => {
  test("a cell with many blocks and no replica table is not probed block by block", () => {
    const count = 300;
    const blocks = Array.from({ length: count }, (_, i) => md(`m${i}`));
    let measured = 0;
    const plan = planSlides({
      document: parse(beside(blocks)),
      measure: { block: () => void measured++ },
    });
    expect(plan.slides.length).toBeGreaterThan(0);
    expect(measured).toBeLessThan(count * 100);
  }, 60_000);

  test.each([
    // The blocks alone are too high: no number of rows helps.
    ["too high without the tables", 300, 100],
    // The blocks leave room for a few rows: the cell is high only because of the tables.
    ["high only because of the tables", 300, 1],
  ])(
    "a cell with many blocks and a repeat is not probed block by block: %s",
    (_, count, height) => {
      const blocks = Array.from({ length: count }, (_, i) => md(`m${i}`));
      let measured = 0;
      const plan = planSlides({
        document: parse(
          beside([
            stack("many", "vertical", blocks, { props: { direction: "vertical", gap: "none" } }),
            repeat("r", { max: 4 }),
          ]),
        ),
        tables,
        measure: {
          block: (node) => {
            measured++;
            return node.status === "ok" && node.block.id?.startsWith("m") ? height : undefined;
          },
        },
      });
      expect(plan.slides.length).toBeGreaterThan(0);
      expect(measured).toBeLessThan(count * 100);
    },
    60_000,
  );

  test("the replicas of a repeat are made once, not once per probe", () => {
    const repeats = Array.from({ length: 5 }, (_, i) => repeat(`r${i}`));
    let formatted = 0;
    planSlides({
      document: parse(beside(repeats)),
      tables,
      formatCell: (value) => {
        formatted++;
        return String(value);
      },
    });
    // 5 repeats of 100 replicas.
    expect(formatted).toBeLessThan(500 * 4);
  }, 60_000);

  test("the description of a repeat is not measured again on every probe", () => {
    const document = parse([repeat("r", { columns: 1 }, { description: "word ".repeat(2_000) })]);
    const root = document.root;
    const node = root.status === "ok" ? root.children[0] : undefined;
    if (node?.status !== "ok") throw new Error("no repeat");
    const text = node.block.description;
    let reads = 0;
    Object.defineProperty(node.block, "description", { get: () => (reads++, text) });
    planSlides({ document, tables: () => ({ rows: 200, omitted: 0, filtered: false }) });
    expect(reads).toBeLessThan(50);
  }, 60_000);
});
