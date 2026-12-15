import { describe, expect, test } from "bun:test";
import { isAllowedHref } from "../src/blocks/markdown/href.ts";
import { Markdown } from "../src/blocks/markdown/index.tsx";
import { makeProps, render } from "./blocks-simple-helpers.tsx";

describe("isAllowedHref", () => {
  const allowed = [
    "http://example.com",
    "https://example.com/a?b=c#d",
    "HTTPS://EXAMPLE.COM",
    "  https://example.com  ",
    "\thttps://example.com\n",
    "mailto:someone@example.com",
    "MAILTO:someone@example.com",
  ];
  const rejected = [
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "  javascript:alert(1)",
    "java\tscript:alert(1)",
    "java\nscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "DATA:text/html;base64,AAAA",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "ftp://example.com",
    "tel:+8100000000",
    "//evil.example.com",
    "  //evil.example.com",
    "/path/to/page",
    "relative/path",
    "./relative",
    "../up",
    "#anchor",
    "?query=1",
    "",
    "   ",
    "https",
    "httpx://example.com",
    "xhttps://example.com",
  ];
  for (const url of allowed)
    test(`allows ${JSON.stringify(url)}`, () => expect(isAllowedHref(url)).toBe(true));
  for (const url of rejected)
    test(`rejects ${JSON.stringify(url)}`, () => expect(isAllowedHref(url)).toBe(false));
  test("rejects non-strings", () => {
    expect(isAllowedHref(undefined)).toBe(false);
    expect(isAllowedHref(null)).toBe(false);
  });
});

const html = (content: string, options?: Parameters<typeof makeProps>[1]) =>
  render(<Markdown {...makeProps({ content }, options)} />);

