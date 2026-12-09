// Node ESM consumer (T2.8): server-side functions come from the schema package only.
import { parseDocument, toJSONSchema } from "@8sk-tty/distill-schema";

const doc = parseDocument({
  version: "1",
  meta: { title: "node" },
  root: { id: "root", type: "grid", children: [] },
});
if (doc.root.status !== "ok" || typeof toJSONSchema().$id !== "string")
  throw new Error("node consumer failed");
console.log("node consumer ok");
