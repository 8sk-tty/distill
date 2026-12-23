// m6.md 3.2: every walker of the block tree treats a `repeat` as one block. It has no children; the
// replicas exist only where they are drawn. Where a walker asks what a block draws, the answer for
// a repeat is its template.
import { defineSchemaBlock, parseDocument } from "@8sk-tty/distill-schema";
import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { computePrintBreaks } from "../src/containers/section-breaks.ts";
import { sectionNumbers } from "../src/containers/section-numbering.ts";
import { switchSequence } from "../src/containers/switch-logic.ts";
import { containsChart } from "../src/containers/stack.tsx";
import { resolveRefs } from "../src/blocks/insight/refs.ts";
import { timeoutDiagnostics } from "../src/renderer/diagnostics.ts";
import { isAsyncBlock } from "../src/renderer/registry-core.ts";
import { replicaPath } from "../src/renderer/replica.tsx";
import { createRegistry } from "../src/renderer/registry.ts";
import { TITLE_LINE_PX, GAP_PX } from "../src/slides/plan/constants.ts";
import { measurable, stateRead } from "../src/slides/deck.tsx";
import { holdsCustom } from "../src/slides/measure.tsx";
import { computedHeight } from "../src/slides/plan/index.ts";
import { cellHeight } from "../src/slides/plan/rows.ts";
import { holdsSection } from "../src/slides/plan/tree.ts";
import { chartTypesIn } from "../src/slides/prepare-chart-colors.tsx";
import { slideSpanOf } from "../src/slides/table-width.ts";
import { tocItems } from "../src/toc/items.ts";
import { harness } from "./data-helpers.ts";
import { section, type Raw } from "./slides-plan-helpers.ts";

const chart: Raw = {
  id: "c",
  type: "chart",
  props: { chartType: "line", x: "month", series: [{ field: "sales" }] },
};
const custom: Raw = { id: "c", type: "custom", name: "n", props: {} };
const repeatOf = (template: Raw, props: Raw = {}): Raw => ({
  id: "rep",
  type: "repeat",
  dataset: "d",
  title: "By region",
  props: { by: "region", template, ...props },
});

const registered = defineSchemaBlock({ name: "n", props: z.unknown() });
const doc = (children: Raw[]) =>
  parseDocument(
    {
      version: "1",
      meta: { title: "Deck" },
      datasets: {
        d: {
          type: "inline",
          columns: [
            { key: "region", label: "Region", type: "string" },
            { key: "month", label: "Month", type: "string" },
            { key: "sales", label: "Sales", type: "number" },
          ],
          rows: [
            { region: "East", month: "m1", sales: 1 },
            { region: "West", month: "m1", sales: 2 },
          ],
        },
      },
      root: { id: "root", type: "grid", children },
    },
    { blocks: [registered] },
  );
const tree = (template: Raw = chart) =>
  doc([section("s1", [repeatOf(template)]), section("s2", [chart])]).root;
const repeatNode = (template: Raw) => {
  const root = doc([repeatOf(template)]).root;
  if (root.status !== "ok") throw new Error("root");
  return root.children[0]!;
};

describe("a repeat is a leaf for the structure walkers", () => {
  test("section numbers", () => {
    expect([...sectionNumbers(tree(), "report", "wide").values()]).toEqual([[1], [2]]);
  });

  test("print breaks", () => {
    const breaks = computePrintBreaks(tree(), "report", {});
    expect([...breaks.keys()].filter((key) => key.includes("rep"))).toEqual([]);
  });

  test("switch candidates", () => {
    const root = doc([repeatOf(chart)]).root;
    if (root.status !== "ok") throw new Error("root");
    expect(switchSequence(root.children, "report", "print")).toEqual([...root.children]);
  });

  test("table of contents", () => {
    const items = tocItems(tree(), {
      mode: "report",
      tier: "wide",
      tocDepth: 3,
      switchState: {},
    });
    expect(items).toHaveLength(2);
  });

  test("insight refs name the repeat, not its template", () => {
    const root = tree();
    const views = resolveRefs({
      root,
      refs: [{ blockId: "rep" }, { blockId: "c" }],
      mode: "report",
      tier: "wide",
      target: "screen",
      switchState: {},
    });
    // The template is no block of the document: its id names nothing.
    expect(views.map((v) => [v.name, v.path !== undefined])).toEqual([
      ["By region", true],
      ["c", false],
    ]);
  });

  test("slide sections and spans", () => {
    const root = doc([repeatOf(chart)]).root;
    expect(holdsSection(root, {})).toBe(false);
    expect(slideSpanOf(root, "c", {})).toBeUndefined();
  });

  test("a repeat does not wait to settle: its replicas do", () => {
    const node = repeatNode(chart);
    if (node.status !== "ok") throw new Error("repeat");
    expect(isAsyncBlock(createRegistry(), node, undefined)).toBe(false);
  });
});

