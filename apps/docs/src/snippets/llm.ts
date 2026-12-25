import { insightJsonSchema, insightSchema, safeParseDocument } from "@8sk-tty/distill-schema";

/** Your LLM call with structured output. The library never calls an LLM. */
export type Generate = (request: {
  instruction: string;
  input: unknown;
  outputSchema: unknown;
}) => Promise<string>;

export interface Sales {
  month: string;
  amount: number;
}

function parseJsonOrNull(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export async function makeDocument(generate: Generate, rows: Sales[]): Promise<unknown> {
  // The batch computes the numbers; the model only writes the sentences.
  const latest = rows.at(-1) as Sales;

  for (let attempt = 1; attempt <= 3; attempt++) {
    const reply = await generate({
      instruction:
        "渡した値だけを使って考察を書く。計算や推定はしない。要約に「売上はX」の形で金額を書く。",
      input: { latest },
      outputSchema: insightJsonSchema(),
    });
    const insight = insightSchema.safeParse(parseJsonOrNull(reply));
    if (!insight.success) continue;

    // `value` is the number the text states, read from the text, not from the data.
    const stated = /売上は([\d,]+)/.exec(insight.data.summary)?.[1];
    if (stated === undefined) continue;
    const value = Number(stated.replaceAll(",", ""));
    const claims = [{ dataset: "sales", where: { month: latest.month }, field: "amount", value }];
    const document = {
      version: "1",
      meta: { title: "月次レポート", locale: "ja-JP" },
      datasets: {
        sales: {
          type: "inline",
          columns: [
            { key: "month", type: "string" },
            { key: "amount", type: "number" },
          ],
          rows,
        },
      },
      root: {
        id: "root",
        type: "grid",
        children: [
          {
            id: "insight",
            type: "insight",
            props: { ...insight.data, reviewStatus: "ai", claims },
          },
        ],
      },
    };
    // A claim that does not match the data is an error in strict mode.
    const result = safeParseDocument(document, { strict: true });
    if (result.success && result.diagnostics.length === 0) return document;
  }
  throw new Error("考察を作れませんでした");
}
