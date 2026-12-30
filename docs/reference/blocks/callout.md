<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# `callout` ブロック

注意書きや補足を目立たせるブロック。文章は `body` に書く。（v0.3 から）

下の表のほかに、[ブロックの共通フィールド](../blocks.md) を書ける。

## フィールド

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `type` | `"callout"` | ✓ |  | ブロックの種類 |
| `props` | object | ✓ |  | このブロックの設定 |

## `props`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `tone` | `"info"` \| `"warning"` \| `"success"` |  |  | 意味に合わせた色。`info`・`warning`・`success`。既定 `info` |
| `body` | string | ✓ | 1〜10000 文字 | 本文（1〜10000 文字）。`format` が `markdown` のときは markdown（生の HTML は無効） |
| `format` | `"text"` \| `"markdown"` |  |  | 本文の形式。`text` か `markdown`。省略時は `text` |
| `reviewStatus` | `"ai"` \| `"reviewed"` \| `"edited"` |  |  | 文章の出どころ。`ai` は AI が書いたまま、`reviewed` は人が確認した、`edited` は人が直した。省略時は `ai` |
| `original` | object |  |  | 人が直す前の AI の文章。画面には出さない。20,000 文字を超えると、取り除いて警告する（厳格モードではエラー） |

## `props.original`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `body` | string | ✓ |  | 直す前の本文 |
| `format` | `"text"` \| `"markdown"` |  |  | 直す前の本文の形式 |
