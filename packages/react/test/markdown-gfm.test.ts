// The markdown is read as `remark-gfm` reads it, of which only the reading half is shipped.
import { describe, expect, test } from "bun:test";
import ReactMarkdown, { type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import { remarkGfmReading } from "../src/blocks/markdown/gfm.ts";

type Plugins = NonNullable<Options["remarkPlugins"]>;

/** The tree that the source is read into, positions included. */
function treeOf(children: string, plugins: Plugins): unknown {
  let tree: unknown;
  const keep = () => (read: unknown) => {
    tree = structuredClone(read);
  };
  ReactMarkdown({ children, remarkPlugins: [...plugins, keep] });
  return tree;
}

const SOURCES: Record<string, { source: string; node: string }> = {
  table: { source: "| a | b |\n| :-- | --: |\n| 1 | `x \\| y` |\n| 2 |", node: "tableCell" },
  footnote: {
    source: "売上[^1]と利益[^n]。\n\n[^1]: 税抜き\n[^n]: 速報\n\n    続き",
    node: "footnoteReference",
  },
  "bare link": {
    source: "www.example.com と https://example.com/a?b=c と a@example.com",
    node: "link",
  },
  "task list": { source: "- [x] 済み\n- [ ] まだ\n  - [X] 子", node: "listItem" },
  strikethrough: { source: "~~消す~~ と ~一つ~ と ~~~三つ~~~", node: "delete" },
  mixed: {
    source:
      "# 見出し\n\n> - [ ] ~~a~~ [^x]\n\n| **a** |\n|---|\n| www.example.com |\n\n[^x]: | b |",
    node: "table",
  },
};

describe("GFM markdown is read into the tree of remark-gfm", () => {
  for (const [name, { source, node }] of Object.entries(SOURCES))
    test(name, () => {
      const tree = treeOf(source, [remarkGfmReading]);
      expect(JSON.stringify(tree)).toContain(`"type":"${node}"`);
      expect(tree).toEqual(treeOf(source, [remarkGfm]));
      // the extension is what reads it: without it the tree is another one
      expect(tree).not.toEqual(treeOf(source, []));
    });
});
