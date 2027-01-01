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

/**
 * The number after every 「売上は」, or nothing when one of them cannot be read, or is not written
 * as 「<month>の売上は」 at the start of a clause (it might be about another month).
 */
function statedAmounts(text: string, month: string): number[] | undefined {
  const parts = text.split("売上は");
  const subject = `${month}の`;
  // What comes before the month: nothing, 。、 or a line break, so that 11月 does not pass for 1月.
  const named = parts
    .slice(0, -1)
    .every(
      (before) =>
        before.endsWith(subject) && /(^|[。、\n])$/.test(before.slice(0, -subject.length)),
    );
  if (!named) return undefined;
  const numbers = parts.slice(1).map((rest) => NUMBER.exec(rest)?.[1]);
  if (numbers.length === 0 || numbers.includes(undefined)) return undefined;
  return numbers.map((n) => Number(n?.replaceAll(",", "")));
}

export async function makeDocument(generate: Generate, rows: Sales[]): Promise<unknown> {
  // The batch computes the numbers; the model only writes the sentences.
  const latest = rows.at(-1) as Sales;

  for (let attempt = 1; attempt <= 3; attempt++) {
    const reply = await generate({
      instruction: `渡した値だけを使って考察を書く。計算や推定はしない。要約では金額を「${latest.month}の売上はX円でした。」の形で書く。`,
      input: { latest },
      outputSchema: insightJsonSchema(),
    });
    const insight = insightSchema.safeParse(parseJsonOrNull(reply));
    if (!insight.success) continue;

    // Each `value` is a number the summary states, read from the text, not from the data.
    const stated = statedAmounts(insight.data.summary, latest.month);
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
    // A claim that does not match the data is an error in strict mode. One that could not be compared is a
    // warning, and its number is not used either. Other warnings, such as the size, are no reason to retry.
    const result = safeParseDocument(document, { strict: true });
    const failed = result.diagnostics.some(
      (d) => d.severity === "error" || d.code === "claim_unverifiable",
    );
    if (result.success && !failed) return document;
  }
  throw new Error("考察を作れませんでした");
}
