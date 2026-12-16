/**
 * The insight's `format: "markdown"` text (blocks/insight/markdown-text.ts, and the `headingsAsBold` variant
 * of the shared markdown part) and where it shows: `markdownPlainText` (the label of the dashboard toggle
 * button, and its fallback when nothing is left) and the summary drawn below it, where a heading is a bold
 * paragraph made by the markdown part itself, not by rewriting the source.
 *
 * Each case is a way the text used to get CommonMark wrong: a `<` that is not a tag, an inline
 * triple-backtick span taken for a code fence, a heading inside a list item pulled out of the list, escapes
 * and single emphasis that stayed in the label, table, rule and setext syntax in the label, `**` or `__`
 * stripped from code and names, and a summary that flattens to nothing.
 */
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { markdownPlainText } from "../src/blocks/insight/markdown-text.ts";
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
// The rendered summary of an expanded insight (report mode shows it in full).
const summaryOf = (summary: string) => {
  const out = html(insightDocument({ summary }), "report");
  return out.slice(out.indexOf("data-distill-insight-summary"));
};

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

  test("drawn: the later heading is still a bold line", () => {
    expect(summaryOf(source)).toContain("<strong>Next steps</strong>");
  });

  test("a real fence still hides its heading-like lines, with or without an info string", () => {
    for (const open of ["```", "```js", "~~~", "  ```"]) {
      // The closing fence is the bare run of fence characters (an info string only goes on the opening one).
      const close = open.trim().slice(0, 3);
      const out = summaryOf(`${open}\n# not a heading\n${close}\n# real`);
      expect(out).toMatch(/<pre[\s\S]*# not a heading[\s\S]*<\/pre>/);
      expect(out).toContain("<strong>real</strong>");
      expect(out).not.toContain("<strong># not a heading");
    }
  });
});

describe("a heading inside a list item stays in the item", () => {
  const source = "- Revenue\n  ## Detail\n  more text";

  test("drawn: the list is not ended early, the text after the heading is still in the item", () => {
    const list = /<ul[\s\S]*?<\/ul>/.exec(summaryOf(source));
    expect(list?.[0]).toContain("Revenue");
    expect(list?.[0]).toContain("<strong>Detail</strong>");
    expect(list?.[0]).toContain("more text");
  });
});

// A heading is drawn by the shared markdown part (`headingsAsBold` variant: a paragraph with a strong
// inside, no `<h1>`..`<h6>`), so its text is parsed once, by the real parser, and never rewritten first.
describe("a heading is bold text drawn by the markdown part, not rewritten text", () => {
  test("a code span in a heading keeps every character and stays code", () => {
    expect(summaryOf("## Use `a**b` today")).toMatch(
      /<strong>Use <code[^>]*>a\*\*b<\/code> today<\/strong>/,
    );
  });

  test("a power in a heading keeps its stars", () => {
    expect(summaryOf("## Size 2**10 bytes")).toContain("<strong>Size 2**10 bytes</strong>");
  });

  test("a heading that ends in a backslash is bold, with no literal asterisks", () => {
    const out = summaryOf("## C:\\path\\");
    expect(out).toContain("<strong>C:\\path\\</strong>");
    expect(textOf(out)).not.toContain("*");
  });

  test("a lone `*` or `_` in a heading cannot break the bold", () => {
    const out = summaryOf("## 5 * 3 and a_b\n\ntext");
    expect(out).toContain("<strong>5 * 3 and a_b</strong>");
    expect(out).toContain("text");
  });

  test("emphasis inside a heading is drawn as emphasis, the heading stays bold", () => {
    const out = summaryOf("## **Big** news");
    expect(out).toContain("<strong><strong>Big</strong> news</strong>");
  });

  test("every heading form is bold text: closing hashes, underlined, in a quote; no <h1>..<h6>", () => {
    const out = summaryOf("## Sales ##\n\nUnderlined\n===\n\n> ## Quoted\n\n###### Deep");
    for (const text of ["Sales", "Underlined", "Quoted", "Deep"])
      expect(out).toContain(`<strong>${text}</strong>`);
    expect(out).not.toMatch(/<h[1-6][\s>]/);
    expect(out).not.toContain("#");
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

describe("markdownPlainText: only real emphasis pairs go, and nothing inside a code span", () => {
  test("a lone `**`, `__init__`, a power and snake_case keep every character", () => {
    for (const text of [
      "Use __init__ here",
      "Size 2**10 bytes",
      "a ** b and c __ d",
      "call snake_case_name and __main__ now",
    ])
      expect(markdownPlainText(text)).toBe(text);
  });

  test("a code span is left as it is, its markers and escapes included", () => {
    expect(markdownPlainText("Use `a**b` and `__x__` and `a\\*b` and `[t](u)` here")).toBe(
      "Use a**b and __x__ and a\\*b and [t](u) here",
    );
  });

  test("a real pair goes, nested and strikethrough too", () => {
    expect(markdownPlainText("**bold** and __two words__ and ~~gone~~ and *up* and _down_")).toBe(
      "bold and two words and gone and up and down",
    );
    expect(markdownPlainText("***both*** and **a *b* c**")).toBe("both and a b c");
  });

  test("a heading's emphasis and a link label go, and so do markers left alone on a line", () => {
    expect(markdownPlainText("**__**")).toBe("");
    expect(markdownPlainText("## **Big** [news](https://example.com)")).toBe("Big news");
  });
});

describe("markdownPlainText: table, rule, setext and closing-hash syntax is not text", () => {
  test("a GFM table keeps its cells, not its pipes or delimiter row", () => {
    expect(markdownPlainText("| a | b |\n|---|---|\n| 1 | 2 |")).toBe("a b 1 2");
    expect(markdownPlainText("a | b\n:--|--:\n1 | 2\n\nafter | the table")).toBe(
      "a b 1 2 after | the table",
    );
    expect(markdownPlainText("| x \\| y |\n|---|\n| 1 |")).toBe("x | y 1");
  });

  test("a pipe outside a table is text", () => {
    expect(markdownPlainText("run a | b now")).toBe("run a | b now");
  });

  test("thematic breaks and setext underlines go, their text stays", () => {
    expect(markdownPlainText("Intro\n\n---\n\nMid\n\n***\n\n___\n\n- - -\nEnd")).toBe(
      "Intro Mid End",
    );
    expect(markdownPlainText("Title\n===\nSub\n---\ntext")).toBe("Title Sub text");
  });

  test("a closing run of hashes goes; `C#` and a hashtag stay; an empty heading is empty", () => {
    expect(markdownPlainText("## Sales ##")).toBe("Sales");
    expect(markdownPlainText("# Done #   ")).toBe("Done");
    expect(markdownPlainText("## C#")).toBe("C#");
    expect(markdownPlainText("#hashtag")).toBe("#hashtag");
    expect(markdownPlainText("##")).toBe("");
  });

  test("a heading inside a list item or a quote is flattened too", () => {
    expect(markdownPlainText("- ## in list\n> # quoted")).toBe("in list quoted");
  });

  test("the toggle button of a summary with a table shows no pipe or delimiter", () => {
    const button = toggleOf(
      html(insightDocument({ summary: "## Sales ##\n\n| a | b |\n|---|---|\n| 1 | 2 |" })),
    );
    expect(textOf(button)).toContain("Sales a b 1 2");
    expect(textOf(button)).not.toMatch(/[|]|---|##/);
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
