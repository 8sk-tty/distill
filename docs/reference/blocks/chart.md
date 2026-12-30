<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# `chart` ブロック

グラフのブロック。`x` や `series` が指す列がデータセットに無いと、代替表示になる。

下の表のほかに、[ブロックの共通フィールド](../blocks.md) を書ける。

## フィールド

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `dataset` | string | ✓ | 1 文字以上 | グラフにするデータセット（`datasets` のキー）。inline か url のデータセットを使える（ref は使えない） |
| `type` | `"chart"` | ✓ |  | ブロックの種類 |
| `props` | object | ✓ |  | このブロックの設定 |

## `props`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `chartType` | `"bar"` \| `"line"` \| `"area"` \| `"pie"` \| `"donut"` \| `"scatter"` \| `"heatmap"` \| `"funnel"` \| `"waterfall"` | ✓ |  | グラフの種類。対応していない古い Renderer では、代替表示にして警告する（`pie`・`donut` は v0.3 から。`scatter`・`heatmap`・`funnel`・`waterfall` は v0.4 から） |
| `crossFilter` | object |  |  | 棒・点・扇形を選ぶと、その行の値をフィルタに書き込む指定（クロスフィルタ）。フィルタが無い、`select` か `multi_select` でない、どのデータセットにも結びついていない、`field` が列に無い場合は、この指定だけ取り除いて `cross_filter_invalid` を出す（厳格モードではエラー）。v0.4 以前の Renderer は無視する（v0.5 から） |
| `x` | string | ✓ | 1 文字以上 | 横軸にする列の `key`。データからは推測しない |
| `series` | object[] | ✓ | 1 件以上 | 系列。縦軸の整形は先頭の系列で決まる。`pie` と `donut` は先頭の 1 系列だけを使い、あとの系列は無視して `chart_option_ignored` を出す |
| `stacked` | boolean |  |  | 系列を積み上げる。既定 `false` |
| `axes` | object |  |  | 2 つの軸の設定。`secondary` を使うには、系列の `axis` に `secondary` を書く（v0.3 から） |
| `referenceLines` | object[] |  | 10 件以下 | 基準線（10 本まで）。`pie` と `donut` では無視して `chart_option_ignored` を出す（v0.3 から） |
| `annotations` | object[] |  | 20 件以下 | グラフ上の注釈（20 件まで）。`pie` と `donut` では無視して `chart_option_ignored` を出す（v0.3 から） |
| `percentField` | string |  | 1 文字以上 | `pie` と `donut` の割合の列の `key`。割合はバッチ処理で計算して書く（ライブラリは計算しない）（v0.3 から） |
| `centerValue` | object |  |  | `donut` だけが使う、中央に出す値。`pie` では無視して `chart_option_ignored` を出す（v0.3 から） |
| `dataLabels` | boolean |  |  | 値をマークの近くに書く。既定 `false`。型が違う場合は、この指定だけ取り除いて `field_dropped` を出す（厳格モードではエラー）（v0.7 から） |
| `legend` | `"auto"` \| `"top"` \| `"bottom"` \| `"none"` |  |  | 凡例の位置。`auto`（既定）・`top`・`bottom`・`none`（出さない）。知らない値は、この指定だけ取り除いて `unknown_value` を出す（厳格モードではエラー）（v0.7 から） |
| `grid` | `"horizontal"` \| `"both"` \| `"none"` |  |  | 目盛り線。`horizontal`（値の軸に平行な線。既定）・`both`（分類の軸の線も引く）・`none`。`scatter` は、省略すると両方向の線を引く。`pie`・`donut`・`funnel`・`heatmap` では無視する。知らない値は、この指定だけ取り除いて `unknown_value` を出す（厳格モードではエラー）（v0.7 から） |
| `alt` | string |  | 1〜1000 文字 | グラフが見えない読み手のための説明文（1〜1000 文字）（v0.3 から） |
| `y` | string |  | 1 文字以上 | `heatmap` の行の列の `key`（string か date）。`x` が列になる。`heatmap` では必須で、無いと `chart_props_invalid`。ほかの種類では無視して `chart_option_ignored` を出す（v0.4 から） |
| `size` | string |  | 1 文字以上 | `scatter` の点の大きさの列の `key`（number）。ほかの種類では無視して `chart_option_ignored` を出す（v0.4 から） |
| `pointLabel` | string |  | 1 文字以上 | `scatter` のツールチップに出す点の名前の列の `key`（string）。列が無ければこの指定だけ取り除いて `column_not_found` を出す。ほかの種類では無視して `chart_option_ignored` を出す（v0.4 から） |
| `conversion` | string |  | 1 文字以上 | `funnel` の段どうしの転換率の列の `key`（number）。バッチ処理で計算して書く（ライブラリは計算しない）。列が無ければこの指定だけ取り除いて `column_not_found` を出す。ほかの種類では無視して `chart_option_ignored` を出す（v0.4 から） |
| `cumulative` | string |  | 1 文字以上 | `waterfall` の棒の上に出す累計の列の `key`（number）。バッチ処理で計算して書く。列が無ければこの指定だけ取り除いて `column_not_found` を出す。ほかの種類では無視して `chart_option_ignored` を出す（v0.4 から） |
| `totalFlag` | string |  | 1 文字以上 | `waterfall` で、その行を 0 から値までの「合計の棒」にする列の `key`（boolean）。列が無ければこの指定だけ取り除いて `column_not_found` を出す。ほかの種類では無視して `chart_option_ignored` を出す（v0.4 から） |

