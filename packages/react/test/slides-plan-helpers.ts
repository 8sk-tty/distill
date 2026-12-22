import { defineSchemaBlock, parseDocument, type ParsedDocument } from "@8sk-tty/distill-schema";
import { z } from "zod";
import { planSlides, type PlanInput, type SlidePlan } from "../src/slides/plan/index.ts";

export type Raw = Record<string, unknown>;
type Extra = Raw & { layout?: Raw };

/** A markdown block; in plan tests its height comes from the `heights` map by id. */
export const md = (id: string, extra: Extra = {}, content = id): Raw => ({
  id,
  type: "markdown",
  props: { content },
  ...extra,
});
export const box = (type: string, id: string, children: Raw[], extra: Extra = {}): Raw => ({
  id,
  type,
  children,
  props: {},
  ...extra,
});
export const section = (id: string, children: Raw[], extra: Extra = {}): Raw =>
  box("section", id, children, { title: id, ...extra });
export const grid = (id: string, children: Raw[], extra: Extra = {}): Raw =>
  box("grid", id, children, extra);
export const stack = (
  id: string,
  direction: "vertical" | "horizontal",
  children: Raw[],
  extra: Extra = {},
): Raw => box("stack", id, children, { props: { direction }, ...extra });
export const switchOf = (id: string, children: Raw[], extra: Extra = {}): Raw =>
  box("switch", id, children, { props: { control: "tabs" }, ...extra });
export const pageBreak = (id: string): Raw => ({ id, type: "page_break" });
export const table = (id: string, extra: Extra = {}, props: Raw = {}): Raw => ({
  id,
  type: "table",
  dataset: "d",
  props,
  ...extra,
});
export const kpis = (id: string, count: number, extra: Extra = {}): Raw => ({
  id,
  type: "kpi_grid",
  props: { items: Array.from({ length: count }, (_, i) => ({ label: `k${i}`, value: i })) },
  ...extra,
});

const custom = defineSchemaBlock({ name: "n", props: z.unknown() });

export const parse = (children: Raw[]): ParsedDocument =>
  parseDocument(buildDocument(children), { blocks: [custom] });

const buildDocument = (children: Raw[]) => ({
  version: "1",
  meta: { title: "Deck" },
  datasets: {
    d: { type: "inline", columns: [{ key: "n", type: "number", label: "N" }], rows: [{ n: 1 }] },
  },
  root: { id: "root", type: "grid", children },
});

export interface Options extends Omit<PlanInput, "document" | "measure"> {
  /** Block id → measured height. Blocks not listed use the computed height. */
  heights?: Record<string, number>;
}

export function plan(children: Raw[], options: Options = {}): SlidePlan {
  const { heights, ...rest } = options;
  return planSlides({
    ...rest,
    document: parse(children),
    measure: {
      block: (node) => (node.status === "ok" ? heights?.[node.block.id] : undefined),
    },
  });
}

export const idOf = (node: unknown) => {
  const n = node as { block?: { id: string }; id?: string };
  return n.block?.id ?? n.id;
};

/** Slide → the ids of its items, e.g. [["a", "b"], ["c"]]. */
export const ids = (result: SlidePlan) =>
  result.slides.map((slide) => slide.items.map((item) => idOf(item.node)));
export const parts = (result: SlidePlan) =>
  result.slides.map((slide) => `${slide.part}/${slide.total}`);
export const codes = (result: SlidePlan) => result.diagnostics.map((d) => `${d.code}:${d.blockId}`);
