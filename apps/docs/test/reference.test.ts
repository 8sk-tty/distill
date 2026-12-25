// The copy of docs/reference that the site publishes: frontmatter added, relative links made into
// site links.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { convert, copyReference } from "../scripts/copy-reference.mjs";

const REFERENCE = join(import.meta.dir, "../../../docs/reference");

describe("convert", () => {
  const page =
    "<!-- generated -->\n\n# `chart` ブロック\n\n[表](../blocks.md) と [t](table.md#x)、[外](https://example.com/a.md)\n";

  test("turns the heading into the title", () => {
    const out = convert(page, "blocks/chart.md");
    expect(out.startsWith('---\ntitle: "chart ブロック"\n')).toBe(true);
    expect(out).not.toContain("# `chart`");
  });

  test("turns relative .md links into site links and keeps outside links", () => {
    const out = convert(page, "blocks/chart.md");
    expect(out).toContain("](/reference/blocks/)");
    expect(out).toContain("](/reference/blocks/table/#x)");
    expect(out).toContain("](https://example.com/a.md)");
  });

  test("README.md is the index of the reference", () => {
    expect(convert("# a\n\n[b](README.md)\n", "document.md")).toContain("](/reference/)");
  });
});

test("copyReference copies every page and every link has a target", () => {
  const out = mkdtempSync(join(tmpdir(), "distill-reference-"));
  try {
    copyReference(REFERENCE, out);
    const md = (dir: string) =>
      (readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith(".md")).sort();
    const copied = md(out);
    expect(copied).toEqual(
      md(REFERENCE)
        .map((f) => (f === "README.md" ? "index.md" : f))
        .sort(),
    );
    const urls = new Set(
      copied.map((f) => `/reference/${f.replace(/(index)?\.md$/, "")}`.replace(/\/?$/, "/")),
    );
    for (const file of copied) {
      const text = readFileSync(join(out, file), "utf8");
      for (const [, link] of text.matchAll(/\]\((?!https?:|#)([^)#]+)(?:#[^)]*)?\)/g))
        expect(urls, `${file}: ${link}`).toContain(link as string);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
