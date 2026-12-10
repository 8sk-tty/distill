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
| `comparisons` | object[] |  |  | 前月比などの比較。表示するのは先頭の 1 件 |

## `props.items[].comparisons[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `label` | string |  |  | 比較の名前（例「前月比」） |
| `value` | number | ✓ |  | 比較の値。`relative` では比率で書く（0.124 は 12.4%） |
| `kind` | `"relative"` \| `"absolute"` | ✓ |  | 比較の種類。`relative` は比率、`absolute` は差の値 |
| `format` | [Format](../format.md) |  |  | 比較の値の整形。省略時、`relative` は符号付きの % 小数 1 桁、`absolute` は項目の `format` に符号を付けた形 |
| `sentiment` | `"positive"` \| `"negative"` \| `"neutral"` |  |  | 比較の良し悪し。省略時は項目の `sentiment` |
