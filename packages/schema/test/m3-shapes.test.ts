import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import {
  documentSchema,
  safeParseDocument,
  toJSONSchema,
  type BlockNode,
  type ApplyBlockEditResult,
  type BlockEdit,
  type DiagnosticCode,
  type DocumentTheme,
  type PalettePreset,
  type ReviewStatus,
} from "../src/index.ts";
import { COLOR_PATTERN } from "../src/theme.ts";
import { IMAGE_SRC_MAX } from "../src/blocks/props.ts";

// M3 C1a: shape rules whose limits are easier to state in code than in fixture files.
const zod = documentSchema();
const validate = new Ajv2020({ allErrors: true, validateFormats: false }).compile(toJSONSchema());

function doc(extra: object, child?: object) {
  return {
    version: "1",
    meta: { title: "t" },
    ...extra,
    root: { id: "root", type: "grid", children: child ? [child] : [] },
  };
}

/** Zod (strict) and Ajv must give the same answer. */
function verdict(input: unknown): boolean {
  const z = zod.safeParse(input).success;
  const a = validate(input) as boolean;
  expect({ zod: z, ajv: a }).toEqual({ zod: z, ajv: z });
  return z;
}

const image = (src: string, alt = "x") => doc({}, { id: "i", type: "image", props: { src, alt } });
const withSource = (source: string) =>
  doc({}, { id: "a", type: "markdown", props: { content: "x" }, source });
const withFootnote = (footnote: string) =>
  doc({}, { id: "a", type: "markdown", props: { content: "x" }, footnote });

describe("colour strings (m3.md §3.1)", () => {
  const palette = (...colors: string[]) => doc({ theme: { palette: colors } });

  test("the Zod schema and the JSON Schema share one regex", () => {
    const patterns: string[] = [];
    const visit = (node: unknown): void => {
      if (typeof node !== "object" || node === null) return;
      const n = node as Record<string, unknown>;
      if (typeof n.pattern === "string") patterns.push(n.pattern);
      for (const v of Object.values(n)) visit(v);
    };
    visit((toJSONSchema() as { properties: Record<string, unknown> }).properties.theme);
    expect(patterns).toEqual([COLOR_PATTERN.source]);
    expect(COLOR_PATTERN.source).toBe("^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$");
  });

  test.each(["#abc", "#ABC", "#a1B2c3", "#000000", "#fff"])("accepts %s", (color) => {
    expect(verdict(palette(color))).toBe(true);
  });

  test.each([
    "red",
    "#abcd",
    "#abcde",
    "#abcdefg",
    "abc",
    "#ggg",
    "#fff;",
    " #fff",
    "#fff\n",
    "rgb(0,0,0)",
    "var(--x)",
    "red; background:url(https://evil.example/x)",
    "",
  ])("rejects %j", (color) => {
    expect(verdict(palette(color))).toBe(false);
  });

  test("a palette has 1 to 12 colours", () => {
    expect(verdict(palette())).toBe(false);
    expect(verdict(palette(...Array<string>(12).fill("#fff")))).toBe(true);
    expect(verdict(palette(...Array<string>(13).fill("#fff")))).toBe(false);
  });

  test("the only preset is default", () => {
    expect(verdict(doc({ theme: { palette: "default" } }))).toBe(true);
    expect(verdict(doc({ theme: { palette: "ocean" } }))).toBe(false);
    expect(verdict(doc({ theme: { colorScheme: "sepia" } }))).toBe(false);
    expect(verdict(doc({ theme: { "x-a": 1 } }))).toBe(false);
  });
});

describe("image src (m3.md §3.6)", () => {
  const png = "data:image/png;base64,iVBORw0KGgo=";

  test.each([
    png,
    "data:image/jpeg;base64,/9j/4AAQ",
    "data:image/webp;base64,UklGRg==",
    "data:image/gif;base64,R0lGODlh",
    "https://example.com/a.png",
    "https://cdn.example.com/a/b?c=d&e=f#g",
  ])("accepts %j", (src) => {
    expect(verdict(image(src))).toBe(true);
  });

  test.each([
    "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
    "data:image/svg+xml,<svg/>",
    "data:image/png,rawbytes",
    "data:text/html;base64,PGI+",
    "data:image/png;base64,",
    "data:image/png;base64,@@@@",
    "http://example.com/a.png",
    "//example.com/a.png",
    "/a.png",
    "./a.png",
    "a.png",
    "javascript:alert(1)",
    "ftp://example.com/a.png",
    "https://",
    "https://example.com/a b.png",
    " https://example.com/a.png",
    "https://example.com/a.png\n",
    "",
  ])("rejects %j", (src) => {
    expect(verdict(image(src))).toBe(false);
  });

  test("src is at most 3,000,000 characters", () => {
    const prefix = "data:image/png;base64,";
    expect(IMAGE_SRC_MAX).toBe(3_000_000);
    expect(verdict(image(prefix + "A".repeat(IMAGE_SRC_MAX - prefix.length)))).toBe(true);
    expect(verdict(image(prefix + "A".repeat(IMAGE_SRC_MAX - prefix.length + 1)))).toBe(false);
  });

  test("alt may be empty but at most 500 characters; caption 1 to 500", () => {
    const withProps = (props: object) =>
      doc({}, { id: "i", type: "image", props: { src: png, alt: "x", ...props } });
    expect(verdict(image(png, ""))).toBe(true);
    expect(verdict(withProps({ alt: "a".repeat(500) }))).toBe(true);
    expect(verdict(withProps({ alt: "a".repeat(501) }))).toBe(false);
    expect(verdict(withProps({ caption: "" }))).toBe(false);
    expect(verdict(withProps({ caption: "a".repeat(500) }))).toBe(true);
    expect(verdict(withProps({ caption: "a".repeat(501) }))).toBe(false);
    expect(verdict(withProps({ width: 10_000, height: 1 }))).toBe(true);
    expect(verdict(withProps({ width: 10_001 }))).toBe(false);
    expect(verdict(withProps({ height: 0 }))).toBe(false);
  });

  test("alt is required", () => {
    expect(verdict(doc({}, { id: "i", type: "image", props: { src: png } }))).toBe(false);
  });
});

