// The planner reserves the toolbar height only for a table that draws the CSV button (m4.md 3.1).
import { describe, expect, test } from "bun:test";
import { parseDocument, type ParsedDocument } from "@8sk-tty/distill-schema";
import { renderToString } from "react-dom/server";
import { DataProvider } from "../src/data/index.tsx";
import type { RenderContextValue } from "../src/internal/contracts.ts";
import { RenderContext } from "../src/renderer/context.ts";
import type { RendererInternals } from "../src/renderer/internals.ts";
import type { TableFacts } from "../src/slides/plan/index.ts";
import { useSlideTables } from "../src/slides/use-tables.ts";

const parsed = (props: object): ParsedDocument => {
  return parseDocument({
    version: "1",
    meta: { title: "t" },
    datasets: {
      ds: {
        type: "inline",
        columns: [
          { key: "name", label: "Name", type: "string" },
          { key: "m1", label: "M1", type: "number" },
          { key: "m2", label: "M2", type: "number" },
        ],
        rows: [{ name: "a", m1: 1, m2: 2 }],
      },
    },
    root: {
      id: "g",
      type: "grid",
      children: [{ id: "t", type: "table", dataset: "ds", props }],
    },
  });
};

/** The facts the planner gets for the table, with CSV export turned on. */
function factsOf(props: object): TableFacts | undefined {
  const document = parsed(props);
  const ctx = {
    document,
    state: { switch: {}, sort: {} },
    csvExport: true,
    report: () => {},
  } as unknown as RenderContextValue;
  const internals = {
    dataPurpose: "screen",
    resolverKeys: new Set(),
    cursorResolverKeys: new Set(),
  } as unknown as RendererInternals;
  let found: TableFacts | undefined;
  const Probe = () => {
    found = useSlideTables(ctx, internals, ctx.document.root).facts.get("t");
    return null;
  };
  renderToString(
    <RenderContext.Provider value={ctx}>
      <DataProvider
        options={{
          datasets: document.datasets,
          resolvers: {},
          onResolverError: () => {},
          report: () => {},
        }}
      >
        <Probe />
      </DataProvider>
    </RenderContext.Provider>,
  );
  return found;
}

const sparklines = [{ key: "trend", columns: ["m1", "m2"] }];

describe("useSlideTables: the CSV toolbar", () => {
  test("a table with data columns has one", () => {
    expect(factsOf({ columns: ["name", "trend"], sparklines })?.toolbar).toBe(true);
  });

  test("a table showing only sparklines has none", () => {
    expect(factsOf({ columns: ["trend"], sparklines })?.toolbar).toBe(false);
  });
});
