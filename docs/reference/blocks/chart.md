<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# `chart` ブロック

グラフのブロック。`x` や `series` が指す列がデータセットに無いと、代替表示になる。

下の表のほかに、[ブロックの共通フィールド](../blocks.md) を書ける。

## フィールド

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `dataset` | string | ✓ | 1 文字以上 | グラフにするデータセット（`datasets` のキー）。inline のデータセットだけを使える |
| `type` | `"chart"` | ✓ |  | ブロックの種類 |
| `props` | object | ✓ |  | このブロックの設定 |

## `props`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `chartType` | `"bar"` \| `"line"` \| `"area"` \| `"pie"` \| `"donut"` \| `"scatter"` \| `"heatmap"` \| `"funnel"` \| `"waterfall"` | ✓ |  | グラフの種類。`bar`・`line`・`area` のほかは後の版のための予約を含み、対応していない Renderer では代替表示にして警告する |
| `x` | string | ✓ | 1 文字以上 | 横軸にする列の `key`。データからは推測しない |
| `series` | object[] | ✓ | 1 件以上 | 系列。縦軸の整形は先頭の系列で決まる |
| `stacked` | boolean |  |  | 系列を積み上げる。既定 `false` |

## `props.series[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `field` | string | ✓ | 1 文字以上 | 値の列の `key` |
| `label` | string |  |  | 系列の名前。省略時は列の `label`（無ければ `key`） |
| `format` | [Format](../format.md) |  |  | 系列の値の整形。省略時は列の `format` |
