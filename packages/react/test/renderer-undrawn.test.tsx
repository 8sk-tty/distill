// Every block kind of the schema is drawn: none shows the unsupported fallback or is reported as
// unsupported, and what is inside a container is still checked.
import { describe, expect, spyOn, test } from "bun:test";
import { safeParseDocument, type ParsedDocument } from "@8sk-tty/distill-schema";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as dataLayer from "../src/data/index.tsx";
import { analyzeCapabilities, nodeFallback } from "../src/renderer/diagnostics.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import { isUndrawnType } from "../src/renderer/registry-pending.ts";
import { VERSION } from "../src/version.ts";

const table = (id: string) => ({ id, type: "table", dataset: "orders" });
const pageBreak = (id: string) => ({ id, type: "page_break" });
const segmented = {
  id: "switch-inside",
  type: "switch",
  props: { control: "segmented" },
  children: [{ id: "md-1", type: "markdown", title: "x", props: { content: "x" } }],
};

const raw = {
  version: "1",
  meta: { title: "t" },
  datasets: {
    orders: { type: "ref", sourceKey: "orders", columns: [{ key: "id", type: "string" }] },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "stack-1",
        type: "stack",
        children: [
          {
            id: "section-in-stack",
            type: "section",
            title: "A",
            children: [table("table-1"), pageBreak("break-in-section")],
          },
        ],
      },
      {
        id: "section-1",
        type: "section",
        title: "B",
        children: [{ id: "stack-in-section", type: "stack", children: [table("table-2")] }],
      },
      pageBreak("break-1"),
      { id: "section-2", type: "section", title: "C", children: [table("table-3"), segmented] },
      pageBreak("break-2"),
      { id: "after", type: "markdown", props: { content: "still here" } },
    ],
  },
};

function parse(input: unknown): ParsedDocument {
  const result = safeParseDocument(input, { rendererVersion: VERSION });
  if (!result.success) throw new Error(JSON.stringify(result.diagnostics));
  return result.document;
}

test.each(["stack", "section", "page_break"])("%s is drawn", (type) => {
  expect(isUndrawnType(type)).toBe(false);
});

test.each(["stack-1", "section-1", "break-1"])("%s has no fallback", (id) => {
  const document = parse(raw);
  if (document.root.status !== "ok") throw new Error("root is not ok");
  const node = document.root.children.find((n) => n.status === "ok" && n.block.id === id);
  expect(node).toBeDefined();
  expect(nodeFallback(document, node!, new Map())).toBeUndefined();
});

describe("capability diagnostics", () => {
  const reported = (input: unknown) =>
    analyzeCapabilities(parse(input), "dashboard", new Set()).diagnostics.map((d) => [
      d.code,
      d.blockId,
    ]);

  test("no unsupported_block; what is inside the containers is checked", () => {
    expect(reported(raw)).toEqual([["unsupported_control", "switch-inside"]]);
  });

  test.each(["stack", "section"])("the children of a %s get capability diagnostics", (type) => {
    const children = [{ id: "box", type, title: "T", children: [segmented] }];
    expect(reported({ ...raw, root: { ...raw.root, children } })).toEqual([
      ["unsupported_control", "switch-inside"],
    ]);
  });

  test("a block hidden for the mode is not reported", () => {
    const children = [{ ...segmented, visibility: ["report"] }];
    expect(reported({ ...raw, root: { ...raw.root, children } })).toEqual([]);
  });
});

describe("rendering", () => {
  test("a dashboard draws every block except the page breaks, with no fallback", () => {
    const useDataset = spyOn(dataLayer, "useDataset");
    try {
      const orders = async () => ({ rows: [], total: 0 });
      const out = renderToStaticMarkup(
        createElement(DistillRenderer, { document: raw, resolvers: { orders } }),
      );
      expect(out).not.toContain("data-fallback");
      expect(out).not.toContain('data-distill-block="break-');
      expect(out).toContain("still here");
      for (const id of ["table-1", "table-2", "table-3", "section-in-stack", "md-1"])
        expect(out).toContain(`data-distill-block="${id}"`);
      // every block goes through the data frame; the 3 page breaks are never mounted
      expect(useDataset).toHaveBeenCalledTimes(12);
    } finally {
      useDataset.mockRestore();
    }
  });
});