describe("what a repeat draws is its template", () => {
  test("a chart template counts as a chart, a custom one as custom", () => {
    expect(chartTypesIn(repeatNode(chart))).toEqual(["line"]);
    expect(containsChart(repeatNode(chart))).toBe(true);
    expect(holdsCustom(repeatNode(custom))).toBe(true);
    expect(holdsCustom(repeatNode(chart))).toBe(false);
  });

  test("a slide holds room for each row of chart replicas, and does not measure it", () => {
    const single = doc([{ ...chart, dataset: "d" }]).root;
    if (single.status !== "ok") throw new Error("root");
    const one = computedHeight(single.children[0]!, 1000);
    const document = doc([repeatOf(chart, { columns: 1 })]);
    if (document.root.status !== "ok") throw new Error("root");
    const node = document.root.children[0]!;
    const ctx = { datasets: document.datasets, measure: { block: () => 1 } };
    // The repeat's own title over its two replicas, one under the other.
    const height = TITLE_LINE_PX + GAP_PX + one + GAP_PX + one;
    expect(cellHeight(node, 1000, ctx)).toBe(height);
    expect(computedHeight(node, 1000, document.datasets)).toBe(height);
  });

  test("a slide holds the height a custom template asks for, for each replica", () => {
    const document = doc([repeatOf({ ...custom, layout: { minHeight: 400 } }, { columns: 1 })]);
    if (document.root.status !== "ok") throw new Error("root");
    expect(computedHeight(document.root.children[0]!, 1000, document.datasets)).toBe(
      TITLE_LINE_PX + GAP_PX + 400 + GAP_PX + 400,
    );
  });
});

describe("the slide deck", () => {
  test("never measures a repeat that would have to fetch", () => {
    const { datasets } = doc([]);
    const url = { ...datasets, d: { status: "ok", dataset: { type: "url" } } };
    expect(measurable(repeatNode(chart), datasets)).toBe(true);
    expect(measurable(repeatNode(chart), url as unknown as typeof datasets)).toBe(false);
  });

  test("measures over a url dataset whose rows are in, and never over a ref one", () => {
    const { datasets } = doc([]);
    const of = (type: string) =>
      ({ ...datasets, d: { status: "ok", dataset: { type } } }) as unknown as typeof datasets;
    const fetched = new Set(["d"]);
    expect(measurable(repeatNode(chart), of("url"), fetched)).toBe(true);
    expect(measurable(repeatNode(chart), of("url"), new Set(["other"]))).toBe(false);
    expect(measurable(repeatNode(chart), of("ref"), new Set())).toBe(false);
  });

  test("measures again when a replica's state changes", () => {
    const base = { switch: {}, sort: {}, filters: {} };
    const hidden = { ...base, repeat: { rep: { "1": { hiddenSeries: ["sales"] } } } };
    const read = (state: object) =>
      JSON.stringify(stateRead(repeatNode(chart), state as Parameters<typeof stateRead>[1]));
    expect(read(hidden)).not.toBe(read(base));
  });
});

describe("a replica outside the block tree", () => {
  test("its timeout diagnostic names the repeat and the replica", () => {
    const document = doc([repeatOf(chart)]);
    const [d] = timeoutDiagnostics(document, [replicaPath("root.children[0]", 2)]);
    expect(d?.message).toBe('block "rep" did not settle in time');
    expect(d?.path).toEqual(["root", "children", 0, "replicas", 1]);
  });

  test("an export of an inline dataset takes only the replica's rows", async () => {
    const { datasets } = doc([]);
    const h = harness({ datasets });
    const rows = async (value?: string) =>
      (
        await h.store.collectRows("d", {
          cap: 10,
          ...(value ? { replica: { by: "region", value } } : {}),
        })
      ).rows;
    expect(await rows()).toHaveLength(2);
    expect(await rows("West")).toEqual([{ region: "West", month: "m1", sales: 2 }]);
  });
});
