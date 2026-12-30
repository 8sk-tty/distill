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
| `visibility` | (`"dashboard"` \| `"report"` \| `"slides"`)[] |  |  | 表示するモード。省略時はすべてのモードで表示する（`slides` は v0.4 から） |
| `print` | object |  |  | 印刷の指定 |
| `source` | string |  | 1〜300 文字 | データの出どころ（例「基幹システム 2026-01 締め」）。ブロックの下に 1 行で出す。制御文字・改行・双方向の制御文字は使えない。不正な値は取り除いて警告する（厳格モードではエラー）（v0.3 から） |
| `footnote` | string |  | 1〜1000 文字 | ブロックの下に出す注記。改行（LF または CRLF）は使えるが、単独の CR とほかの制御文字、双方向の制御文字は使えない。不正な値は取り除いて警告する（厳格モードではエラー）（v0.3 から） |
| `emptyMessage` | string |  | 1〜200 文字 | データが無いときの表示の文言を置き換える（例「今月の対象はありません」）。1〜200 文字の 1 行で、制御文字・改行・双方向の制御文字は使えない。データセットを使わないブロックでは使わない。不正な値は取り除いて警告し、既定の文言を使う（厳格モードではエラー）（v0.8 から） |
| `transform` | object |  |  | inline のデータセットから、このブロックが使う行を選ぶ指定（絞り込み・並び替え・件数・列）。集計はしない（ADR 0001）。chart と table が使う。ref・url のデータセットと、`repeat` 自身（`template` に書く）では無視して `transform_invalid` を出し、列に無いキーは、その条件だけ取り除いて `column_not_found` を出す（厳格モードではどちらもエラー）（v0.3 から） |
| `when` | object[] |  | 1〜8 件 | このブロックを表示する条件（1〜8 個で、すべて満たすときに表示）。フィルタが無い、`op` と `value` の形が合わないなどの場合は、`when` 全体を無視してブロックを表示し、`when_invalid` を出す（厳格モードではエラー）。見せ方の切り替えで、認可ではない（隠れたブロックの中身も JSON に入っている）。v0.4 以前の Renderer は無視して表示するので、使う文書には `minRenderer: "0.5.0"` を勧める（v0.5 から） |

`x-` で始まるキーも書ける（ライブラリは無視する）。

`layout` は、`narrow` / `medium`、モード別（`dashboard` / `report`）、基本の `colSpan` の順に優先する。

## `layout`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `colSpan` | integer |  | 1〜12 | 幅（12 列のうちの列数）。省略時は 12 |
| `rowSpan` | integer |  | 1〜6 | 高さ（行の数、1〜6）。省略時は 1。範囲外の値は取り除いて警告する（厳格モードではエラー）（v0.3 から） |
| `minHeight` | integer |  | 0〜1200 | ブロックの最小の高さ（px、0〜1200）。省略時は中身の高さ。範囲外の値は取り除いて警告する（厳格モードではエラー）（v0.3 から） |
| `narrow` | object |  |  | 枠の幅が狭いとき（640px 未満）の上書き（v0.2 から） |
| `medium` | object |  |  | 枠の幅が中くらいのとき（640px 以上 1024px 未満）の上書き（v0.2 から） |
| `dashboard` | object |  |  | dashboard モードでの上書き |
| `report` | object |  |  | report モードでの上書き |
| `slides` | object |  |  | slides モードでの上書き（v0.4 から） |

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
| `order` | integer |  |  | この条件での並び順。省略時は文書に書いた順（v0.2 から） |

## `layout.report`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `colSpan` | integer |  | 1〜12 | この条件での幅（12 列のうちの列数） |
| `order` | integer |  |  | この条件での並び順。省略時は文書に書いた順（v0.2 から） |

## `layout.slides`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `colSpan` | integer |  | 1〜12 | この条件での幅（12 列のうちの列数） |
| `order` | integer |  |  | この条件での並び順。省略時は文書に書いた順 |
| `template` | `"cover"` \| `"hero"` \| `"two-column"` \| `"kpi-chart"` |  |  | スライドのひな形 |

## `print`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `maxRows` | integer |  | 0 以上 | 印刷する行数の上限。table だけが使う。既定 500 |
| `breakBefore` | boolean |  |  | このブロックの前で改ページする。省略時は、トップレベルの section のうち印刷で 2 つ目以降に描画され、幅が 12 列のものが `true`、ほかは `false`（v0.2 から） |
| `keepTogether` | boolean |  |  | ブロックをページの境目で分けない。1 ページより高いブロックは分ける。既定 `false`（v0.2 から） |

## `transform`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `filter` | object[] |  | 10 件以下 | 行の絞り込み。すべての条件に合う行だけを使う（10 件まで） |
| `sort` | object[] |  | 5 件以下 | 並び替え（5 件まで）。先に書いたものが優先 |
| `limit` | integer |  | 1〜10000 | 使う行数の上限（1〜10000）。並び替えのあとに切る |
| `pick` | string[] |  |  | 使う列の `key`。省略時は全列 |

## `transform.filter[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `field` | string | ✓ | 1 文字以上 | 条件にする列の `key` |
| `op` | `"eq"` \| `"ne"` \| `"in"` \| `"gt"` \| `"gte"` \| `"lt"` \| `"lte"` \| `"contains"` | ✓ |  | 比べ方。`in` は値の配列のどれかに一致、`contains` は大文字と小文字を区別しない部分一致（200 文字まで） |
| `value` | string \| number \| boolean \| null \| (string \| number)[] | ✓ | 配列は 1〜100 件 | 比べる値。`in` では 1〜100 件の配列で書く。列の型に合わない条件は、その条件だけ取り除いて `transform_invalid` を出す（厳格モードではエラー） |

## `transform.sort[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `field` | string | ✓ | 1 文字以上 | 並び替える列の `key` |
| `dir` | `"asc"` \| `"desc"` | ✓ |  | `asc` は昇順、`desc` は降順 |

## `when[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `filter` | string | ✓ | 1 文字以上 | 見るフィルタの `id` |
| `op` | `"set"` \| `"unset"` \| `"eq"` \| `"in"` | ✓ |  | 条件。`set` は空でない値がある、`unset` は値が無いか空、`eq` はその値と等しい（`multi_select` はその値を含む）、`in` は配列のどれか（`multi_select` は選んだ値のどれかが配列に含まれる）。`date_range` と `search` には `set` と `unset` だけを使える。知らない値は `when` 全体を無視して `unknown_value` を出す |
| `value` | string \| string[] |  |  | `eq` は文字列、`in` は 1〜50 個の文字列の配列。`set` と `unset` には書かない |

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
- [`callout`](blocks/callout.md)（v0.3 から）
- [`image`](blocks/image.md)（v0.3 から）
- [`divider`](blocks/divider.md)（v0.3 から）
- [`repeat`](blocks/repeat.md)（v0.6 から）
- [`custom`](blocks/custom.md)
