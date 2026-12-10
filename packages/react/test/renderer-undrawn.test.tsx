// stack / section / page_break are known kinds that this version does not draw yet.
// Each shows the unsupported fallback, asks for no data and is reported once per kind.
import { describe, expect, spyOn, test } from "bun:test";
import { safeParseDocument, type ParsedDocument } from "@8sk-tty/distill-schema";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { z } from "zod";
import * as dataLayer from "../src/data/index.tsx";
import {
  analyzeCapabilities,
  createReporter,
  nodeFallback,
  planStaticEmit,
} from "../src/renderer/diagnostics.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import { defineBlock } from "../src/renderer/registry-core.ts";
import { PENDING_BLOCKS, UndrawnStub } from "../src/renderer/registry-pending.ts";
import type { BlockDefinition } from "../src/types.ts";
import { VERSION } from "../src/version.ts";

const table = (id: string) => ({ id, type: "table", dataset: "orders" });
const pageBreak = (id: string) => ({ id, type: "page_break" });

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
      {
        id: "section-2",
        type: "section",
        title: "C",
        children: [
          table("table-3"),
          // would be reported as unsupported_control if the walk went in here
          {
            id: "switch-inside",
            type: "switch",
            props: { control: "segmented" },
            children: [{ id: "md-1", type: "markdown", title: "x", props: { content: "x" } }],
          },
        ],
      },
      pageBreak("break-2"),
      { id: "after", type: "markdown", props: { content: "still here" } },
    ],
  },
};

function parse(input: unknown, blocks: BlockDefinition[] = []): ParsedDocument {
  const result = safeParseDocument(input, { rendererVersion: VERSION, blocks });
  if (!result.success) throw new Error(JSON.stringify(result.diagnostics));
  return result.document;
}

function rootChildren(document: ParsedDocument) {
  if (document.root.status !== "ok") throw new Error("root is not ok");
  return document.root.children;
}

describe("nodeFallback", () => {
  test.each(["stack-1", "section-1", "break-1"])("%s is unsupported", (id) => {
    const document = parse(raw);
    const node = rootChildren(document).find((n) => n.status === "ok" && n.block.id === id);
    expect(node).toBeDefined();
    expect(nodeFallback(document, node!, new Map())).toEqual({ kind: "unsupported" });
  });
});

describe("capability diagnostics", () => {
  test("one per kind, at its first occurrence; nothing below an undrawn block is reported", () => {
    const { diagnostics } = analyzeCapabilities(parse(raw), "dashboard", new Set());
    expect(diagnostics.map((d) => [d.code, d.blockId])).toEqual([
      ["unsupported_block", "stack-1"],
      ["unsupported_block", "section-1"],
      ["unsupported_block", "break-1"],
    ]);
    expect(diagnostics.every((d) => d.severity === "warning")).toBe(true);
  });

  test("a kind that only appears under an undrawn block is not reported", () => {
    const document = parse({ ...raw, root: { ...raw.root, children: [raw.root.children[0]] } });
    const { diagnostics } = analyzeCapabilities(document, "dashboard", new Set());
    expect(diagnostics.map((d) => d.blockId)).toEqual(["stack-1"]);
  });

  test("once a kind's stub is replaced, its children are walked like any other node", () => {
    const stack = raw.root.children[0]!;
    const segmented = {
      id: "switch-inside",
      type: "switch",
      props: { control: "segmented" },
      children: [{ id: "md-1", type: "markdown", title: "x", props: { content: "x" } }],
    };
    const children = [{ ...stack, children: [segmented] }];
    const document = parse({ ...raw, root: { ...raw.root, children } });
    const reported = () =>
      analyzeCapabilities(document, "dashboard", new Set()).diagnostics.map((d) => [
        d.code,
        d.blockId,
      ]);

    expect(reported()).toEqual([["unsupported_block", "stack-1"]]);
    PENDING_BLOCKS.stack = () => null; // what drawing the kind does
    try {
      expect(reported()).toEqual([["unsupported_control", "switch-inside"]]);
    } finally {
      PENDING_BLOCKS.stack = UndrawnStub;
    }
  });

  test("a block hidden for the mode is not reported", () => {
    const hidden = { ...pageBreak("break-hidden"), visibility: ["report"] };
    const document = parse({ ...raw, root: { ...raw.root, children: [hidden] } });
    expect(analyzeCapabilities(document, "dashboard", new Set()).diagnostics).toEqual([]);
    expect(analyzeCapabilities(document, "report", new Set()).diagnostics).toHaveLength(1);
  });

  test("the screen and the print copy send one per kind, though a different node comes first", () => {
    const stack = (id: string) => ({
      id,
      type: "stack",
      children: [{ id: `${id}-md`, type: "markdown", props: { content: "x" } }],
    });
    const children = [{ ...stack("report-only"), visibility: ["report"] }, stack("everywhere")];
    const result = safeParseDocument(
      { ...raw, root: { ...raw.root, children } },
      { rendererVersion: VERSION },
    );
    if (!result.success) throw new Error(JSON.stringify(result.diagnostics));
    const capability = (mode: "dashboard" | "report") =>
      analyzeCapabilities(result.document, mode, new Set()).diagnostics;

    const sent: { code: string; blockId?: string }[] = [];
    const reporter = createReporter((d) => sent.push(d));
    // the screen: one static event, each of its diagnostics marked as sent
    const { event } = planStaticEmit(undefined, result, capability("dashboard"), 1, "dashboard");
    if (event?.kind !== "diagnostics") throw new Error("no static event");
    for (const d of event.diagnostics) {
      sent.push(d);
      reporter.mark(d);
    }
    // the print copy: the report-mode list through report()
    for (const d of capability("report")) reporter.report(d);

    expect(sent.map((d) => [d.code, d.blockId])).toEqual([["unsupported_block", "report-only"]]);
  });
});