describe("source and footnote (m3.md §3.8)", () => {
  test("source is one line of 1 to 300 characters, counted as code points", () => {
    expect(verdict(withSource("Sales DB"))).toBe(true);
    expect(verdict(withSource(""))).toBe(false);
    expect(verdict(withSource("a".repeat(300)))).toBe(true);
    expect(verdict(withSource("a".repeat(301)))).toBe(false);
    // 300 emoji are 600 UTF-16 code units but 300 characters.
    expect(verdict(withSource("🌏".repeat(300)))).toBe(true);
    expect(verdict(withSource("🌏".repeat(301)))).toBe(false);
  });

  test.each(["a\nb", "a\rb", "a\tb", "a\u0000b", "a‮b", "a⁦b", "a‏b", "a b"])(
    "source rejects %j",
    (source) => {
      expect(verdict(withSource(source))).toBe(false);
    },
  );

  test("footnote is 1 to 1,000 characters and may contain line feeds", () => {
    expect(verdict(withFootnote("one\ntwo"))).toBe(true);
    expect(verdict(withFootnote(""))).toBe(false);
    expect(verdict(withFootnote("a".repeat(1000)))).toBe(true);
    expect(verdict(withFootnote("a".repeat(1001)))).toBe(false);
    expect(verdict(withFootnote("🌏".repeat(1000)))).toBe(true);
    expect(verdict(withFootnote("🌏".repeat(1001)))).toBe(false);
  });

  test.each(["a\rb", "a\tb", "a\u0000b", "a‮b", "a b"])("footnote rejects %j", (footnote) => {
    expect(verdict(withFootnote(footnote))).toBe(false);
  });
});

describe("text limits counted as code points", () => {
  const callout = (props: object) => doc({}, { id: "c", type: "callout", props });
  test("callout body is 1 to 10,000 characters", () => {
    expect(verdict(callout({ body: "" }))).toBe(false);
    expect(verdict(callout({ body: "🌏".repeat(10_000) }))).toBe(true);
    expect(verdict(callout({ body: "🌏".repeat(10_001) }))).toBe(false);
  });
});

describe("a shape-invalid transform drops only the transform", () => {
  const badTransform = { limit: 0 };
  const leaf = { id: "leaf", type: "markdown", props: { content: "x" } };
  const containers: Record<string, object> = {
    grid: { id: "c", type: "grid", transform: badTransform, children: [leaf] },
    stack: { id: "c", type: "stack", transform: badTransform, children: [leaf] },
    section: { id: "c", type: "section", transform: badTransform, children: [leaf] },
    switch: {
      id: "c",
      type: "switch",
      props: { control: "tabs" },
      transform: badTransform,
      children: [{ ...leaf, title: "tab" }],
    },
  };
  const ids = (node: BlockNode, out: string[] = []): string[] => {
    if (node.status === "ok") {
      out.push(node.block.id);
      for (const c of node.children) ids(c, out);
    }
    return out;
  };
  for (const [name, container] of Object.entries(containers)) {
    test(`${name}: the container and its children are kept`, () => {
      const r = safeParseDocument(doc({}, container));
      if (!r.success) throw new Error("document failed");
      expect(ids(r.document.root)).toEqual(["root", "c", "leaf"]);
      expect(r.diagnostics.map((d) => [d.code, d.severity, d.path])).toEqual([
        ["field_dropped", "warning", ["root", "children", 0, "transform"]],
      ]);
    });
  }
  test("strict mode does not repair: the container is invalid", () => {
    const r = safeParseDocument(doc({}, containers.grid), { strict: true });
    if (!r.success) throw new Error("document failed");
    expect(r.diagnostics.map((d) => [d.code, d.severity])).toEqual([["block_invalid", "error"]]);
  });
});

describe("type-only exports", () => {
  test("the M3 types and diagnostic codes compile", () => {
    const status: ReviewStatus = "edited";
    const preset: PalettePreset = "default";
    const theme: DocumentTheme = { palette: preset, colorScheme: "auto" };
    const edit: BlockEdit = { op: "markReviewed", blockId: "a" };
    const edits: BlockEdit[] = [
      edit,
      { op: "restoreOriginal", blockId: "a" },
      { op: "edit", blockId: "a", callout: { body: "x" } },
      { op: "edit", blockId: "a", insight: { summary: "s", highlights: [], concerns: [] } },
    ];
    const results: ApplyBlockEditResult[] = [
      { ok: true, document: {}, changed: false, warnings: ["original_not_kept"] },
      { ok: false, reason: "no_original" },
    ];
    const codes: DiagnosticCode[] = [
      "insight_ref_not_found",
      "transform_invalid",
      "conditional_format_invalid",
      "chart_option_ignored",
    ];
    expect([status, theme, edits.length, results.length, codes.length]).toEqual([
      "edited",
      { palette: "default", colorScheme: "auto" },
      4,
      2,
      4,
    ]);
  });
});
