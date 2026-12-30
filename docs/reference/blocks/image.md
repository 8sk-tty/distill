<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# `image` ブロック

画像のブロック。`src` は `data:image/(png|jpeg|webp|gif);base64,…` か `https://…` だけ。SVG・http・相対パスは使えない。（v0.3 から）

下の表のほかに、[ブロックの共通フィールド](../blocks.md) を書ける。

## フィールド

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `type` | `"image"` | ✓ |  | ブロックの種類 |
| `props` | object | ✓ |  | このブロックの設定 |

## `props`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `src` | string | ✓ | 1〜3000000 文字 | 画像の場所。base64 の data URI か https の URL（3000000 文字まで） |
| `alt` | string | ✓ | 500 文字以下 | 画像の説明文（0〜500 文字）。飾りの画像は空の文字列にする |
| `caption` | string |  | 1〜500 文字 | 画像の下に出す説明（1〜500 文字） |
| `width` | integer |  | 1〜10000 | 表示する幅（px、1〜10000）。省略時は画像の幅 |
| `height` | integer |  | 1〜10000 | 表示する高さ（px、1〜10000）。省略時は画像の高さ |
