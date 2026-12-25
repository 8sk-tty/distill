// The link check run over the built site (scripts/check-links.mjs).
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { brokenLinks } from "../scripts/check-links.mjs";

const made: string[] = [];
afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

function site(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "distill-links-"));
  made.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

test("good links, anchors, assets and outside links pass", () => {
  const dir = site({
    "index.html":
      '<h1 id="_top">t</h1><a href="/a/#x">a</a><a href="a/">a</a><a href="#_top">t</a><link href="/s.css?v=1"><a href="https://example.com/no">o</a><a href="mailto:a@example.com">m</a>',
    "a/index.html": '<h2 id="x">x</h2><a href="#x">x</a><a href="../">up</a>',
    "b/index.html": '<h2 id="見出し">h</h2><a href="#%E8%A6%8B%E5%87%BA%E3%81%97">h</a>',
    "s.css": "",
  });
  expect(brokenLinks(dir)).toEqual([]);
});

test("a missing page, a missing asset and a missing anchor are reported", () => {
  const dir = site({
    "index.html":
      '<a href="/nowhere/">n</a><a href="/a/#nope">a</a><img src="/gone.png"><a href="#gone">g</a>',
    "a/index.html": '<h2 id="x">x</h2>',
  });
  expect(brokenLinks(dir)).toEqual([
    "index.html: /nowhere/",
    "index.html: /a/#nope",
    "index.html: /gone.png",
    "index.html: #gone",
  ]);
});
