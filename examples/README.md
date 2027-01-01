# バッチ側のサンプル

集計済みの CSV と、保存しておいた考察の文章から、Distill の文書（JSON）を作る例です。

| サンプル | 内容 |
|---|---|
| `batch-node` | Node。`@8sk-tty/distill-schema` だけで組み立てて検証します |
| `batch-python` | Python の標準ライブラリだけで同じ文書を作り、`batch-node/validate.mjs` で検証します |

## 実行

サンプルはビルドした schema パッケージを読むので、先に `pnpm build` を実行します。

```sh
pnpm install --frozen-lockfile
pnpm build
node examples/batch-node/build.mjs       # examples/batch-node/out/document.json
python3 examples/batch-python/build.py   # examples/batch-python/out/document.json
node examples/batch-node/validate.mjs <file>
```

- どちらも `--csv`・`--insight`・`--claims`・`--out` で入力と出力を変えられます。既定の入力は `batch-node/data/` です。
- 実行の最初に `--out` のファイルを削除します。エラーの診断や入力の誤りがあると、一覧を出して終了コード 1 で終わり、文書は残りません（前回の文書も残りません）。警告だけなら、一覧を出して文書を書きます。入力のファイルを `--out` に指定しないでください。
- オプションの書き間違いは、削除の前に止まります。前回の文書が残るので、バッチでは終了コードを必ず確かめます（0 以外は失敗。このとき Python は 2 です）。
- `month` は月の初日（`YYYY-MM-01`）で、上の行より後の月を書きます。月が抜けていてもかまいません。
- KPI の前月比は、直前の行が暦の上の前の月で、その合計が 0 より大きいときだけ付けます。
- `claims.json` の各項目は `month`・`field`・`value` が必須で、`text` と `tolerance`（許す差の絶対値）は省略できます。ほかのキーは入力の誤りです。
- 厳格モードでも、データの行の値が列の型に合うかは検証しません。数値の列は、CSV を読むときにサンプルが確かめます。
- CSV の解析は、値に `,` と引用符を含まない前提の簡単なものです。
- テスト（`pnpm --filter distill-example-batch-node test`）には `python3` が必要です。テストはビルドせずに、schema パッケージのソースを読みます。

## LLM と組み合わせる

考察の文章を LLM に書かせるときは、次の 4 つを守ります。

1. `insightJsonSchema()`（`insightSchema` の JSON Schema）を、LLM の構造化出力の機能に渡します。
2. 返った JSON を `insightSchema` で検証し、失敗したら作り直します。
3. 数値を LLM に計算させません。集計済みの値を渡し、文章だけを書かせます。
4. 文章に書いた数値は、`claims` でデータと照合します。

疑似コード（`llm.generate` は使う LLM の呼び出しに置き換えます。ライブラリは LLM を呼びません）:

```js
import { insightJsonSchema, insightSchema, safeParseDocument } from "@8sk-tty/distill-schema";

const facts = aggregate(rows); // 合計・前月比などはバッチで計算する

for (let attempt = 1; attempt <= 3; attempt++) {
  const reply = await llm.generate({
    instruction: "渡した値だけを使って考察を書く。計算や推定はしない。",
    input: facts,
    outputSchema: insightJsonSchema(),
  });
  const insight = insightSchema.safeParse(parseJsonOrNull(reply));
  if (!insight.success) continue;

  const claims = claimsFor(insight.data, facts); // 文章が挙げた数値の一覧
  const document = buildDocument(rows, { ...insight.data, reviewStatus: "ai", claims });
  const result = safeParseDocument(document, { strict: true });
  // 警告では作り直さない。照合できなかった数値だけは、警告でも使わない
  const failed = result.diagnostics.some(
    (d) => d.severity === "error" || d.code === "claim_unverifiable",
  );
  if (result.success && !failed) return document;
}
throw new Error("考察を作れませんでした");
```

- `insightSchema` に `claims` はありません。`claims` はバッチが組み立てます（このサンプルでは `claims.json`）。
- `claims` は、書いた数値とデータを比べます。文章そのものは読まないので、`claims` に挙げていない数値は照合されません。
- `claims` の `value` には、データからではなく、文章に書いてある数値を入れます。データの値を入れると、照合が必ず通ります。
