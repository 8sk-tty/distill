/**
 * The two text helpers of the insight's `format: "markdown"` (blocks/insight/markdown-text.ts) and where
 * they show: `headingsAsBold` (the summary, before the shared markdown part draws it) and
 * `markdownPlainText` (the label of the dashboard toggle button, and its fallback when nothing is left).
 *
 * Each case is a way the helpers used to get CommonMark wrong: a `<` that is not a tag, an inline
 * triple-backtick span taken for a code fence, a heading inside a list item pulled out of the list,
 * escapes and single emphasis that stayed in the label, and a summary that flattens to nothing.
 */
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { headingsAsBold, markdownPlainText } from "../src/blocks/insight/markdown-text.ts";
import { DistillRenderer } from "../src/index.ts";

const insightDocument = (props: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  version: "1",
  meta: { title: "t" },
  root: {
    id: "root",
    type: "grid",
    children: [{ id: "ins", type: "insight", props: { format: "markdown", ...props }, ...extra }],
  },
});
const html = (document: unknown, mode: "dashboard" | "report" = "dashboard") =>
  renderToStaticMarkup(<DistillRenderer document={document} mode={mode} locale="en-US" />);
const toggleOf = (markup: string) =>
  /<button[^>]*aria-expanded[^>]*>[\s\S]*?<\/button>/.exec(markup)?.[0] ?? "";
const textOf = (markup: string) => markup.replace(/<[^>]+>/g, "");

describe("markdownPlainText: only a tag or an autolink is stripped", () => {
  test("a `<` and a later `>` around plain words are comparisons, and stay", () => {
    expect(markdownPlainText("Churn stayed <5% while growth was >3% this quarter")).toBe(
      "Churn stayed <5% while growth was >3% this quarter",
    );
  });

  test("a tag goes, its text stays; an autolink keeps its address", () => {
    expect(markdownPlainText("a <b>bold</b> <br/> word")).toBe("a bold word");
    expect(markdownPlainText("see <https://example.com/x> now")).toBe(
      "see https://example.com/x now",
    );
  });
});

describe("a one-line triple-backtick span is not a code fence", () => {
  const source = "Run ```npm i``` first\n## Next steps\nDo X";

  test("markdownPlainText keeps the words of the line", () => {
    expect(markdownPlainText(source)).toBe("Run npm i first Next steps Do X");
  });

  test("headingsAsBold still turns the later heading into a bold line", () => {
    expect(headingsAsBold(source).split("\n")).toContain("**Next steps**");
  });

  test("a real fence still hides its heading-like lines, with or without an info string", () => {
    for (const open of ["```", "```js", "~~~", "  ```"]) {
      // The closing fence is the bare run of fence characters (an info string only goes on the opening one).
      const close = open.trim().slice(0, 3);
      const out = headingsAsBold(`${open}\n# not a heading\n${close}\n# real`).split("\n");
      expect(out).toContain("# not a heading");
      expect(out).toContain("**real**");
    }
  });
});

describe("a heading inside a list item stays in the item", () => {
  const source = "- Revenue\n  ## Detail\n  more text";

  test("the bold line keeps the heading's indentation", () => {
    const lines = headingsAsBold(source).split("\n");
    expect(lines).toContain("  **Detail**");
    expect(lines).not.toContain("**Detail**");
  });

  test("drawn: the list is not ended early, the text after the heading is still in the item", () => {
    const out = html(insightDocument({ summary: source }), "report");
    const list = /<ul[\s\S]*?<\/ul>/.exec(out.slice(out.indexOf("data-distill-insight-summary")));
    expect(list?.[0]).toContain("Revenue");
    expect(list?.[0]).toContain("<strong>Detail</strong>");
    expect(list?.[0]).toContain("more text");
  });
});

describe("markdownPlainText: escapes and single emphasis", () => {
  test("an escaped marker is the character itself", () => {
    expect(markdownPlainText("Up 5\\* vs plan, 100\\% sure \\_x\\_")).toBe(
      "Up 5* vs plan, 100% sure _x_",
    );
  });

  test("`*emphasis*` and `_emphasis_` lose their markers; a lone marker and snake_case stay", () => {
    expect(markdownPlainText("*up* and _down_ with 2 * 3 and snake_case_name")).toBe(
      "up and down with 2 * 3 and snake_case_name",
    );
  });
});

describe("the toggle label is never empty", () => {
  test.each([
    ["an image with no alt text", "![](https://example.com/img.png)"],
    ["an empty code fence", "```\n```"],
    ["only markers", "**__**"],
  ])("%s: the button keeps visible text", (_name, summary) => {
    const button = toggleOf(html(insightDocument({ summary })));
    expect(button).not.toBe("");
    // The name is not only the screen-reader action word: some text is shown.
    const visible = button.replace(/<span class="ds:sr-only">[\s\S]*?<\/span>/, "");
    expect(textOf(visible).trim()).not.toBe("");
  });

  test("the block title is the label when it has one", () => {
    const button = toggleOf(
      html(
        insightDocument({ summary: "![](https://example.com/img.png)" }, { title: "Key point" }),
      ),
    );
    expect(button).toContain("Key point");
  });
});
