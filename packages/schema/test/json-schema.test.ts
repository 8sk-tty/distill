import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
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

  test("the copy shipped in the package (packages/schema/v1.json) has the same bytes as schema/v1.json", () => {
    // `build` copies it and `generate:json-schema` writes both; the tarball ships the package copy ("./v1.json").
    const repoCopy = readFileSync(join(import.meta.dir, "../../../schema/v1.json"));
    const packageCopy = readFileSync(join(import.meta.dir, "../v1.json"));
    expect(Buffer.compare(packageCopy, repoCopy)).toBe(0);
    const manifest = JSON.parse(readFileSync(join(import.meta.dir, "../package.json"), "utf8")) as {
      files: string[];
      exports: Record<string, unknown>;
    };
    expect(manifest.files).toContain("v1.json");
    expect(manifest.exports["./v1.json"]).toBe("./v1.json");
  });

  test("every version in schema/ ships: copied, in files, and exported under ./schema/", () => {
    const repo = join(import.meta.dir, "../../../schema");
    const versions = readdirSync(repo).filter((name) => name.endsWith(".json"));
    expect(versions).toEqual(expect.arrayContaining(["v1.json", "v1.0.0.json"]));
    const manifest = JSON.parse(readFileSync(join(import.meta.dir, "../package.json"), "utf8")) as {
      files: string[];
      exports: Record<string, unknown>;
    };
    for (const name of versions) {
      const packageCopy = readFileSync(join(import.meta.dir, "..", name));
      expect(Buffer.compare(packageCopy, readFileSync(join(repo, name)))).toBe(0);
      expect(manifest.files).toContain(name);
      expect(manifest.exports[`./schema/${name}`]).toBe(`./${name}`);
    }
  });

  test("x-* is allowed exactly on document, block, dataset and column", () => {
    const hasX = (o: JS) =>
      o.additionalProperties === false && o.patternProperties?.["^x-"] !== undefined;
    expect(hasX(schema)).toBe(true);
    const blocks = findObjects(schema, ["id", "type", "layout"]);
    expect(blocks.length).toBeGreaterThanOrEqual(8);
    for (const b of blocks) expect(hasX(b)).toBe(true);
    for (const d of findObjects(schema, ["type", "columns"])) expect(hasX(d)).toBe(true);
    const columns = findObjects(schema, ["key", "label", "type"]);
    expect(columns.length).toBeGreaterThan(0);
    for (const c of columns) expect(hasX(c)).toBe(true);
    for (const f of findObjects(schema, ["bindings"])) expect(f.patternProperties).toBeUndefined();
    for (const l of findObjects(schema, ["colSpan", "narrow"]))
      expect(l.patternProperties).toBeUndefined();
    for (const m of findObjects(schema, ["title", "timezone"]))
      expect(m.patternProperties).toBeUndefined();
  });

  test("registered custom blocks appear with their props schema", () => {
    const s = toJSONSchema({ blocks: [funnelBlock] });
    const customs = findObjects(s, ["name", "props"]).filter(
      (o) => o.properties.name.const === "funnel",
    );
    // Twice: as a block, and as a `repeat.props.template`.
    expect(customs).toHaveLength(2);
    for (const custom of customs)
      expect(custom.properties.props.properties.steps.type).toBe("array");
  });
});
