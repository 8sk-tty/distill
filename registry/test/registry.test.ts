// The registry package has no dependencies, so these tests only read files as text and run the
// build script. The items are type-checked as the copies in the tw4 host (`typecheck:dist`) and
// rendered by e2e/tests/registry.spec.ts.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildRegistry } from "../../scripts/build-registry.mjs";

const ROOT = join(import.meta.dirname, "../..");
const REGISTRY = join(ROOT, "registry");
const ITEMS = ["insight-card", "kpi-card"];
// `zod` carries the range of the library's peer dependency (packages/react/package.json).
const DEPENDENCIES = ["@8sk-tty/distill", "zod@^4.0.0"];
// The names alone, as an import writes them. The `@` that starts a scope is not a version.
const PACKAGES = DEPENDENCIES.map((dependency) => dependency.replace(/(?<=.)@.*$/, ""));
const REGENERATE = "run `node scripts/build-registry.mjs`";

const read = (...parts: string[]) => readFileSync(join(...parts), "utf8");
const sourceOf = (name: string) => read(REGISTRY, "items", name, `${name}.tsx`);

interface Item {
  name: string;
  type: string;
  title: string;
  description: string;
  dependencies: string[];
  files: { path: string; type: string; content?: string }[];
}

describe("registry.json", () => {
  const registry = () => JSON.parse(read(REGISTRY, "registry.json"));

  test("names the registry the way shadcn reads it", () => {
    const { $schema, name, homepage, items } = registry();
    expect($schema).toBe("https://ui.shadcn.com/schema/registry.json");
    expect(name).toBe("distill");
    expect(homepage).toStartWith("https://");
    expect((items as Item[]).map((item) => item.name).sort()).toEqual(ITEMS);
  });

  test.each(ITEMS)("describes %s and its one source file", (name) => {
    const item = (registry().items as Item[]).find((i) => i.name === name)!;
    expect(item.type).toBe("registry:component");
    expect(item.title).not.toBe("");
    expect(item.description).not.toBe("");
    expect(item.dependencies).toEqual(DEPENDENCIES);
    // No `content` here: only the built item carries it.
    expect(item.files).toEqual([{ path: `items/${name}/${name}.tsx`, type: "registry:component" }]);
  });
});

describe.each(ITEMS)("the source of %s", (name) => {
  test("registers a block under the item's name with defineBlock", () => {
    expect(sourceOf(name)).toContain("defineBlock({");
    expect(sourceOf(name)).toContain(`name: "${name}"`);
  });

  // A copied file must work in the user's app with only the item's `dependencies` (and React).
  test("imports only what the item declares", () => {
    const imported = [...sourceOf(name).matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g)].map(
      (match) => match[1]!,
    );
    expect(imported).toContain("@8sk-tty/distill");
    expect(imported.filter((from) => ![...PACKAGES, "react"].includes(from))).toEqual([]);
  });

  test("never writes document text as HTML", () => {
    expect(sourceOf(name)).not.toMatch(/dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML/);
  });

  test("is styled with the host's classes, not Distill's", () => {
    expect(sourceOf(name)).not.toContain("ds:");
  });

  test("has an exact copy in the tw4 host", () => {
    expect(read(ROOT, "e2e/hosts/tw4/src/registry", `${name}.tsx`)).toBe(sourceOf(name));
  });
});

describe("built items (registry/public/r)", () => {
  const OUT = join(REGISTRY, "public/r");

  test("one file per item, carrying the source", () => {
    const built = buildRegistry();
    expect(Object.keys(built).sort()).toEqual(ITEMS.map((name) => `${name}.json`));
    for (const name of ITEMS) {
      const item = JSON.parse(built[`${name}.json`]!) as Item & { $schema: string };
      expect(item.$schema).toBe("https://ui.shadcn.com/schema/registry-item.json");
      expect(item.name).toBe(name);
      expect(item.dependencies).toEqual(DEPENDENCIES);
      expect(item.files).toEqual([
        { path: `items/${name}/${name}.tsx`, type: "registry:component", content: sourceOf(name) },
      ]);
    }
  });

  // As oxfmt does: the last value of an object has no comma, so it can use the full width.
  test("keeps a last array that is exactly 100 columns on one line", () => {
    const dir = mkdtempSync(join(tmpdir(), "distill-registry-"));
    try {
      const dependency = "x".repeat(78);
      const item = { name: "a", files: [{ path: "a.tsx" }], dependencies: [dependency] };
      writeFileSync(join(dir, "a.tsx"), "");
      writeFileSync(join(dir, "registry.json"), JSON.stringify({ items: [item] }));

      const line = `  "dependencies": ["${dependency}"]`;
      expect(line).toHaveLength(100);
      expect(buildRegistry(dir)["a.json"]).toEndWith(`\n${line}\n}\n`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the committed files are up to date", () => {
    const built = buildRegistry();
    expect(readdirSync(OUT).sort(), REGENERATE).toEqual(Object.keys(built).sort());
    for (const [file, content] of Object.entries(built)) {
      expect(read(OUT, file), REGENERATE).toBe(content);
    }
  });
});
