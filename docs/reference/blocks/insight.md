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
| `format` | `"text"` \| `"markdown"` |  |  | 文章の形式。`text` は文字のまま、`markdown` は markdown として表示する（生の HTML は無効）。省略時は `text` |
| `refs` | object[] |  | 10 件以下 | この考察の根拠にしたブロック（10 件まで）。文書に無い `blockId` は、取り除いて `insight_ref_not_found` を出す（厳格モードではエラー） |
| `reviewStatus` | `"ai"` \| `"reviewed"` \| `"edited"` |  |  | 文章の出どころ。`ai` は AI が書いたまま、`reviewed` は人が確認した、`edited` は人が直した。省略時は `ai` |
| `original` | object |  |  | 人が直す前の AI の文章。`reviewStatus` が `edited` のときの記録で、画面には出さない。文字数の合計が 20,000 を超えると、取り除いて警告する（厳格モードではエラー） |

## `props.highlights[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `text` | string | ✓ |  | 良い点の文章 |

## `props.concerns[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `text` | string | ✓ |  | 懸念点の文章 |

## `props.refs[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `blockId` | string | ✓ | 1 文字以上 | 根拠にしたブロックの `id` |
| `label` | string |  | 1〜100 文字 | リンクの表示名（1〜100 文字）。省略時はそのブロックの `title` |

## `props.original`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `summary` | string | ✓ |  | 直す前のまとめ |
| `highlights` | object[] \| null |  |  | 直す前の良い点 |
| `concerns` | object[] \| null |  |  | 直す前の懸念点 |
| `format` | `"text"` \| `"markdown"` |  |  | 直す前の文章の形式 |

## `props.original.highlights[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `text` | string | ✓ |  | 直す前の良い点の文章 |

## `props.original.concerns[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `text` | string | ✓ |  | 直す前の懸念点の文章 |
