<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# `kpi_grid` ブロック

KPI のカードを並べるブロック。

下の表のほかに、[ブロックの共通フィールド](../blocks.md) を書ける。

## フィールド

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `type` | `"kpi_grid"` | ✓ |  | ブロックの種類 |
| `props` | object | ✓ |  | このブロックの設定 |

## `props`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `items` | object[] | ✓ |  | KPI の一覧 |

## `props.items[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `label` | string | ✓ |  | 指標の名前 |
| `value` | number \| null | ✓ |  | 指標の値。欠損は `null` |
| `format` | [Format](../format.md) |  |  | 値の整形 |
| `sentiment` | `"positive"` \| `"negative"` \| `"neutral"` |  |  | 値の良し悪し。色を決める（増減の向きではない）。省略時は `neutral` |
| `comparisons` | object[] |  |  | 前月比などの比較。表示するのは先頭の 3 件まで（超えた分は `kpi_comparisons_truncated`）（2 件目以降は v0.3 から） |
| `target` | object |  |  | 目標。達成率はバッチ処理で計算して `achievement` に書く（ライブラリは計算しない）（v0.3 から） |
| `sparkline` | object |  |  | カードに添える小さな推移の線。値はバッチ処理で用意する（v0.3 から） |

## `props.items[].comparisons[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `label` | string |  |  | 比較の名前（例「前月比」） |
| `value` | number | ✓ |  | 比較の値。`relative` では比率で書く（0.124 は 12.4%） |
| `kind` | `"relative"` \| `"absolute"` | ✓ |  | 比較の種類。`relative` は比率、`absolute` は差の値 |
| `format` | [Format](../format.md) |  |  | 比較の値の整形。省略時、`relative` は符号付きの % 小数 1 桁、`absolute` は項目の `format` に符号を付けた形 |
| `sentiment` | `"positive"` \| `"negative"` \| `"neutral"` |  |  | 比較の良し悪し。省略時は項目の `sentiment` |

## `props.items[].target`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `value` | number | ✓ |  | 目標の値 |
| `label` | string |  | 1〜50 文字 | 目標の名前（例「月次目標」）。省略時は「目標」 |
| `format` | [Format](../format.md) |  |  | 目標の値の整形。省略時は項目の `format` |
| `achievement` | number |  |  | 達成率。比率で書く（0.92 は 92%）。省略時は達成率を出さない |

## `props.items[].sparkline`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `values` | (number \| null)[] | ✓ | 2〜366 件 | 推移の値を古い順に 2〜366 個。欠損は `null`（線を途切れさせる） |
