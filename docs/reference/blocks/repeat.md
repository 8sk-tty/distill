<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# `repeat` ブロック

同じグラフや表を、ある列の値ごとに並べるブロック。`props.template` に繰り返すブロックを 1 つ書く。子のブロックは持たない。（v0.6 から）

下の表のほかに、[ブロックの共通フィールド](../blocks.md) を書ける。

## フィールド

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `dataset` | string | ✓ | 1 文字以上 | 繰り返しのもとになるデータセット（`datasets` のキー） |
| `type` | `"repeat"` | ✓ |  | ブロックの種類 |
| `props` | object | ✓ |  | このブロックの設定 |

## `props`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `by` | string | ✓ | 1 文字以上 | 値ごとに分ける列の `key`（string・number・boolean・date の列） |
| `template` | [`chart`](../blocks/chart.md) \| [`table`](../blocks/table.md) \| [`custom`](../blocks/custom.md) | ✓ |  | 繰り返すブロック（`chart`・`table`・`custom`）。`dataset`（repeat のものを使う）・`title`・`when`・`visibility`・`layout`（`minHeight` を除く）・`print.breakBefore`・`print.keepTogether` は書いても使わない（repeat に書く）。`transform` と `print.maxRows` は repeat ではなくここに書く。`ref` のデータセットでは `table` だけ |
| `values` | (string \| number \| boolean)[] |  | 1〜100 件 | 繰り返す値（1〜100 件）。書いた順に並べる。列の型に合う値を書く（date 列は日付の形の文字列）。`ref` のデータセットでは必須（boolean は使えない）。省略時は行に出てくる順（`null` は除く） |
| `max` | integer |  | 1〜100 | 並べる数の上限。既定 24 |
| `columns` | integer |  | 1〜6 | 1 行に並べる数。既定 3 |
