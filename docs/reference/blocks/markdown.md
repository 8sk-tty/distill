<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# `markdown` ブロック

markdown の文章を表示するブロック。

下の表のほかに、[ブロックの共通フィールド](../blocks.md) を書ける。

## フィールド

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `type` | `"markdown"` | ✓ |  | ブロックの種類 |
| `props` | object | ✓ |  | このブロックの設定 |

## `props`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `content` | string | ✓ |  | markdown の本文。生の HTML は無効で、画像は使えない。リンクは http・https・mailto だけ |
