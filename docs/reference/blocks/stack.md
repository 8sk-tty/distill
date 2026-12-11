<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# `stack` ブロック

子のブロックを縦か横に並べるコンテナ。子の `colSpan` は無視する。root には置けない。（v0.2 から）

下の表のほかに、[ブロックの共通フィールド](../blocks.md) を書ける。

## フィールド

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `type` | `"stack"` | ✓ |  | ブロックの種類 |
| `props` | object |  |  | このブロックの設定 |
| `children` | [ブロック](../blocks.md)[] | ✓ |  | 子のブロック |

## `props`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `direction` | `"vertical"` \| `"horizontal"` |  |  | 並べる向き。`horizontal` は子を同じ幅で 1 行に並べ（折り返さない）、狭い幅では縦に並べる。既定 `vertical` |
| `gap` | `"none"` \| `"sm"` \| `"md"` \| `"lg"` |  |  | 子の間隔。既定 `md` |
| `align` | `"start"` \| `"center"` \| `"end"` \| `"stretch"` |  |  | 子の揃え方。既定 `stretch` |
