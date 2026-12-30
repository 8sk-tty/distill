import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { buildReference, generateReference } from "../scripts/generate-reference.ts";
import { descriptions } from "../scripts/reference-descriptions.ts";
import { FEATURES, featurePath, indexStep } from "../src/features.ts";
import { toJSONSchema } from "../src/index.ts";

const REFERENCE_DIR = fileURLToPath(new URL("../../../docs/reference", import.meta.url));
const REGENERATE = "run `pnpm --filter @8sk-tty/distill-schema reference`";

type Node = Record<string, unknown>;

const escapePointer = (key: string) => key.replaceAll("~", "~0").replaceAll("/", "~1");

/** Every field (a key under `properties`), by JSON pointer. */
const fields = new Set<string>();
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
      fields.add(field);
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

describe("constraints", () => {
  type Properties = Record<string, Node & { properties: Record<string, Node> }>;

  /** The reference of a schema whose `meta.author` was edited. */
  function withAuthor(edit: (author: Node) => void) {
    const schema = structuredClone(toJSONSchema());
    edit((schema.properties as Properties).meta!.properties.author!);
    return generateReference(schema);
  }

  test("shows maxLength without minLength", () => {
    const pages = withAuthor((author) => delete author.minLength);
    const row = pages["document.md"]!.split("\n").find((line) => line.startsWith("| `author` |"));
    expect(row).toContain("| 100 文字以下 |");
  });

  test.each(["exclusiveMinimum", "exclusiveMaximum"])(
    "fails on %s instead of leaving it out",
    (keyword) => {
      expect(() => withAuthor((author) => (author[keyword] = 1))).toThrow(keyword);
    },
  );

  test("shows the item count limits of an array", () => {
    const row = (keywords: Node) => {
      const pages = withAuthorAs({ type: "array", items: { type: "string" }, ...keywords });
      return pages["document.md"]!.split("\n").find((line) => line.startsWith("| `author` |"));
    };
    expect(row({ maxItems: 10 })).toContain("| 10 件以下 |");
    expect(row({ minItems: 1, maxItems: 10 })).toContain("| 1〜10 件 |");
    expect(row({ minItems: 2 })).toContain("| 2 件以上 |");
  });

  test("shows one count when the minimum and the maximum are equal", () => {
    const row = (keywords: Node, type: string, items?: Node) => {
      const pages = withAuthorAs({ type, ...(items ? { items } : {}), ...keywords });
      return pages["document.md"]!.split("\n").find((line) => line.startsWith("| `author` |"));
    };
    expect(row({ minItems: 2, maxItems: 2 }, "array", { type: "number" })).toContain("| 2 件 |");
    expect(row({ minLength: 3, maxLength: 3 }, "string")).toContain("| 3 文字 |");
    expect(row({ minimum: 4, maximum: 4 }, "number")).toContain("| 4 |");
  });

  test("shows the constraints of a union's members in the field's column", () => {
    const pages = withAuthorAs({
      anyOf: [
        { type: "array", items: { type: "string", pattern: "^a$" }, minItems: 1, maxItems: 12 },
        { const: "a" },
      ],
    });
    const row = pages["document.md"]!.split("\n").find((line) => line.startsWith("| `author` |"));
    // Each constraint says which form of the union it belongs to.
    expect(row).toContain("| 配列は 1〜12 件、各要素は `^a$` |");
  });

  test("does not label the constraints of a nullable field", () => {
    const pages = withAuthorAs({
      anyOf: [{ type: "string", minLength: 1, maxLength: 5 }, { type: "null" }],
    });
    const row = pages["document.md"]!.split("\n").find((line) => line.startsWith("| `author` |"));
    expect(row).toContain("| 1〜5 文字 |");
  });

  test("fails on an unknown keyword deeper than a field", () => {
    const edit = (author: Node) => (author.anyOf = [{ type: "array", items: { multipleOf: 2 } }]);
    expect(() => withAuthor(edit)).toThrow("multipleOf");
  });

  /** The reference of a schema whose `meta.author` is a string with only these keywords added. */
  function withAuthorAs(keywords: Node) {
    return withAuthor((author) => {
      for (const key of Object.keys(author)) delete author[key];
      Object.assign(author, { type: "string" }, keywords);
    });
  }

  const notShown = (keyword: string, at: string) =>
    `does not show the constraint "${keyword}" at "${at}"`;
  const longPattern = `^${"a".repeat(40)}$`;

  // A row shows only its field's own constraints.
  test.each<[string, Node, string, string]>([
    ["items", { items: { minLength: 1 } }, "minLength", "/items"],
    [
      "additionalProperties",
      { additionalProperties: { minimum: 0 } },
      "minimum",
      "/additionalProperties",
    ],
    ["propertyNames", { propertyNames: { maxLength: 1 } }, "maxLength", "/propertyNames"],
    [
      "patternProperties",
      { patternProperties: { "^a": { maximum: 1 } } },
      "maximum",
      "/patternProperties/^a",
    ],
    // The `$ref` is followed, and what is written next to it is lost.
    ["a field next to $ref", { $ref: "#/$defs/__schema1", minItems: 1 }, "minItems", ""],
  ])("fails on a constraint in %s", (_, keywords, keyword, path) => {
    const at = `/properties/meta/properties/author${path}`;
    expect(() => withAuthorAs(keywords)).toThrow(notShown(keyword, at));
  });

  test("fails on a constraint on a $defs root", () => {
    const schema = structuredClone(toJSONSchema());
    (schema.$defs as Record<string, Node>).__schema1!.minItems = 1;
    expect(() => generateReference(schema)).toThrow(notShown("minItems", "/$defs/__schema1"));
  });

  // Only the direct members of a field's union, and the items of an array member, count as the
  // field: `constraints()` shows them in its column.
  test.each<[string, Node]>([
    [
      "an anyOf member",
      {
        anyOf: [
          { type: "array", items: { type: "string" }, minItems: 1, maxItems: 12 },
          { const: "a" },
        ],
      },
    ],
    ["a oneOf member", { oneOf: [{ format: "date-time" }, { pattern: longPattern }] }],
    ["the items of a member", { anyOf: [{ type: "array", items: { pattern: "^a$" } }] }],
  ])("accepts a constraint in %s of a union", (_, keywords) => {
    expect(() => withAuthorAs(keywords)).not.toThrow();
  });

  // Deeper than that, a constraint would be left out without a word.
  test.each<[string, Node, string, string]>([
    [
      "a union inside a member",
      { anyOf: [{ anyOf: [{ minLength: 1 }] }] },
      "minLength",
      "/anyOf/0/anyOf/0",
    ],
    [
      "the additionalProperties of a member",
      { anyOf: [{ type: "object", additionalProperties: { minimum: 0 } }] },
      "minimum",
      "/anyOf/0/additionalProperties",
    ],
    [
      "the items of the items of a member",
      { anyOf: [{ type: "array", items: { type: "array", items: { minLength: 1 } } }] },
      "minLength",
      "/anyOf/0/items/items",
    ],
    [
      "the items of a union inside a member",
      { oneOf: [{ anyOf: [{ type: "array", items: { pattern: "^a$" } }] }] },
      "pattern",
      "/oneOf/0/anyOf/0/items",
    ],
  ])("fails on a constraint in %s of a union", (_, keywords, keyword, path) => {
    const at = `/properties/meta/properties/author${path}`;
    expect(() => withAuthorAs(keywords)).toThrow(notShown(keyword, at));
  });

  // Left out of the constraint column on purpose; the description covers them.
  test.each<[string, Node]>([
    ["a pattern next to format", { format: "date-time", pattern: "^a$" }],
    ["a pattern over 40 characters", { pattern: longPattern }],
  ])("accepts %s on a field", (_, keywords) => {
    expect(() => withAuthorAs(keywords)).not.toThrow();
  });
});

