// The additive-only checker itself (m10.md 3.1, S27): a deliberately broken copy of each frozen kind fails with
// a message that names the entry, and the additions a 1.x release may make pass. The copies are edited here, so
// these tests do not depend on what the current code happens to publish.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  compareDefaults,
  compareJsonSchema,
  compareObserved,
  compareParsed,
  missingNames,
  type Observed,
} from "./frozen/additive.ts";
import { exportNames } from "./frozen/source.ts";
import { isLimit, REPO, type SchemaBaseline } from "./frozen/surface.ts";

const json = (path: string) => JSON.parse(readFileSync(join(REPO, path), "utf8"));
const published = json("schema/v1.0.0.json");
const base: SchemaBaseline = json("packages/schema/test/__snapshots__/frozen-v1.0.0.json");

/** A copy of `value` after `edit`. */
function edited<T>(value: T, edit: (copy: any) => void): T {
  const copy = structuredClone(value);
  edit(copy);
  return copy;
}

const blocks = (schema: any): any[] => schema.$defs.__schema1.items.anyOf;
const block = (schema: any, type: string): any =>
  blocks(schema).find((b) => b.properties?.type?.const === type);
const broken = (edit: (schema: any) => void) =>
  compareJsonSchema(published, edited(published, edit)).join("\n");

describe("JSON Schema: a change that rejects an old document fails", () => {
  test("required added", () => {
    expect(broken((s) => block(s, "markdown").required.push("title"))).toContain(
      "[type=markdown]: required added: title",
    );
    expect(broken((s) => s.properties.meta.required.push("subtitle"))).toContain(
      "$.meta: required added: subtitle",
    );
  });

  test("enum value removed", () => {
    const found = broken((s) => {
      const tone = block(s, "callout").properties.props.properties.tone;
      tone.enum = tone.enum.filter((v: string) => v !== "warning");
    });
    expect(found).toContain('.props.tone: enum value removed: "warning"');
  });

  test("additionalProperties: false added to an old path", () => {
    expect(published.properties.datasets.additionalProperties).toBeObject();
    expect(broken((s) => (s.properties.datasets.additionalProperties = false))).toContain(
      "$.datasets: additionalProperties: false added",
    );
  });

  test("property removed, type narrowed, limit added, block type removed", () => {
    expect(broken((s) => delete s.properties.meta.properties.subtitle)).toContain(
      "$.meta: properties removed: subtitle",
    );
    expect(broken((s) => (block(s, "markdown").properties.id.type = "number"))).toContain(
      ".id: type narrowed, string removed",
    );
    expect(broken((s) => (s.properties.meta.properties.title.maxLength = 10))).toContain(
      "$.meta.title: maxLength lowered to 10",
    );
    const removed = broken((s) => {
      s.$defs.__schema1.items.anyOf = blocks(s).filter(
        (b) => b.properties?.type?.const !== "divider",
      );
    });
    expect(removed).toContain("divider");
  });
});

describe("JSON Schema: additions pass", () => {
  test("a new optional field, a new enum value, a new closed block type", () => {
    const next = edited(published, (s) => {
      s.properties.meta.properties.department = { type: "string" };
      block(s, "markdown").properties.props.properties.note = { type: "string" };
      block(s, "callout").properties.props.properties.tone.enum.push("critical");
      blocks(s).push({
        type: "object",
        properties: {
          id: { type: "string" },
          type: { type: "string", const: "gauge" },
          props: { type: "object", additionalProperties: false },
        },
        required: ["id", "type", "props"],
        additionalProperties: false,
      });
      s.properties.newSection = { type: "object", additionalProperties: false };
    });
    expect(next).not.toEqual(published);
    expect(compareJsonSchema(published, next)).toEqual([]);
  });

  test("a wider limit", () => {
    const next = edited(published, (s) => {
      const layout = s.$defs.__schema0.properties.layout.properties;
      layout.rowSpan.maximum = 12;
      delete layout.minHeight.maximum;
    });
    expect(compareJsonSchema(published, next)).toEqual([]);
  });
});

