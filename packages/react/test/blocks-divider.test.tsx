// The divider block (m3.md §3.7): a plain <hr> without a label, a named separator with one.
import { describe, expect, test } from "bun:test";
import { Divider } from "../src/blocks/divider/index.tsx";
import { makeProps, render } from "./blocks-simple-helpers.tsx";

type Props = Parameters<typeof Divider>[0]["block"]["props"];
const divider = (props: Props, options?: Parameters<typeof makeProps>[1]) =>
  render(<Divider {...makeProps(props, options)} />);

describe("divider", () => {
  test("without a label it is an <hr>", () => {
    for (const props of [undefined, {}, { label: undefined }] as Props[]) {
      const out = divider(props);
      expect(out).toMatch(/^<hr /);
      expect(out).not.toContain("role=");
    }
  });

  test("a label of spaces counts as no label", () => {
    expect(divider({ label: "   " })).toMatch(/^<hr /);
  });

  test("with a label: role=separator named by the label, the text between two lines", () => {
    const out = divider({ label: "Section two" });
    expect(out).toContain('role="separator"');
    expect(out).toContain('aria-label="Section two"');
    expect(out).not.toContain("<hr");
    const [before, after] = out.split(">Section two<");
    expect(before).toContain('aria-hidden="true"');
    expect(after).toContain('aria-hidden="true"');
    expect(out).toContain('dir="auto"');
  });

  test("the label is text, never markup", () => {
    const out = divider({ label: "<img src=x onerror=alert(1)>" });
    expect(out).not.toContain("<img");
    expect(out).toContain("&lt;img");
  });

  test("the line is a border (it prints without background colours) and nothing forces a page break", () => {
    for (const target of ["screen", "print"] as const) {
      const out = divider({ label: "A" }, { target });
      expect(out).toContain("ds:border-t");
      expect(out).not.toMatch(/break-(before|after)-page|ds:break-before|ds:break-after/);
    }
    expect(divider(undefined)).toContain("ds:border-t");
  });

  test("the lines use the theme border variable", () => {
    expect(divider({ label: "A" })).toContain("--ds-border");
  });
});