describe("generated reference", () => {
  test("has a page for every block kind", () => {
    const pages = Object.keys(generateReference());
    for (const kind of blockKinds) expect(pages).toContain(`blocks/${kind}.md`);
  });

  // By pointer, not by text: many fields share a name and a description.
  test("renders every field of the schema, and nothing else", () => {
    const { rendered } = buildReference();
    expect([...fields.keys()].filter((at) => !rendered.has(at))).toEqual([]);
    expect([...rendered].filter((at) => !fields.has(at))).toEqual([]);
  });

  // The pointers are the generator's own claim; this looks for each claimed row in the text.
  test("writes the row of every field into the text of its page", () => {
    const { files, rows } = buildReference();
    expect([...fields].filter((at) => !rows.has(at))).toEqual([]);

    // A field that is not written again (`via`) must stand on a row that is.
    const dangling = [...rows].filter(([, { page, row, via }]) => {
      if (via === undefined) return false;
      const shown = rows.get(via);
      return !shown || shown.via !== undefined || shown.page !== page || shown.row !== row;
    });
    expect(dangling).toEqual([]);

    // Counted, because different fields can have identical rows on one page.
    const expected = new Map<string, number>();
    for (const { page, row, via } of rows.values()) {
      const key = JSON.stringify([page, row]);
      if (via === undefined) expected.set(key, (expected.get(key) ?? 0) + 1);
    }
    const wrong = [...expected].flatMap(([key, count]) => {
      const [page, row] = JSON.parse(key) as [string, string];
      const found = (files[page]?.split("\n") ?? []).filter((line) => line === row).length;
      return found === count ? [] : [{ page, row, expected: count, found }];
    });
    expect(wrong).toEqual([]);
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

describe("version notes", () => {
  const SINCE = /v[\d.]+(-rc\.\d+)? から/;
  const label = (version: string) => `v${version.replace(/^(0\.\d+)\.0$/, "$1")} から`;
  const entries = FEATURES.flatMap(([version, features]) =>
    features.map((feature) => ({ feature, note: label(version), ...featurePath(feature) })),
  );
  const listedBlocks = entries.filter(({ steps }) => steps.length === 0);
  const listedFields = entries.filter(({ steps }) => steps.length > 0);

  /** The rows that carry a note, as "page field". */
  const marked = [...buildReference().rows.values()]
    .filter(({ row, via }) => via === undefined && SINCE.test(row))
    .map(({ page, row }) => ({ key: `${page} ${row.split("`")[1]}`, row }));
  const pagesOf = ({ owner }: (typeof entries)[number]) => {
    if (owner === "block") return ["blocks.md"];
    if (owner !== undefined) return [`blocks/${owner}.md`];
    return [...new Set(marked.map(({ key }) => key.split(" ")[0]!))].filter(
      (page) => !page.startsWith("blocks"),
    );
  };
  const keysOf = (entry: (typeof entries)[number]) =>
    pagesOf(entry).map((page) => `${page} ${entry.steps.at(-1)!.replace(/\[\d*\]$/, "")}`);

  test.each(listedFields.map((entry) => [entry.feature, entry] as const))(
    "marks the row of %s",
    (_, entry) => {
      const rows = marked.filter(({ key }) => keysOf(entry).includes(key));
      const nth = indexStep(entry.steps.at(-1)!);
      // An entry about an item of a list says from which item on.
      const plain = nth === undefined ? entry.note : `${nth.index + 1} 件目以降は ${entry.note}`;
      const text = entry.value === undefined ? plain : `\`${entry.value}\``;
      expect(rows.some(({ row }) => row.includes(text) && row.includes(entry.note))).toBe(true);
    },
  );

  test("marks no other row", () => {
    const listed = new Set(listedFields.flatMap(keysOf));
    expect(marked.map(({ key }) => key).filter((key) => !listed.has(key))).toEqual([]);
  });

  test("marks the listed block types at the top of their pages and in both indexes", () => {
    const pages = generateReference();
    const notes = (textOf: (kind: string) => string | undefined) =>
      Object.fromEntries(
        [...blockKinds].flatMap((kind) => {
          const note = textOf(kind)?.match(SINCE)?.[0];
          return note ? [[kind, note]] : [];
        }),
      );
    const indexLine = (page: string) => (kind: string) =>
      pages[page]!.split("\n").find(
        (line) => /^(\| |- )\[/.test(line) && line.includes(`](blocks/${kind}.md)`),
      );

    const listed = Object.fromEntries(listedBlocks.map(({ feature, note }) => [feature, note]));
    expect(Object.keys(listed)).toHaveLength(7);
    expect(notes((kind) => pages[`blocks/${kind}.md`]!.split("\n## ")[0])).toEqual(listed);
    expect(notes(indexLine("README.md"))).toEqual(listed);
    expect(notes(indexLine("blocks.md"))).toEqual(listed);
  });

  // `filters` also has a page of its own, which carries the note the way a block page does.
  test("marks the filters page at the top", () => {
    const top = generateReference()["filters.md"]!.split("\n## ")[0]!;
    expect(top.match(/v0\.2/g)).toHaveLength(1);
    expect(top).toContain("（v0.2 から）");
  });

  test("fails on a listed feature that the schema does not have", () => {
    const schema = structuredClone(toJSONSchema());
    const { meta } = schema.properties as { meta: { properties: Record<string, unknown> } };
    delete meta.properties.author;
    expect(() => generateReference(schema)).toThrow('"meta.author"');
  });
});
