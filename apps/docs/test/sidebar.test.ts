// The sidebar: its groups and their order, and no page left out of it.
import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { sidebar } from "../src/sidebar.mjs";

const DOCS = join(import.meta.dir, "../src/content/docs");

interface Entry {
  label?: string;
  slug?: string;
  items?: (Entry | string)[];
}
const slugs = (e: Entry | string): string[] =>
  typeof e === "string" ? [e] : e.slug ? [e.slug] : (e.items ?? []).flatMap(slugs);

test("the groups come in the planned order", () => {
  expect((sidebar as Entry[]).map((e) => e.label)).toEqual([
    "はじめに",
    "文書の書き方",
    "Renderer の props",
    "診断コード",
    "印刷と PDF",
    "対応する大きさ",
    "安全",
    "LLM との組み合わせ",
    "変更の規則",
  ]);
});

test("every hand-written page is in the sidebar once, and every entry has its page", () => {
  // The reference pages are copied at build time; index.mdx is the front page.
  const listed = (sidebar as Entry[]).flatMap(slugs).filter((s) => !s.startsWith("reference"));
  const pages = (readdirSync(DOCS, { recursive: true }) as string[])
    .filter((f) => /\.mdx?$/.test(f) && !f.startsWith("reference") && f !== "index.mdx")
    .map((f) => f.replace(/\.mdx?$/, ""));
  expect([...listed].sort()).toEqual(pages.sort());
});
