// Plain Node ESM import of the built package (v0.1 done-criterion "読み込み: Node (ESM)").
import assert from "node:assert/strict";
import {
  DEFAULT_LIMITS,
  parseDocument,
  safeParseDocument,
  toJSONSchema,
  insightJsonSchema,
} from "@8sk-tty/distill-schema";
import { documentSize } from "@8sk-tty/distill-schema/internal";

const doc = parseDocument({
  version: "1",
  meta: { title: "smoke" },
  root: { id: "root", type: "grid", children: [] },
});
assert.equal(doc.root.status, "ok");
assert.equal(safeParseDocument([]).success, false);
assert.equal(typeof toJSONSchema().$id, "string");
assert.equal(insightJsonSchema().type, "object");
console.log("node ESM import ok");

// Both entries of the built package share the sizes the parser counted: the renderer does not count again.
const counted = parseDocument({
  version: "1",
  meta: { title: "smoke" },
  datasets: { d: { type: "inline", columns: [{ key: "a", type: "number" }], rows: [{ a: 1 }] } },
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "c",
        type: "chart",
        dataset: "d",
        props: { chartType: "line", x: "a", series: [{ field: "a" }] },
      },
    ],
  },
});
counted.root.children = [];
assert.equal(documentSize(counted, DEFAULT_LIMITS).charts, 1);
assert.equal(documentSize({ ...counted }, DEFAULT_LIMITS).charts, 0);

// V8 limits the arguments of one call and the backtracking of a regex, which Bun does not show.
const sized = (datasets, block) => ({
  version: "1",
  meta: { title: "smoke" },
  datasets,
  root: { id: "root", type: "grid", children: block ? [block] : [] },
});
const columns = ["a", "b"].map((key) => ({ key, type: "number" }));
const inline = (rows) => ({ d: { type: "inline", columns, rows } });
const many = 300_000;
const wide = Object.fromEntries(Array.from({ length: many }, (_, i) => [`k${i}`, []]));
const items = [{ label: "l", value: 1, comparisons: Array(many).fill(1) }];
const large = {
  "bad cells": sized(inline(Array.from({ length: 150_000 }, () => ({ a: [], b: [] })))),
  "a wide row": sized(inline([wide])),
  "a long list in a block": sized(undefined, { id: "k", type: "kpi_grid", props: { items } }),
  ...Object.fromEntries(
    ["a", "\u3042"].map((c) => [
      `a huge footnote of ${c}`,
      sized(undefined, {
        id: "m",
        type: "markdown",
        footnote: c.repeat(20_000_000),
        props: { content: "x" },
      }),
    ]),
  ),
};
for (const [name, input] of Object.entries(large))
  for (const strict of [false, true])
    assert.equal(safeParseDocument(input, { strict }).success, true, name);
console.log("node large input ok");
