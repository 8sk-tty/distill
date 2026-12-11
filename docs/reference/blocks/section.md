<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# `section` ブロック

見出しを持つ章のコンテナ。子は grid と同じ 12 列のグリッドに並べる。root には置けない。（v0.2 から）

下の表のほかに、[ブロックの共通フィールド](../blocks.md) を書ける。

## フィールド

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `title` | string |  |  | 章の見出し。番号は自動で付くので書かない。`title` の無い section には番号が付かない |
| `type` | `"section"` | ✓ |  | ブロックの種類 |
| `props` | object |  |  | このブロックの設定 |
| `children` | [ブロック](../blocks.md)[] | ✓ |  | 章の中のブロック |

## `props`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `numbered` | boolean |  |  | 見出しに番号（1、1.1 …）を付ける。既定 `true` |
