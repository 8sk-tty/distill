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

// A number is read whole (sign, thousands separators, decimals), and only 円, です, でした, 、, 。
// or the end may follow it. Anything else (万, M, another digit) would change what it says.
const NUMBER = /^(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?=円?(?:です|でした|、|。|$))/;

/** The number after every 「売上は」, or nothing when one of them cannot be read. */
function statedAmounts(text: string): number[] | undefined {
  const [, ...rests] = text.split("売上は");
  const numbers = rests.map((rest) => NUMBER.exec(rest)?.[1]);
  if (numbers.length === 0 || numbers.includes(undefined)) return undefined;
  return numbers.map((n) => Number(n?.replaceAll(",", "")));
}

export async function makeDocument(generate: Generate, rows: Sales[]): Promise<unknown> {
  // The batch computes the numbers; the model only writes the sentences.
  const latest = rows.at(-1) as Sales;

  for (let attempt = 1; attempt <= 3; attempt++) {
    const reply = await generate({
      instruction:
        "渡した値だけを使って考察を書く。計算や推定はしない。要約では金額を「売上はX円でした。」の形で書く。",
      input: { latest },
      outputSchema: insightJsonSchema(),
    });
    const insight = insightSchema.safeParse(parseJsonOrNull(reply));
    if (!insight.success) continue;

    // Each `value` is a number the summary states, read from the text, not from the data.
    const stated = statedAmounts(insight.data.summary);
    if (stated === undefined) continue;
    const where = { month: latest.month };
    const claims = stated.map((value) => ({ dataset: "sales", where, field: "amount", value }));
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
