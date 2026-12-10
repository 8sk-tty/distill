<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# `insight` ブロック

考察（まとめ・良い点・懸念点）のブロック。LLM に `props` を生成させるときは `insightSchema` を使う。

下の表のほかに、[ブロックの共通フィールド](../blocks.md) を書ける。

## フィールド

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `type` | `"insight"` | ✓ |  | ブロックの種類 |
| `props` | object | ✓ |  | このブロックの設定 |

## `props`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `summary` | string | ✓ |  | まとめの文章 |
| `highlights` | object[] \| null |  |  | 良い点の一覧。省略か `null` でもよい |
| `concerns` | object[] \| null |  |  | 懸念点の一覧。省略か `null` でもよい |

## `props.highlights[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `text` | string | ✓ |  | 良い点の文章 |

## `props.concerns[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `text` | string | ✓ |  | 懸念点の文章 |