describe("markdown block", () => {
  test("renders headings, lists, emphasis, links and tables (GFM)", () => {
    const out = html(
      "## H\n\n- a\n- b\n\n**bold** *em* [x](https://example.com)\n\n| A | B |\n|---|---|\n| 1 | 2 |",
    );
    expect(out).toContain("<h2");
    expect(out).toContain("<ul");
    expect(out).toContain("<li");
    expect(out).toContain("<strong");
    expect(out).toContain("<em");
    expect(out).toContain("<table");
    expect(out).toContain("<th");
    expect(out).toContain("<td");
  });

  test("a table is wrapped in a horizontally scrollable container", () => {
    const out = html("| A | B |\n|---|---|\n| 1 | 2 |");
    const wrapper = out.indexOf("ds:overflow-x-auto");
    expect(wrapper).toBeGreaterThan(-1);
    expect(wrapper).toBeLessThan(out.indexOf("<table"));
  });

  test("an ordered list keeps its start number", () => {
    expect(html("3. a\n4. b")).toContain('<ol start="3"');
    expect(html("1. a\n2. b")).not.toContain("start=");
  });

  test("GFM column alignment is kept on th and td as classes, never inline style", () => {
    const out = html("| L | C | R | N |\n|:--|:-:|--:|---|\n| 1 | 2 | 3 | 4 |");
    const cells = out.match(/<t[hd](?:\s[^>]*)?>/g) ?? [];
    expect(cells.length).toBe(8);
    expect(cells[0]).toContain("ds:text-start");
    expect(cells[1]).toContain("ds:text-center");
    expect(cells[2]).toContain("ds:text-end");
    expect(cells[4]).toContain("ds:text-start");
    expect(cells[5]).toContain("ds:text-center");
    expect(cells[6]).toContain("ds:text-end");
    // an unaligned column: the header follows the text direction, the cell sets nothing
    expect(cells[3]).toContain("ds:text-start");
    expect(cells[7]).not.toMatch(/ds:text-(left|center|right|start|end)/);
    expect(out).not.toContain("style=");
  });

  test("footnotes: no English 'Footnotes' heading, no fragment links, no back link; the text stays", () => {
    const out = html("Claim[^1]\n\n[^1]: the note");
    expect(out).not.toContain("Footnotes");
    expect(out).not.toContain("footnote-label");
    expect(out).not.toContain("<a");
    expect(out).not.toContain("href=");
    expect(out).not.toContain("↩");
    expect(out).toContain("Claim");
    expect(out).toContain("the note");
  });

  test("raw HTML never becomes elements", () => {
    const out = html(
      'before <script>alert(1)</script> <img src="x" onerror="alert(2)"> <b onclick="x()">b</b> <iframe src="https://e.com"></iframe> after',
    );
    expect(out).not.toMatch(/<script/i);
    expect(out).not.toMatch(/<img/i);
    expect(out).not.toMatch(/<iframe/i);
    expect(out).not.toMatch(/onerror/i);
    expect(out).not.toMatch(/onclick/i);
    expect(out).toContain("before");
    expect(out).toContain("after");
  });

  test("raw HTML blocks never become elements", () => {
    const out = html('<div onclick="x()">\n<script>alert(1)</script>\n</div>\n\ntext');
    expect(out).not.toMatch(/<script/i);
    expect(out).not.toMatch(/onclick/i);
    expect(out).toContain("text");
  });

  test("images never become <img>; the alt text stays as plain text", () => {
    const out = html("![the alt](https://example.com/a.png) and ![](data:image/png;base64,AAAA)");
    expect(out).not.toMatch(/<img/i);
    expect(out).not.toMatch(/<svg[^>]*src/i);
    expect(out).toContain("the alt");
    expect(out).not.toContain("a.png");
  });

  test("an http / https link opens in a new tab with noopener noreferrer", () => {
    const out = html(
      "[portal](https://example.com) [UP](HTTP://EXAMPLE.COM) [plain](http://example.com)",
    );
    expect(out).toContain('href="https://example.com"');
    expect(out.match(/target="_blank"/g)?.length).toBe(3);
    expect(out.match(/rel="noopener noreferrer"/g)?.length).toBe(3);
  });

  test("a mailto: link is a plain link: no target, no rel", () => {
    const out = html("[mail](mailto:a@example.com)");
    expect(out).toContain('href="mailto:a@example.com"');
    // Attribute checks (leading space): the Card's class list mentions `[distill-target=print]`.
    expect(out).not.toContain(" target=");
    expect(out).not.toContain(" rel=");
  });

  const wide = "| A | B |\n|---|---|\n| 1 | 2 |\n\n```\nlong code line\n```";

  test("screen: the table and the code block scroll inside the block", () => {
    const out = html(wide, { target: "screen" });
    expect(out.match(/ds:overflow-x-auto/g)?.length).toBe(2);
    expect(out).not.toContain("ds:table-fixed");
    expect(out).not.toContain("ds:whitespace-pre-wrap");
  });

  test("print (by the target prop): nothing scrolls; the code wraps and the table fits the page", () => {
    for (const mode of ["dashboard", "report"] as const) {
      const out = html(wide, { target: "print", mode, tier: "print" });
      expect(out).not.toContain("overflow-x-auto");
      expect(out).toContain("ds:table-fixed");
      expect(out).toContain("ds:whitespace-pre-wrap");
      expect(out.match(/<t[hd](?:\s[^>]*)?>/g)?.every((c) => c.includes("ds:wrap-anywhere"))).toBe(
        true,
      );
    }
  });

  test("a disallowed link renders as plain text (no <a>, no href)", () => {
    const sources = [
      "[x](javascript:alert(1))",
      "[x](JAVASCRIPT:alert(1))",
      "[x](data:text/html,hi)",
      "[x](vbscript:run)",
      "[x](//evil.example.com)",
      "[x](/relative)",
      "[x](relative)",
      "[x](#anchor)",
    ];
    for (const source of sources) {
      const out = html(source);
      expect(out).not.toMatch(/<a[\s>]/);
      expect(out).not.toContain("href=");
      expect(out).toContain(">x<");
    }
  });

  test("a bare URL (GFM autolink) follows the same rules", () => {
    expect(html("see https://example.com now")).toContain('rel="noopener noreferrer"');
  });

  test("handles empty content and every mode / target without throwing", () => {
    for (const mode of ["dashboard", "report"] as const)
      for (const target of ["screen", "print"] as const) {
        expect(() => html("", { mode, target })).not.toThrow();
        expect(() => html("# t", { mode, target, title: "T", description: "D" })).not.toThrow();
      }
  });

  test("shows the block title and description through the card", () => {
    const out = html("text", { title: "My title", description: "My description" });
    expect(out).toContain("My title");
    expect(out).toContain("My description");
  });

  test("a whitespace-only description renders no description element", () => {
    expect(html("text", { description: "  " })).not.toContain("<header");
  });

  test("exposes the settled status on its root", () => {
    expect(html("text")).toContain('data-distill-settled="success"');
    expect(html("   ")).toContain('data-distill-settled="empty"');
  });

  test("empty content shows messages.empty inside the card (title and description stay)", () => {
    const out = html("  ", { title: "My title", description: "My description" });
    expect(out).toContain("No data");
    expect(out).toContain("My title");
    expect(out).toContain("My description");
    expect(out.indexOf("My description")).toBeLessThan(out.indexOf("No data"));
    expect(html("text")).not.toContain("No data");
  });
});