## `props.crossFilter`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `filter` | string | ✓ | 1 文字以上 | 書き込むフィルタの `id`。`select` か `multi_select` |
| `field` | string |  | 1 文字以上 | 書き込む値を取る列の `key`。省略時は `x` |

## `props.series[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `field` | string | ✓ | 1 文字以上 | 値の列の `key` |
| `label` | string |  |  | 系列の名前。省略時は列の `label`（無ければ `key`） |
| `format` | [Format](../format.md) |  |  | 系列の値の整形。省略時は列の `format` |
| `type` | `"bar"` \| `"line"` \| `"area"` |  |  | 組み合わせグラフでの、この系列の種類。省略時は `chartType`。`chartType` が `bar`・`line`・`area` のときだけ使い、ほかでは無視して `chart_option_ignored` を出す（v0.3 から） |
| `axis` | `"primary"` \| `"secondary"` |  |  | この系列を読む軸。省略時は `primary`。`pie` と `donut` では無視して `chart_option_ignored` を出す（v0.3 から） |

## `props.axes`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `primary` | object |  |  | 左（縦）の軸 |
| `secondary` | object |  |  | 右の軸。系列の `axis` が `secondary` のとき使う |

## `props.axes.primary`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `label` | string |  | 1〜50 文字 | 軸の名前（1〜50 文字） |
| `format` | [Format](../format.md) |  |  | 軸の目盛りの整形。省略時は、その軸を使う先頭の系列の `format` |
| `min` | number |  |  | 軸の最小値。省略時は自動 |
| `max` | number |  |  | 軸の最大値。省略時は自動 |

## `props.axes.secondary`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `label` | string |  | 1〜50 文字 | 軸の名前（1〜50 文字） |
| `format` | [Format](../format.md) |  |  | 軸の目盛りの整形。省略時は、その軸を使う先頭の系列の `format` |
| `min` | number |  |  | 軸の最小値。省略時は自動 |
| `max` | number |  |  | 軸の最大値。省略時は自動 |

## `props.referenceLines[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `axis` | `"x"` \| `"primary"` \| `"secondary"` |  |  | どの軸の値か。`x` は横軸、省略時は `primary` |
| `value` | number \| string | ✓ |  | 線を引く位置。縦軸は数値、横軸は `x` の列の値 |
| `label` | string |  | 1〜50 文字 | 線の名前（1〜50 文字） |
| `tone` | `"neutral"` \| `"positive"` \| `"negative"` \| `"warning"` |  |  | 線の色の意味。省略時は `neutral` |

## `props.annotations[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `x` | string \| number | ✓ |  | 注釈を付ける横軸の値 |
| `series` | string |  |  | 注釈を付ける系列の `field`。省略時は系列に結び付けず、`x` の位置の帯の上端に付ける |
| `text` | string | ✓ | 1〜100 文字 | 注釈の文章（1〜100 文字） |

## `props.centerValue`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `value` | number \| null | ✓ |  | 中央の値。欠損は `null` |
| `label` | string |  |  | 中央の値の名前 |
| `format` | [Format](../format.md) |  |  | 中央の値の整形 |
