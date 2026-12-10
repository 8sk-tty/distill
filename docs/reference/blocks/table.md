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
| `columns` | string[] |  |  | 表示する列の `key` を、表示する順に書く。省略時と空の配列は全列。列に無いキーと重複は、取り除いて警告する（厳格モードではエラー） |
| `defaultSort` | object[] |  |  | 最初の並び順。表示する列だけを指定できる |
| `totalRow` | object |  |  | 合計行。文書に書いた値をそのまま出す（ライブラリは合計しない）。データセットにフィルタがかかっている間は隠す。CSV には含めない（v0.2 から） |
| `frozenColumns` | integer |  | 0 以上 | 横にスクロールしても固定する、先頭の列の数。既定 0（v0.2 から） |
| `mobile` | `"scroll"` \| `"cards"` |  |  | 狭い幅での表示。`scroll` は表の中で横にスクロールし、`cards` は 1 行を 1 枚のカードにする。既定 `scroll`（v0.2 から） |
| `csv` | boolean |  |  | `false` にすると、この表は CSV を書き出せない。既定 `true`。書き出しのボタンは、Renderer の `csvExport` が `true` のときだけ出る（v0.2 から） |

## `props.defaultSort[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `field` | string | ✓ | 1 文字以上 | 並び替える列の `key` |
| `dir` | `"asc"` \| `"desc"` | ✓ |  | `asc` は昇順、`desc` は降順 |

## `props.totalRow`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `label` | string |  |  | 合計行の見出し。表示している最初の列に出す。省略時は「合計」（英語では Total） |
| `values` | { [キー]: string \| number \| null } | ✓ |  | 列の `key` ごとの合計の値。列の `format` で整形する。列に無いキーは警告する（厳格モードではエラー） |
