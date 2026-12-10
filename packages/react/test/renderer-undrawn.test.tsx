// page_break is a known kind that this version does not draw yet: it shows the unsupported
// fallback, asks for no data and is reported once per kind. stack and section are drawn.
import { describe, expect, spyOn, test } from "bun:test";
import { safeParseDocument, type ParsedDocument } from "@8sk-tty/distill-schema";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as dataLayer from "../src/data/index.tsx";
import {
  analyzeCapabilities,
  createReporter,
  nodeFallback,
  planStaticEmit,
} from "../src/renderer/diagnostics.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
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

function parse(input: unknown): ParsedDocument {
  const result = safeParseDocument(input, { rendererVersion: VERSION });
  if (!result.success) throw new Error(JSON.stringify(result.diagnostics));
  return result.document;
}

function rootChildren(document: ParsedDocument) {
  if (document.root.status !== "ok") throw new Error("root is not ok");
  return document.root.children;
}

describe("nodeFallback", () => {
  const fallbackOf = (id: string) => {
    const document = parse(raw);
    const node = rootChildren(document).find((n) => n.status === "ok" && n.block.id === id);
    expect(node).toBeDefined();
    return nodeFallback(document, node!, new Map());
  };

  test("page_break is unsupported", () => {
    expect(fallbackOf("break-1")).toEqual({ kind: "unsupported" });
  });

  test.each(["stack-1", "section-1"])("%s is drawn", (id) => {
    expect(fallbackOf(id)).toBeUndefined();
  });
});

describe("capability diagnostics", () => {
  const reported = (input: unknown) =>
    analyzeCapabilities(parse(input), "dashboard", new Set()).diagnostics.map((d) => [
      d.code,
      d.blockId,
    ]);

  test("no unsupported_block for stack or section; what is inside them is checked", () => {
    expect(reported(raw)).toEqual([
      ["unsupported_block", "break-in-section"],
      ["unsupported_control", "switch-inside"],
    ]);
  });

  test.each(["stack", "section"])("the children of a %s get capability diagnostics", (type) => {
    const segmented = {
      id: "switch-inside",
      type: "switch",
      props: { control: "segmented" },
      children: [{ id: "md-1", type: "markdown", title: "x", props: { content: "x" } }],
    };
    const children = [{ id: "box", type, title: "T", children: [segmented] }];
    expect(reported({ ...raw, root: { ...raw.root, children } })).toEqual([
      ["unsupported_control", "switch-inside"],
    ]);
  });

  test("a block hidden for the mode is not reported", () => {
    const hidden = { ...pageBreak("break-hidden"), visibility: ["report"] };
    const document = parse({ ...raw, root: { ...raw.root, children: [hidden] } });
    expect(analyzeCapabilities(document, "dashboard", new Set()).diagnostics).toEqual([]);
    expect(analyzeCapabilities(document, "report", new Set()).diagnostics).toHaveLength(1);
  });

  test("the screen and the print copy send one per kind, though a different node comes first", () => {
    const children = [
      { ...pageBreak("report-only"), visibility: ["report"] },
      pageBreak("everywhere"),
    ];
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
  test("a fallback per page break; stack and section draw their children", () => {
    const useDataset = spyOn(dataLayer, "useDataset");
    try {
      const orders = async () => ({ rows: [], total: 0 });
      const out = renderToStaticMarkup(
        createElement(DistillRenderer, { document: raw, resolvers: { orders } }),
      );
      expect(out.match(/data-fallback="unsupported"/g)).toHaveLength(3);
      expect(out).toContain("still here");
      for (const id of ["table-1", "table-2", "table-3", "section-in-stack", "md-1"])
        expect(out).toContain(`data-distill-block="${id}"`);
      // every block but the 3 page breaks goes through the data frame
      expect(useDataset).toHaveBeenCalledTimes(12);
    } finally {
      useDataset.mockRestore();
    }
  });
});
