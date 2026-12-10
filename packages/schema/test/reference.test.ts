import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { generateReference } from "../scripts/generate-reference.ts";
import { descriptions } from "../scripts/reference-descriptions.ts";
import { toJSONSchema } from "../src/index.ts";

const REFERENCE_DIR = fileURLToPath(new URL("../../../docs/reference", import.meta.url));
const REGENERATE = "run `pnpm --filter @8sk-tty/distill-schema reference`";

type Node = Record<string, unknown>;

const escapePointer = (key: string) => key.replaceAll("~", "~0").replaceAll("/", "~1");

/** Every field (a key under `properties`), by JSON pointer. */
const fields = new Map<string, string>();
/** Every kind (an object whose `type` is a constant: blocks and datasets), by JSON pointer. */
const kinds = new Map<string, string>();

// This walk is deliberately not the generator's: a field the generator skips is still found here.
function walk(node: unknown, pointer: string): void {
  if (typeof node !== "object" || node === null) return;
  for (const [key, value] of Object.entries(node)) {
    const at = `${pointer}/${escapePointer(key)}`;
    if (key !== "properties") {
      walk(value, at);
      continue;
    }
    const properties = value as Record<string, Node>;
    const kind = properties.type?.const;
    if (typeof kind === "string") kinds.set(pointer, kind);
    for (const [name, child] of Object.entries(properties)) {
      const field = `${at}/${escapePointer(name)}`;
      fields.set(field, name);
      walk(child, field);
    }
  }
}
walk(toJSONSchema(), "");

const blockKinds = new Set(
  [...kinds].filter(([at]) => !at.startsWith("/properties/datasets/")).map(([, kind]) => kind),
);

const undescribed = (pointers: Iterable<string>) =>
  [...pointers].filter((pointer) => !descriptions[pointer]?.trim());

function committedFiles(dir: string): Record<string, string> {
  if (!existsSync(dir)) return {};
  const files: Record<string, string> = {};
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    const path = join(entry.parentPath, entry.name);
    files[relative(dir, path).split(sep).join("/")] = readFileSync(path, "utf8");
  }
  return files;
}

describe("reference descriptions", () => {
  test("the walk over toJSONSchema() finds kinds and fields", () => {
    expect(blockKinds).toContain("chart");
    expect([...kinds.values()]).toContain("inline");
    expect(fields.size).toBeGreaterThan(kinds.size);
  });

  test("every field has a description", () => {
    expect(undescribed(fields.keys())).toEqual([]);
  });

  test("every block and dataset kind has a description", () => {
    expect(undescribed(kinds.keys())).toEqual([]);
  });

  test("no description is left for something the schema does not have", () => {
    const orphans = Object.keys(descriptions).filter((at) => !fields.has(at) && !kinds.has(at));
    expect(orphans).toEqual([]);
  });
});

describe("generated reference", () => {
  test("has a page for every block kind", () => {
    const pages = Object.keys(generateReference());
    for (const kind of blockKinds) expect(pages).toContain(`blocks/${kind}.md`);
  });

  test("shows every field by name with its description", () => {
    // Table cells escape `|`.
    const rows = Object.values(generateReference()).join("\n").replaceAll("\\|", "|").split("\n");
    const absent = [...fields].filter(([at, name]) => {
      const text = descriptions[at] ?? "";
      return !rows.some((row) => row.startsWith(`| \`${name}\` |`) && row.includes(text));
    });
    expect(absent.map(([at]) => at)).toEqual([]);
  });

  test("shows the description of every block and dataset kind", () => {
    const all = Object.values(generateReference()).join("\n");
    const absent = [...kinds.keys()].filter((at) => !all.includes(descriptions[at] ?? "\0"));
    expect(absent).toEqual([]);
  });

  test("docs/reference has no missing or extra files", () => {
    expect(Object.keys(committedFiles(REFERENCE_DIR)).sort(), REGENERATE).toEqual(
      Object.keys(generateReference()).sort(),
    );
  });

  test("docs/reference is up to date", () => {
    const committed = committedFiles(REFERENCE_DIR);
    const stale = Object.entries(generateReference())
      .filter(([path, content]) => committed[path] !== content)
      .map(([path]) => path);
    expect(stale, REGENERATE).toEqual([]);
  });
});
