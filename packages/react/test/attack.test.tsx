// Attack forms of the m9.md 3.3 table that the other react tests do not list. The rendered side is
// e2e/tests/m9-attack.spec.ts; the schema side is packages/schema/test/attack.test.ts.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { isAllowedHref } from "../src/blocks/markdown/href.ts";
import { MarkdownContent } from "../src/blocks/markdown/index.tsx";
import { toCsv } from "../src/blocks/table/csv.ts";
import { checkFilterState, type CheckedFilter } from "../src/internal/filter-state.ts";
import { checkImageSrc, parseImageOrigins } from "../src/internal/origin.ts";
import { cssString, pageStyle } from "../src/print/cover/page-style.ts";

describe("URL schemes: a markdown link and an image src", () => {
  const hostile = [
    "JaVaScRiPt:alert(1)",
    "data:image/svg+xml,<svg onload=alert(1)>",
    "\u0001javascript:alert(1)",
    "\\\\evil.example",
    "java\tscript:alert(1)",
    "vbscript:msgbox(1)",
  ];
  const origins = parseImageOrigins(["https://ok.example"]).origins;

  test.each(hostile)("%j is not a link", (url) => {
    expect(isAllowedHref(url)).toBe(false);
  });

  test.each(hostile)("%j is not drawn as an image", (url) => {
    expect(checkImageSrc(url, origins)).toBe("blocked");
  });
});

describe("markdown: entities and comments", () => {
  const render = (content: string) =>
    renderToStaticMarkup(createElement(MarkdownContent, { content }));

  test("an entity-written tag stays text", () => {
    const out = render(
      "&lt;img src=x onerror=alert(1)&gt; &#60;script&#62;alert(1)&#60;/script&#62;",
    );
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<script");
    expect(out).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  test("an HTML comment never becomes a comment node", () => {
    expect(render("a <!-- <img src=x onerror=alert(1)> --> b")).not.toContain("<!--");
    expect(render("<!--\n<script>alert(1)</script>\n-->")).not.toContain("<script");
  });
});

describe("@page text", () => {
  const hostile = '*/ "; } </style> \\ \n';

  test("a comment closer cannot leave the string", () => {
    const out = cssString(hostile);
    expect(out.slice(1, -1)).not.toMatch(/(?<!\\)"|[<>\n]/);
    expect(pageStyle({ reactId: ":r0:", confidentiality: hostile })).not.toContain("</style");
  });
});

describe("filter state ids that name object internals", () => {
  const filters: CheckedFilter[] = [];

  test("__proto__, constructor and prototype are dropped and change no prototype", () => {
    const input = JSON.parse(
      '{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"prototype":"x"}',
    );
    const { values, diagnostics } = checkFilterState(filters, input);
    expect(Object.keys(values)).toEqual([]);
    expect(diagnostics.map((d) => d.code)).toEqual(Array(3).fill("filter_state_unknown"));
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    expect(Object.getPrototypeOf(values)).toBe(Object.prototype);
  });
});

describe("CSV columns named after object internals", () => {
  test("a __proto__ column keeps its header and its values", () => {
    const rows = [JSON.parse('{"__proto__":"a","constructor":"b"}')];
    const csv = toCsv(
      [
        { key: "__proto__", type: "string" },
        { key: "constructor", type: "string" },
      ],
      rows,
    );
    expect(csv).toBe("﻿__proto__,constructor\r\na,b\r\n");
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });
});

// The README's `urlHandler` is what a host copies: the library cannot see a redirect (ADR 0001).
describe("the README urlHandler example", () => {
  const readme = readFileSync(join(import.meta.dir, "../README.md"), "utf8");
  const block = readme
    .split("```")
    .find((part) => part.includes("async function urlHandler")) as string;
  const source = block.slice(
    block.indexOf("async function urlHandler"),
    block.indexOf("const allowedUrls"),
  );

  test("asks fetch to fail on a redirect", async () => {
    const calls: RequestInit[] = [];
    const fetchStub = async (_url: string, init: RequestInit) => {
      calls.push(init);
      return new Response("[]");
    };
    const script = new Bun.Transpiler({ loader: "ts" }).transformSync(source);
    const urlHandler = new Function("fetch", "token", "parseCsv", `${script}; return urlHandler;`)(
      fetchStub,
      "t",
      () => [],
    );
    await urlHandler({ url: "https://api.example.com/reports/sales.json", format: "json" });
    expect(calls.map((init) => init.redirect)).toEqual(["error"]);
  });
});
