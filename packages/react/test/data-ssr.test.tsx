// Server render smoke test (no DOM simulation, A2): `useSyncExternalStore` needs a server snapshot,
// and rendering must never start a fetch.
import { expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { DataProvider, useDataset } from "../src/data/index.tsx";
import { fakeResolver, inlineEntry, refEntry } from "./data-helpers.ts";

function Probe({
  datasetKey,
  purpose = "screen" as const,
}: {
  datasetKey: string;
  purpose?: "screen" | "print";
}) {
  const state = useDataset({
    blockId: "b",
    datasetKey,
    purpose,
    maxRows: 2,
    sort: [{ field: "n", dir: "desc" }],
    filters: [],
    setSort: () => {},
  });
  if (!state) return <i>none</i>;
  if (state.kind === "ref") return <i>{`ref:${state.status}:${state.total}`}</i>;
  return <i>{`${state.kind}:${state.status}:${state.rows.map((r) => r.n).join(",")}`}</i>;
}

test("renders inline, print and ref datasets on the server without fetching", () => {
  const fake = fakeResolver();
  const options = {
    datasets: {
      t: inlineEntry([
        { id: "a", n: 1 },
        { id: "b", n: 3 },
        { id: "c", n: 2 },
      ]),
      r: refEntry("orders"),
    },
    resolvers: { orders: fake.resolver },
    onResolverError: () => {},
    report: () => {},
  };
  const html = renderToString(
    <DataProvider options={options}>
      <Probe datasetKey="t" />
      <Probe datasetKey="t" purpose="print" />
      <Probe datasetKey="r" />
      <Probe datasetKey="nope" />
    </DataProvider>,
  );
  expect(html).toContain("inline:ready:3,2,1");
  expect(html).toContain("print:ready:3,2");
  expect(html).toContain("ref:loading:undefined");
  expect(html).toContain("none");
  expect(fake.calls.length).toBe(0);
});

test("useDataset without a provider or without a request is undefined, never a throw", () => {
  function Bare() {
    return <i>{String(useDataset(undefined))}</i>;
  }
  function NoProvider() {
    return (
      <i>
        {String(
          useDataset({
            blockId: "b",
            datasetKey: "t",
            purpose: "screen",
            maxRows: 1,
            sort: [],
            filters: [],
            setSort: () => {},
          }),
        )}
      </i>
    );
  }
  expect(renderToString(<Bare />)).toContain("undefined");
  expect(renderToString(<NoProvider />)).toContain("undefined");
});
