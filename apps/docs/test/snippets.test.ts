// Runs the code shown on the pages where it can run without a browser. The .tsx snippets are only
// type-checked (`pnpm typecheck`).
import { describe, expect, test } from "bun:test";
import { safeParseDocument } from "@8sk-tty/distill-schema";
import nextDocument from "../src/snippets/next/document.json";
import { makeDocument, type Generate } from "../src/snippets/llm.ts";
import { resolvers } from "../src/snippets/resolvers.ts";
import { check } from "../src/snippets/validate.ts";

const strictlyClean = (document: unknown) => {
  const result = safeParseDocument(document, { strict: true });
  expect(result.diagnostics).toEqual([]);
  expect(result.success).toBe(true);
};

const rows = [
  { month: "1月", amount: 120 },
  { month: "2月", amount: 180 },
];
const reply = JSON.stringify({
  summary: "2月の売上は180でした。",
  highlights: null,
  concerns: null,
});

describe("LLM snippet", () => {
  test("builds a document that strict mode accepts", async () => {
    strictlyClean(await makeDocument(async () => reply, rows));
  });

  test("asks again after a reply that is not the schema", async () => {
    const replies = ["not JSON", "{}", reply];
    let calls = 0;
    const generate: Generate = async () => replies[calls++] as string;
    strictlyClean(await makeDocument(generate, rows));
    expect(calls).toBe(3);
  });

  test("does not accept a number in the text that differs from the data", async () => {
    const wrong = reply.replace("180", "200");
    await expect(makeDocument(async () => wrong, rows)).rejects.toThrow();
  });

  test("gives up after three replies", async () => {
    let calls = 0;
    const generate: Generate = async () => {
      calls++;
      return "{}";
    };
    await expect(makeDocument(generate, rows)).rejects.toThrow();
    expect(calls).toBe(3);
  });
});

test("the validation snippet returns a clean document and throws on a broken one", () => {
  expect(check(nextDocument)).toBe(nextDocument);
  expect(() => check({ version: "1" })).toThrow();
});

test("the resolver snippet returns one page and the total", async () => {
  const signal = new AbortController().signal;
  const result = await resolvers.orders({
    sourceKey: "orders",
    page: 1,
    pageSize: 2,
    purpose: "screen",
    signal,
  });
  expect(result.rows).toHaveLength(1);
  expect(result.total).toBe(3);
});

test("the document of the Next.js snippet is clean in strict mode", () => {
  strictlyClean(nextDocument);
});
