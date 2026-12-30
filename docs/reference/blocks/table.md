<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# `table` ブロック

表のブロック。inline と ref のデータセットを使える。

下の表のほかに、[ブロックの共通フィールド](../blocks.md) を書ける。

## フィールド

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `dataset` | string | ✓ | 1 文字以上 | 表にするデータセット（`datasets` のキー） |
| `type` | `"table"` | ✓ |  | ブロックの種類 |
| `props` | object |  |  | このブロックの設定 |

## `props`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `columns` | string[] |  |  | 表示する列の `key` を、表示する順に書く。省略時と空の配列は全列（`transform.pick` が空でなければ、その列）。列に無いキー、`transform.pick` に無いキー、重複は、取り除いて `table_reference_removed` を出す（厳格モードではエラー） |
| `defaultSort` | object[] |  |  | 最初の並び順。表示する列だけを指定できる |
| `totalRow` | object |  |  | 合計行。文書に書いた値をそのまま出す（ライブラリは合計しない）。データセットにフィルタがかかっている間は隠す。CSV には含めない（v0.2 から） |
| `frozenColumns` | integer |  | 0 以上 | 横にスクロールしても固定する、先頭の列の数。既定 0（v0.2 から） |
| `mobile` | `"scroll"` \| `"cards"` |  |  | 狭い幅での表示。`scroll` は表の中で横にスクロールし、`cards` は 1 行を 1 枚のカードにする。既定 `scroll`（v0.2 から） |
| `csv` | boolean |  |  | `false` にすると、この表は CSV を書き出せない。既定 `true`。書き出しのボタンは、Renderer の `csvExport` が `true` のときだけ出る（v0.2 から） |
| `groupBy` | object |  |  | 行を列の値でまとめて見出しを付ける。並びは `field` の列で並べ替えたあと、`defaultSort` を各グループの中に使う（v0.3 から） |
| `conditionalFormats` | object[] |  | 20 件以下 | セルや行を値に応じて色付けする（20 件まで）。先に書いたものが優先。列が無い規則は `column_not_found`、列の型に合わない条件・`tone` の無い `tone` 形式・`max` の無い、`min` が `max` 以上の、`target` が `row` の `bar` 形式は `conditional_format_invalid` を出して、その規則だけ取り除く（厳格モードではエラー）（v0.3 から） |
| `rowDetail` | object |  |  | 行を開くと出す詳細。`columns` の列を縦に並べる。ref のデータセットでは使えない（v0.3 から） |
| `sparklines` | object[] |  | 10 件以下 | 行の数値から作る、セル内の小さなグラフの列（10 個まで）。`key` が表示だけの列になり、`props.columns` に書くと並べられる（並べ替えには使えない）。描けないもの（列が 2〜60 個でない、列が無い・number でない、`key` がデータセットの列か別の sparkline と重なる）は `sparkline_invalid` を出して、その 1 つだけ取り除く（v0.4 から） |

## `props.defaultSort[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `field` | string | ✓ | 1 文字以上 | 並び替える列の `key` |
| `dir` | `"asc"` \| `"desc"` | ✓ |  | `asc` は昇順、`desc` は降順 |

## `props.totalRow`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `label` | string |  |  | 合計行の見出し。表示している最初の列に出す。省略時は「合計」（英語では Total） |
| `values` | { [キー]: string \| number \| null } | ✓ |  | 列の `key` ごとの合計の値。列の `format` で整形する。列に無いキーは取り除いて `column_not_found` を出す（厳格モードではエラー） |

## `props.groupBy`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `field` | string | ✓ | 1 文字以上 | まとめる列の `key` |
| `dir` | `"asc"` \| `"desc"` |  |  | グループの並び順。`asc` は昇順、`desc` は降順。省略時は `asc` |
| `subtotals` | object[] |  | 1000 件以下 | グループごとの小計（1000 件まで）。バッチ処理で計算して書く（ライブラリは合計しない） |

## `props.groupBy.subtotals[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `group` | string \| number \| boolean \| null | ✓ |  | 小計を付けるグループの値。`field` の列の値と同じ値で書く |
| `values` | { [キー]: string \| number \| null } | ✓ |  | 列の `key` ごとの小計の値。列の `format` で整形する。データセットに無い列は `column_not_found` を出して、その値だけ取り除く（`totalRow` の `values` と同じ） |

## `props.conditionalFormats[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `column` | string | ✓ | 1 文字以上 | 条件を見る列の `key` |
| `when` | object | ✓ |  | 条件。`op` が `between` のときは `value` に [下限, 上限] の 2 つの数値を書く（両端を含む）。`gt` `gte` `lt` `lte` は数値の列だけで使える |
| `style` | `"tone"` \| `"bar"` |  |  | 色付けの方法。`tone` は色、`bar` はセルにデータバーを出す。省略時は `tone` |
| `tone` | `"positive"` \| `"negative"` \| `"warning"` \| `"neutral"` \| `"emphasis"` |  |  | `style` が `tone` のときの色の意味。省略時は `emphasis` |
| `target` | `"cell"` \| `"row"` |  |  | 色を付ける範囲。`cell` はその列のセル、`row` は行全体。省略時は `cell`。`bar` は `cell` だけ（`row` と書くと規則が取り除かれる） |
| `max` | number |  |  | `style` が `bar` のときの、バーが満杯になる値。`bar` では必須 |
| `min` | number |  |  | `style` が `bar` のときの、バーが空になる値。省略時は 0 |

## `props.conditionalFormats[].when`（`op` が `eq`・`ne`・`gt`・`gte`・`lt`・`lte`）

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `op` | `"eq"` \| `"ne"` \| `"gt"` \| `"gte"` \| `"lt"` \| `"lte"` | ✓ |  | 比べ方。`eq` 等しい、`ne` 等しくない、`gt` より大きい、`gte` 以上、`lt` より小さい、`lte` 以下 |
| `value` | string \| number | ✓ |  | 比べる値（文字列か数値）。date・datetime の列は時刻の瞬間で比べる（日付だけの値は UTC の 0 時として） |

## `props.conditionalFormats[].when`（`op` が `between`）

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `op` | `"between"` | ✓ |  | `between`（下限以上、上限以下） |
| `value` | number[] | ✓ | 2 件 | [下限, 上限]。2 つの数値 |

## `props.rowDetail`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `columns` | string[] | ✓ | 1〜20 件 | 詳細に出す列の `key`（1〜20 件）。列に無いキーは取り除いて `column_not_found` を出す（厳格モードではエラー）。すべて無ければ `rowDetail` ごと取り除く |
| `print` | `"hide"` \| `"expanded"` |  |  | 印刷での扱い。`hide` は出さない、`expanded` はすべての行を開いて出す。省略時は `hide` |

## `props.sparklines[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `key` | string | ✓ | 1 文字以上 | この列の `key`。データセットの列の `key` や、ほかの sparkline の `key` と重ねられない |
| `label` | string |  | 1〜50 文字 | 列の見出し。省略時は `key`（1〜50 文字） |
| `columns` | string[] | ✓ |  | 左から右へ読む number の列の `key`（2〜60 個）。`transform.pick` で見えなくなった列は読めない |
| `kind` | `"line"` \| `"bar"` |  |  | グラフの形。`line` は折れ線、`bar` は棒。省略時は Renderer が決める（`line`） |
