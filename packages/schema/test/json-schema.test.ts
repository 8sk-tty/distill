import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SCHEMA_URL, toJSONSchema } from "../src/index.ts";
import { funnelBlock } from "./helpers.ts";

type JS = Record<string, any>;

/** Find every object-typed subschema that declares the given property names. */
function findObjects(root: JS, props: string[]): JS[] {
  const out: JS[] = [];
  const seen = new Set<object>();
  const walk = (n: unknown) => {
    if (!n || typeof n !== "object" || seen.has(n)) return;
    seen.add(n);
    const o = n as JS;
    if (o.type === "object" && o.properties && props.every((p) => p in o.properties)) out.push(o);
    for (const v of Object.values(o)) walk(v);
  };
  walk(root);
  return out;
}

describe("toJSONSchema", () => {
  const schema = toJSONSchema();

  test("matches the snapshot", () => {
    expect(schema).toMatchSnapshot();
  });

  test("declares draft 2020-12 and the public $id", () => {
    expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(schema.$id).toBe(SCHEMA_URL);
  });

  test("schema/v1.json in the repository is up to date", () => {
    const file = JSON.parse(readFileSync(join(import.meta.dir, "../../../schema/v1.json"), "utf8"));
    expect(file).toEqual(schema);
  });

  test("x-* is allowed exactly on document, block, dataset and column", () => {
    const hasX = (o: JS) => o.additionalProperties === false && o.patternProperties?.["^x-"] !== undefined;
    expect(hasX(schema)).toBe(true);
    const blocks = findObjects(schema, ["id", "type", "layout"]);
    expect(blocks.length).toBeGreaterThanOrEqual(8);
    for (const b of blocks) expect(hasX(b)).toBe(true);
    for (const d of findObjects(schema, ["type", "columns"])) expect(hasX(d)).toBe(true);
    const columns = findObjects(schema, ["key", "label", "type"]);
    expect(columns.length).toBeGreaterThan(0);
    for (const c of columns) expect(hasX(c)).toBe(true);
    for (const f of findObjects(schema, ["bindings"])) expect(f.patternProperties).toBeUndefined();
    for (const l of findObjects(schema, ["colSpan", "narrow"])) expect(l.patternProperties).toBeUndefined();
    for (const m of findObjects(schema, ["title", "timezone"])) expect(m.patternProperties).toBeUndefined();
  });

  test("registered custom blocks appear with their props schema", () => {
    const s = toJSONSchema({ blocks: [funnelBlock] });
    const customs = findObjects(s, ["name", "props"]).filter((o) => o.properties.name.const === "funnel");
    expect(customs).toHaveLength(1);
    expect(customs[0]?.properties.props.properties.steps.type).toBe("array");
  });
});
