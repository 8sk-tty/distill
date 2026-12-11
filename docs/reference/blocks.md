<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# ブロックの共通フィールド

どのブロックにも書けるフィールド。必須かどうかがブロックで違うものは、各ブロックのページに書く。

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `id` | string | ✓ | 1 文字以上 | ブロックの id。文書内で一意にする。重複すると、同じ id のブロックはどれも代替表示になる（root だけは代替表示にせず、重複を知らせる） |
| `title` | string |  |  | 見出し |
| `description` | string |  |  | 見出しに添える補足 |
| `dataset` | string |  | 1 文字以上 | 使うデータセット（`datasets` のキー） |
| `layout` | object |  |  | 幅と並び順の指定 |
| `visibility` | (`"dashboard"` \| `"report"` \| `"slides"`)[] |  |  | 表示するモード。省略時はすべてのモードで表示する。`slides` は予約 |
| `print` | object |  |  | 印刷の指定 |

`x-` で始まるキーも書ける（ライブラリは無視する）。

`layout` は、`narrow` / `medium`、モード別（`dashboard` / `report`）、基本の `colSpan` の順に優先する。

## `layout`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `colSpan` | integer |  | 1〜12 | 幅（12 列のうちの列数）。省略時は 12 |
| `narrow` | object |  |  | 枠の幅が狭いとき（640px 未満）の上書き |
| `medium` | object |  |  | 枠の幅が中くらいのとき（640px 以上 1024px 未満）の上書き |
| `dashboard` | object |  |  | dashboard モードでの上書き |
| `report` | object |  |  | report モードでの上書き |
| `slides` | object |  |  | slides モードでの上書き（予約。まだ使わない） |

## `layout.narrow`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `colSpan` | integer |  | 1〜12 | この条件での幅（12 列のうちの列数） |
| `order` | integer |  |  | この条件での並び順。省略時は文書に書いた順 |
| `hidden` | boolean |  |  | `true` で、狭いときは表示しない |

## `layout.medium`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `colSpan` | integer |  | 1〜12 | この条件での幅（12 列のうちの列数） |
| `order` | integer |  |  | この条件での並び順。省略時は文書に書いた順 |
| `hidden` | boolean |  |  | `true` で、中くらいの幅では表示しない |

## `layout.dashboard`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `colSpan` | integer |  | 1〜12 | この条件での幅（12 列のうちの列数） |
| `order` | integer |  |  | この条件での並び順。省略時は文書に書いた順 |

## `layout.report`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `colSpan` | integer |  | 1〜12 | この条件での幅（12 列のうちの列数） |
| `order` | integer |  |  | この条件での並び順。省略時は文書に書いた順 |

## `layout.slides`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `colSpan` | integer |  | 1〜12 | この条件での幅（12 列のうちの列数） |
| `order` | integer |  |  | この条件での並び順。省略時は文書に書いた順 |
| `template` | `"cover"` \| `"hero"` \| `"two-column"` \| `"kpi-chart"` |  |  | スライドのひな形（予約） |

## `print`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `maxRows` | integer |  | 0 以上 | 印刷する行数の上限。table だけが使う。既定 500 |
| `breakBefore` | boolean |  |  | このブロックの前で改ページする。省略時は、トップレベルの section のうち印刷で 2 つ目以降に描画され、幅が 12 列のものが `true`、ほかは `false` |
| `keepTogether` | boolean |  |  | ブロックをページの境目で分けない。1 ページより高いブロックは分ける。既定 `false` |

## ブロックの種類

- [`grid`](blocks/grid.md)
- [`switch`](blocks/switch.md)
- [`kpi_grid`](blocks/kpi_grid.md)
- [`chart`](blocks/chart.md)
- [`table`](blocks/table.md)
- [`insight`](blocks/insight.md)
- [`markdown`](blocks/markdown.md)
- [`stack`](blocks/stack.md)（v0.2 から）
- [`section`](blocks/section.md)（v0.2 から）
- [`page_break`](blocks/page_break.md)（v0.2 から）
- [`custom`](blocks/custom.md)
