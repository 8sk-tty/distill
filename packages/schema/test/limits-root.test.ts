// The root block and the envelope around it: an over-long string there never costs the document.
import { describe, expect, test } from "bun:test";
import { safeParseDocument as parse } from "../src/parse.ts";

// oxlint-disable-next-line typescript/no-explicit-any
type Json = any;

const limits = { maxStringLength: 30 };
const LONG = "z".repeat(31);

const md = (id: string) => ({ id, type: "markdown", props: { content: "ok" } });
const doc = (root: Json, extra: Json = {}) => ({
  version: "1",
  meta: { title: "T", generatedAt: "2026-01-01T00:00:00Z" },
  ...extra,
  root: { type: "grid", children: [md("a")], ...root },
});

const brief = (r: Json) =>
  r.diagnostics.map((d: Json) => `${d.severity} ${d.code} ${d.path.join(".")} ${d.blockId ?? "-"}`);

describe("a root id over the limit", () => {
  test("is reported, and the document is still drawn", () => {
    const r = parse(doc({ id: LONG }), { limits }) as Json;
    expect(r.document.root.status).toBe("ok");
    expect(r.document.root.block.id).toBe("root");
    expect(r.document.root.children[0].status).toBe("ok");
    expect(brief(r)).toEqual(["warning string_too_long root.id -"]);
    expect(JSON.stringify(r)).not.toContain(LONG);
  });

  test("gets an id no other block has, wherever that block is", () => {
    const template = { id: "root-3", type: "table", dataset: "d", props: {} };
    const children = [
      md("root"),
      { id: "s", type: "stack", children: [md("root-2")] },
      { id: "r", type: "repeat", dataset: "d", props: { by: "k", template } },
    ];
    const datasets = {
      d: { type: "inline", columns: [{ key: "k", type: "string" }], rows: [{ k: "v" }] },
    };
    const input = doc({ id: LONG, children }, { datasets });
    const r = parse(input, { limits }) as Json;
    expect(r.document.root.block.id).toBe("root-4");
    expect(r.document.root.children.map((c: Json) => c.message)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(r.diagnostics.map((d: Json) => d.code)).toEqual(["string_too_long"]);
    expect(parse(input, { limits })).toEqual(r);
  });

  test("is an error in a strict parse", () => {
    const r = parse(doc({ id: LONG }), { limits, strict: true }) as Json;
    expect(brief(r)).toEqual(["error string_too_long root.id -"]);
  });

  test("does not hide that the root is wrong otherwise", () => {
    const r = parse(doc({ id: LONG, type: "markdown" }), { limits }) as Json;
    expect(r.document.root).toMatchObject({ status: "invalid", reason: "root_not_container" });
    expect(JSON.stringify(r)).not.toContain(LONG);
  });
});

describe("other envelope fields over the limit", () => {
  const fields: [string, Json, Json][] = [
    ["root title", { id: "root", title: LONG }, {}],
    ["root description", { id: "root", description: LONG }, {}],
    ["root source", { id: "root", source: "z".repeat(301) }, {}],
    ["$schema", { id: "root" }, { $schema: LONG }],
    ["minRenderer", { id: "root" }, { minRenderer: `1.0.0-${LONG}` }],
    ["report", { id: "root" }, { report: { header: LONG, footer: LONG } }],
    ["theme", { id: "root" }, { theme: { colorScheme: LONG, palette: [LONG] } }],
    ["meta", { id: "root" }, { meta: { title: "T", generatedAt: LONG, currency: LONG } }],
  ];
  for (const [name, root, extra] of fields)
    test(name, () => {
      const r = parse(doc(root, extra), { limits }) as Json;
      expect(r.success).toBe(true);
      expect(r.document.root.status).toBe("ok");
      expect(r.document.root.children[0].status).toBe("ok");
      expect(JSON.stringify(r)).not.toContain(LONG);
    });
});
