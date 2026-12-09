// Plain Node ESM import of the built package (v0.1 done-criterion "読み込み: Node (ESM)").
import assert from "node:assert/strict";
import {
  parseDocument,
  safeParseDocument,
  toJSONSchema,
  insightJsonSchema,
} from "@8sk-tty/distill-schema";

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