describe("rendering", () => {
  test("a fallback per undrawn block; none reaches the data layer", () => {
    const useDataset = spyOn(dataLayer, "useDataset");
    let resolverCalls = 0;
    const orders = async () => {
      resolverCalls++;
      return { rows: [], total: 0 };
    };
    try {
      const out = renderToStaticMarkup(
        createElement(DistillRenderer, { document: raw, resolvers: { orders } }),
      );
      expect(out.match(/data-fallback="unsupported"/g)).toHaveLength(5);
      expect(out).toContain("still here");
      for (const id of ["table-1", "table-2", "table-3", "section-in-stack", "md-1"])
        expect(out).not.toContain(`data-distill-block="${id}"`);
      // only the root grid and the markdown block go through the data frame
      expect(useDataset).toHaveBeenCalledTimes(2);
      expect(resolverCalls).toBe(0);
    } finally {
      useDataset.mockRestore();
    }
  });

  test("without a resolver nothing is reported as missing one", () => {
    const out = renderToStaticMarkup(createElement(DistillRenderer, { document: raw }));
    expect(out).not.toContain("missing-resolver");
  });
});

// The parser turns a name that is not in `blocks` into an invalid node, so these documents are
// parsed with the names registered and then analyzed with a registry that lacks them.
describe("unregistered custom blocks", () => {
  const blocks = ["funnel", "gauge", "ok"].map((name) =>
    defineBlock({ name, props: z.strictObject({}), component: () => null }),
  );
  const custom = (id: string, name: string) => ({ id, type: "custom", name, props: {} });
  const reportOnly = (block: object) => ({ ...block, visibility: ["report"] });
  const withChildren = (...children: object[]) => ({ ...raw, root: { ...raw.root, children } });
  const summary = (diagnostics: { code: string; path: unknown; blockId?: string }[]) =>
    diagnostics.map((d) => [d.code, d.path, d.blockId]);

  test("one warning per name, at the `name` of its first node", () => {
    const document = parse(withChildren(custom("a", "funnel"), custom("b", "funnel")), blocks);
    const { diagnostics } = analyzeCapabilities(document, "dashboard", new Set());
    expect(summary(diagnostics)).toEqual([
      ["unsupported_block", ["root", "children", 0, "name"], "a"],
    ]);
    expect(diagnostics[0]?.severity).toBe("warning");
    expect(diagnostics[0]?.message).toContain('"funnel"');
  });

  test("a registered name is not reported", () => {
    const document = parse(withChildren(custom("a", "funnel")), blocks);
    expect(analyzeCapabilities(document, "dashboard", new Set(["funnel"])).diagnostics).toEqual([]);
  });

  test("each unregistered name is reported, apart from the kinds not drawn yet", () => {
    const document = parse(
      withChildren(custom("a", "funnel"), custom("b", "gauge"), pageBreak("c"), custom("d", "ok")),
      blocks,
    );
    const { diagnostics } = analyzeCapabilities(document, "dashboard", new Set(["ok"]));
    expect(diagnostics.map((d) => d.blockId)).toEqual(["a", "b", "c"]);
  });

  test("the screen and the print copy send one per name, naming the first node even if hidden", () => {
    const result = safeParseDocument(
      withChildren(reportOnly(custom("report-only", "funnel")), custom("everywhere", "funnel")),
      { rendererVersion: VERSION, blocks },
    );
    if (!result.success) throw new Error(JSON.stringify(result.diagnostics));
    const capability = (mode: "dashboard" | "report") =>
      analyzeCapabilities(result.document, mode, new Set()).diagnostics;

    const sent: { code: string; path: unknown; blockId?: string }[] = [];
    const reporter = createReporter((d) => sent.push(d));
    const { event } = planStaticEmit(undefined, result, capability("dashboard"), 1, "dashboard");
    if (event?.kind !== "diagnostics") throw new Error("no static event");
    for (const d of event.diagnostics) {
      sent.push(d);
      reporter.mark(d);
    }
    for (const d of capability("report")) reporter.report(d);

    expect(summary(sent)).toEqual([
      ["unsupported_block", ["root", "children", 0, "name"], "report-only"],
    ]);
  });
});
