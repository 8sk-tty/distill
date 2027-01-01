// Runs the code shown on the pages where it can run without a browser. The .tsx snippets are only
// type-checked (`pnpm typecheck`).
import { describe, expect, spyOn, test } from "bun:test";
import type { ResolvedCondition, ResolvedFilter, ResolverQuery } from "@8sk-tty/distill";
import { safeParseDocument } from "@8sk-tty/distill-schema";
import nextDocument from "../src/snippets/next/document.json";
import { makeDocument, type Generate } from "../src/snippets/llm.ts";
import { resolvers } from "../src/snippets/resolvers.ts";
import { checkSize } from "../src/snippets/sizes.ts";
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

  const made = (summary: string, amount = 180, month = "2月") =>
    makeDocument(
      async () => JSON.stringify({ summary, highlights: null, concerns: null }),
      [{ month, amount }],
    );

  test("asks for sentences that name the latest month", async () => {
    let instruction = "";
    await makeDocument(async (request) => {
      instruction = request.instruction;
      return reply;
    }, rows);
    expect(instruction).toContain("「2月の売上はX円でした。」");
  });

  test.each([
    ["another month", "1月の売上は180円でした。"],
    ["the month before", "前月の売上は180円でした。"],
    ["no month", "売上は180円でした。"],
    ["a month named in the middle of a clause", "今年の2月の売上は180円でした。"],
    ["a second sentence about another month", "2月の売上は180でした。1月の売上は180でした。"],
  ])("rejects a sentence about %s", async (_, summary) => {
    await expect(made(summary)).rejects.toThrow();
  });

  test("does not take 11月 for 1月", async () => {
    await expect(made("11月の売上は180円でした。", 180, "1月")).rejects.toThrow();
  });

  test.each([
    ["one sentence", "2月の売上は180円でした。"],
    ["two sentences", "2月の売上は180円でした。2月の売上は180です。"],
    ["a sentence after a comma", "好調で、2月の売上は180でした。"],
    ["a sentence after a line break", "まとめ\n2月の売上は180でした。"],
  ])("accepts %s about the latest month", async (_, summary) => {
    strictlyClean(await made(summary));
  });

  test.each([
    ["a decimal the data does not have", "2月の売上は180.9でした。"],
    ["a scale unit", "2月の売上は180万円でした。"],
    ["a Latin scale unit", "2月の売上は180Mでした。"],
    ["digits split by a stray comma", "2月の売上は180,5でした。"],
    ["a second, different number", "2月の売上は180円です。2月の売上は150円です。"],
  ])("rejects %s", async (_, summary) => {
    await expect(made(summary)).rejects.toThrow();
  });

  test.each([
    ["a decimal", "2月の売上は180.5でした。", 180.5],
    ["thousands separators and 円", "2月の売上は1,234,567円です。", 1234567],
    ["a negative number", "2月の売上は-20、前月より下がりました。", -20],
  ])("accepts %s that matches the data", async (_, summary, amount) => {
    strictlyClean(await made(summary, amount));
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

describe("resolver snippet", () => {
  const query = (extra: Partial<ResolverQuery> = {}): ResolverQuery => ({
    sourceKey: "orders",
    page: 0,
    pageSize: 2,
    purpose: "screen",
    signal: new AbortController().signal,
    ...extra,
  });
  const ids = async (extra: Partial<ResolverQuery>) =>
    (await resolvers.orders(query(extra))).rows.map((row) => row.id);
  const filtered = (condition: ResolvedCondition): ResolvedFilter[] => [
    { id: "f", type: "select", conditions: [condition] },
  ];

  test("returns one page and the total", async () => {
    const result = await resolvers.orders(query({ page: 1 }));
    expect(result.rows).toHaveLength(1);
    expect(result.total).toBe(3);
  });

  test("sorts before it cuts the page", async () => {
    expect(await ids({ sort: [{ field: "amount", dir: "desc" }] })).toEqual(["A-2", "A-3"]);
  });

  test.each<[string, ResolvedCondition, string[]]>([
    ["eq", { field: "amount", op: "eq", value: 150 }, ["A-3"]],
    ["in", { field: "id", op: "in", value: ["A-1", "A-3"] }, ["A-1", "A-3"]],
    ["contains", { field: "id", op: "contains", value: "a-2" }, ["A-2"]],
  ])("filters with %s and counts what is left", async (_, condition, expected) => {
    const filters = filtered(condition);
    expect(await ids({ filters })).toEqual(expected);
    expect((await resolvers.orders(query({ filters }))).total).toBe(expected.length);
  });

  test("refuses a field or a condition it does not know", async () => {
    const sort = [{ field: "secret", dir: "asc" as const }];
    await expect(resolvers.orders(query({ sort }))).rejects.toThrow();
    for (const condition of [
      { field: "secret", op: "eq" as const, value: 1 },
      { field: "amount", op: "range" as const, value: { gte: "2026-01-01" } },
    ])
      await expect(resolvers.orders(query({ filters: filtered(condition) }))).rejects.toThrow();
  });
});

test("the document of the Next.js snippet is clean in strict mode", () => {
  strictlyClean(nextDocument);
});

describe("a document over a recommended size", () => {
  const blocks = (n: number) => ({
    version: "1",
    meta: { title: "t" },
    datasets: {},
    root: {
      id: "root",
      type: "grid",
      children: Array.from({ length: n - 1 }, (_, i) => ({
        id: `b${i}`,
        type: "markdown",
        props: { content: "a" },
      })),
    },
  });

  test("passes the check of a batch, which prints the warning", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      check(blocks(500));
      expect(warn).not.toHaveBeenCalled();
      check(blocks(501));
      expect(warn.mock.calls).toEqual([[expect.stringContaining("blocks_over_recommended")]]);
    } finally {
      warn.mockRestore();
    }
  });

  test("is refused by a batch that checks the size", () => {
    expect(() => checkSize(blocks(500))).not.toThrow();
    expect(() => checkSize(blocks(501))).toThrow("recommended 500");
  });
});
