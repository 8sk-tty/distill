// Every block type has a page with a live, editable example; every example document is its own
// JSON file and parses in strict mode without a diagnostic. The list of block types is the
// schema package's `BLOCK_TYPES`.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { BLOCK_TYPES, safeParseDocument, type BlockNode } from "@8sk-tty/distill-schema";
import { exampleBlocks } from "../src/components/example-blocks.ts";

const SRC = join(import.meta.dir, "../src");
const DOCS = join(SRC, "content/docs");
const EXAMPLES = join(SRC, "examples");

const files = (dir: string, ext: string) =>
  (readdirSync(dir, { recursive: true }) as string[])
    .filter((f) => f.endsWith(ext))
    .map((f) => join(dir, f))
    .sort();

const typesIn = (node: BlockNode): string[] =>
  node.status === "ok" ? [node.block.type, ...node.children.flatMap(typesIn)] : [];

const parse = (file: string) =>
  safeParseDocument(JSON.parse(readFileSync(file, "utf8")), {
    strict: true,
    blocks: exampleBlocks,
  });

/** The example files a page imports and draws. */
function drawn(page: string): string[] {
  const text = readFileSync(page, "utf8");
  return [...text.matchAll(/^import (\w+) from "([^"]+\.json)";$/gm)]
    .filter(([, name]) => new RegExp(`LiveExample[^>]*initial=\\{${name}\\}`).test(text))
    .map(([, , path]) => resolve(dirname(page), path as string));
}

describe("example documents", () => {
  for (const file of files(EXAMPLES, ".json")) {
    test(`${relative(EXAMPLES, file)} parses in strict mode with no diagnostic`, () => {
      const result = parse(file);
      expect(result.diagnostics).toEqual([]);
      expect(result.success).toBe(true);
    });
  }

  test("every example file is drawn by a page", () => {
    const used = new Set(files(DOCS, ".mdx").flatMap(drawn));
    expect(files(EXAMPLES, ".json").filter((f) => !used.has(f))).toEqual([]);
  });
});

describe("block pages", () => {
  const pages = join(DOCS, "write/blocks");

  for (const type of BLOCK_TYPES) {
    test(`${type} has a page that draws an example using it`, () => {
      const page = join(pages, `${type}.mdx`);
      const example = join(EXAMPLES, "blocks", `${type}.json`);
      expect(existsSync(page)).toBe(true);
      expect(drawn(page)).toContain(example);
      const result = parse(example);
      expect(result.success ? typesIn(result.document.root) : []).toContain(type);
    });
  }

  test("there is no page or example for a block type that is not in the schema", () => {
    const names = (dir: string, ext: string) =>
      files(dir, ext).map((f) => relative(dir, f).slice(0, -ext.length));
    const known = [...BLOCK_TYPES].sort();
    expect(names(pages, ".mdx")).toEqual(known);
    expect(names(join(EXAMPLES, "blocks"), ".json")).toEqual(known);
  });
});
