import { describe, expect, test } from "bun:test";
import { safeParseDocument, type OkBlockNode } from "@8sk-tty/distill-schema";
import { z } from "zod";
import type { BlockRegistry } from "../src/internal/contracts.ts";
import { VIRTUALIZE_ABOVE_ROWS } from "../src/internal/constants.ts";
import { createRegistry } from "../src/renderer/registry.ts";
import { buildCustomMap, defineBlock, isAsyncBlock } from "../src/renderer/registry-core.ts";
import type { DatasetState } from "../src/types.ts";

const Dummy = () => null;
const funnel = defineBlock({
  name: "funnel",
  props: z.strictObject({ steps: z.array(z.string()) }),
  component: Dummy,
});
const slow = defineBlock({
  name: "slow",
  props: z.strictObject({}),
  component: Dummy,
  async: true,
});

describe("defineBlock", () => {
  test("keeps name / props / component; async defaults to false", () => {
    expect(funnel.name).toBe("funnel");
    expect(funnel.component).toBe(Dummy);
    expect(funnel.async).toBe(false);
    expect(slow.async).toBe(true);
  });
});

describe("custom block map", () => {
  test("a duplicate name throws", () => {
    expect(() =>
      buildCustomMap([
        funnel,
        defineBlock({ name: "funnel", props: z.unknown(), component: Dummy }),
      ]),
    ).toThrow(/funnel/);
  });
  test("distinct names are kept by name", () => {
    expect([...buildCustomMap([funnel, slow]).keys()]).toEqual(["funnel", "slow"]);
  });
});

describe("props are validated through the schema `blocks` argument", () => {
  const doc = (props: unknown) => ({
    version: "1",
    meta: { title: "t" },
    root: {
      id: "root",
      type: "grid",
      children: [{ id: "f", type: "custom", name: "funnel", props }],
    },
  });
  test("valid props → ok node", () => {
    const r = safeParseDocument(doc({ steps: ["a"] }), { blocks: [funnel] });
    expect(
      r.success && r.document.root.status === "ok" && r.document.root.children[0]!.status,
    ).toBe("ok");
  });
  test("invalid props → invalid node, document survives", () => {
    const r = safeParseDocument(doc({ steps: 3 }), { blocks: [funnel] });
    expect(
      r.success && r.document.root.status === "ok" && r.document.root.children[0]!.status,
    ).toBe("invalid");
  });
  test("an unregistered name → invalid node", () => {
    const r = safeParseDocument(doc({ steps: ["a"] }), { blocks: [] });
    expect(
      r.success && r.document.root.status === "ok" && r.document.root.children[0]!.status,
    ).toBe("invalid");
  });
});

describe("the real registry: when a table settles itself", () => {
  const table = createRegistry([]).leaves.table;
  const tableNode = {
    status: "ok",
    path: "root",
    block: { id: "t", type: "table" },
    children: [],
  } as unknown as OkBlockNode;
  const inline = (rows: number) =>
    ({
      kind: "inline",
      status: "ready",
      rows: Array.from({ length: rows }, () => ({})),
      total: rows,
    }) as unknown as DatasetState;
  const isAsync = (data: DatasetState | undefined) =>
    typeof table.async === "function" ? table.async(tableNode, data) : table.async;

  test("ref and print tables report themselves", () => {
    expect(isAsync({ kind: "ref" } as DatasetState)).toBe(true);
    expect(isAsync({ kind: "print" } as DatasetState)).toBe(true);
  });
  test("a small inline table (no virtualiser, nothing to wait for) is settled by the frame: unchanged", () => {
    expect(isAsync(inline(1))).toBe(false);
    expect(isAsync(inline(VIRTUALIZE_ABOVE_ROWS))).toBe(false);
  });
  test("a virtualised inline table can wait for the host scroll element, so it must hold readiness itself", () => {
    expect(isAsync(inline(VIRTUALIZE_ABOVE_ROWS + 1))).toBe(true);
  });
  test("no data: settled by the frame", () => {
    expect(isAsync(undefined)).toBe(false);
  });
});

describe("isAsyncBlock", () => {
  const registry = {
    leaves: {
      kpi_grid: { component: Dummy, async: false },
      chart: { component: Dummy, async: true },
      table: {
        component: Dummy,
        async: (_n: OkBlockNode, d: DatasetState | undefined) =>
          d?.kind === "ref" || d?.kind === "print",
      },
      insight: { component: Dummy, async: false },
      markdown: { component: Dummy, async: false },
    },
    containers: { grid: Dummy, switch: Dummy },
    custom: buildCustomMap([funnel, slow]),
  } as unknown as BlockRegistry;
  const node = (block: object) =>
    ({ status: "ok", path: "root", block, children: [] }) as unknown as OkBlockNode;
  test("built-ins follow the registry (static or by data)", () => {
    expect(isAsyncBlock(registry, node({ id: "c", type: "chart" }), undefined)).toBe(true);
    expect(isAsyncBlock(registry, node({ id: "k", type: "kpi_grid" }), undefined)).toBe(false);
    expect(
      isAsyncBlock(registry, node({ id: "t", type: "table" }), { kind: "ref" } as DatasetState),
    ).toBe(true);
    expect(
      isAsyncBlock(registry, node({ id: "t", type: "table" }), { kind: "inline" } as DatasetState),
    ).toBe(false);
  });
  test("containers are never async", () => {
    expect(isAsyncBlock(registry, node({ id: "g", type: "grid" }), undefined)).toBe(false);
  });
  test("a custom block is async when it was registered as async", () => {
    expect(isAsyncBlock(registry, node({ id: "s", type: "custom", name: "slow" }), undefined)).toBe(
      true,
    );
    expect(
      isAsyncBlock(registry, node({ id: "f", type: "custom", name: "funnel" }), undefined),
    ).toBe(false);
    expect(
      isAsyncBlock(registry, node({ id: "x", type: "custom", name: "missing" }), undefined),
    ).toBe(false);
  });
});