describe("diagnostics", () => {
  const CODES = new Set(["column_not_found", "invalid_format", "field_dropped"]);
  const seen: Observed = {
    "doc.json": {
      tolerant: { column_not_found: ["semantic/warning"] },
      strict: { column_not_found: ["semantic/error"] },
    },
  };

  test("what a document reports: severity changes and new tolerant errors fail", () => {
    const louder = edited(
      seen,
      (o) => (o["doc.json"].tolerant.column_not_found = ["semantic/error"]),
    );
    expect(compareObserved(seen, louder, CODES).join()).toContain(
      "diagnostic column_not_found: class/severity changed in tolerant mode on doc.json",
    );
    const rejected = edited(
      seen,
      (o) => (o["doc.json"].tolerant.invalid_format = ["structural/error"]),
    );
    expect(compareObserved(seen, rejected, CODES)).toEqual([
      "diagnostic invalid_format: new tolerant-mode error on doc.json",
    ]);
  });

  test("what a document reports: a warning of v1.0.0 it did not have fails in tolerant mode", () => {
    const lossy = edited(seen, (o) => {
      o["doc.json"].tolerant.field_dropped = ["semantic/warning"];
    });
    expect(compareObserved(seen, lossy, CODES)).toEqual([
      "diagnostic field_dropped: newly reported in tolerant mode on doc.json",
    ]);
  });

  test("what a document reports: a new warning and a new strict error pass", () => {
    const next = edited(seen, (o) => {
      o["doc.json"].tolerant.new_hint = ["semantic/warning"];
      o["doc.json"].strict.new_check = ["semantic/error"];
    });
    expect(compareObserved(seen, next, CODES)).toEqual([]);
  });
});

describe("tolerant parse results", () => {
  const parsed = { "doc.json": { root: { type: "grid", children: [{ id: "a", title: "t" }] } } };
  const after = (edit: (copy: any) => void) => compareParsed(parsed, edited(parsed, edit));

  test("a dropped or changed value fails by path", () => {
    expect(after((c) => delete c["doc.json"].root.children[0].title)).toEqual([
      "parse result of doc.json: result.root.children.0.title removed",
    ]);
    expect(after((c) => (c["doc.json"].root.type = "stack"))).toEqual([
      "parse result of doc.json: result.root.type changed",
    ]);
    expect(after((c) => c["doc.json"].root.children.pop())).toEqual([
      "parse result of doc.json: result.root.children changed length",
    ]);
  });

  test("an added key passes", () => {
    expect(after((c) => (c["doc.json"].root.children[0].note = "n"))).toEqual([]);
  });
});

describe("export names", () => {
  const source = readFileSync(join(REPO, "packages/schema/src/index.ts"), "utf8");

  test("a removed export fails", () => {
    const without = source.replace(/\bapplyBlockEdit\b,?/, "");
    expect(without).not.toBe(source);
    expect(missingNames("export", base.exports, exportNames(without))).toEqual([
      "export removed: value applyBlockEdit",
    ]);
  });

  test("a new export passes", () => {
    const more = `${source}\nexport const added = 1;\nexport type Added = string;\n`;
    expect(exportNames(more)).toContain("value added");
    expect(missingNames("export", base.exports, exportNames(more))).toEqual([]);
  });

  test("`export *` cannot be checked, so it throws", () => {
    expect(() => exportNames('export * from "./x.ts";')).toThrow("cannot read the export");
  });
});

describe("defaults and limits", () => {
  const changed = (edit: (d: Record<string, unknown>) => void) =>
    compareDefaults(base.defaults, edited(base.defaults, edit), isLimit);

  test("a changed or removed default fails", () => {
    expect(changed((d) => (d["meta.timezone"] = "Asia/Tokyo"))).toEqual([
      'default changed: meta.timezone from "UTC" to "Asia/Tokyo"',
    ]);
    expect(changed((d) => delete d["ref page size"])).toEqual(["default removed: ref page size"]);
  });

  test("a lowered limit fails and a raised one passes", () => {
    expect(changed((d) => (d["limits.maxBlocks"] = 1999))).toEqual([
      "limit lowered: limits.maxBlocks from 2000 to 1999",
    ]);
    expect(changed((d) => (d["limits.maxBlocks"] = 3000))).toEqual([]);
  });
});

describe("release:check and the freeze", () => {
  test("stale baselines are checked for 1.0.0 and its prereleases only", async () => {
    // A computed path: the release scripts are plain JavaScript outside this package.
    const { needsFrozenCheck } = await import(join(REPO, "scripts/release-check/frozen.mjs"));
    expect(["1.0.0", "1.0.0-rc.0", "1.0.0-rc.12"].map(needsFrozenCheck)).toEqual([
      true,
      true,
      true,
    ]);
    expect(["0.9.0", "1.0.1", "1.1.0", "1.0.10", "2.0.0", "11.0.0"].map(needsFrozenCheck)).toEqual(
      Array(6).fill(false),
    );
  });
});
