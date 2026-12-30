<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# フィルタ

データを絞り込むフィルタの定義。v0.1 の Renderer は受け付けて無視し、警告する（v0.2 から）

フィルタどうしは、すべてに合う行に絞り込む（AND）。空の値は絞り込まない。フィルタは認可の仕組みではない。

## `filters[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `id` | string | ✓ | 1 文字以上 | フィルタの id。フィルタの間で一意にする（重複したフィルタはどれも使わない）。ブロックの id とは別に数える |
| `type` | `"select"` \| `"multi_select"` \| `"date_range"` \| `"search"` | ✓ |  | フィルタの種類。`select` は 1 つ選んで一致、`multi_select` は複数選んでどれかに一致、`date_range` は両端を含む期間、`search` は大文字と小文字を区別しない部分一致 |
| `label` | string |  |  | フィルタの表示名 |
| `options` | string[] |  |  | `select` と `multi_select` の選択肢。省略時と空の配列は、結びついた inline のデータセットの値から作る（ref と url だけに結びつける場合は省略できない）。number の列には数値を表す文字列を書く |
| `defaultValue` | string \| string[] \| object |  |  | 最初の値。`select` と `search` は文字列（`search` は 200 文字まで）、`multi_select` は文字列の配列、`date_range` は `{ from, to }`。`type` に合わない値、`options` に無い値（`options` を書いた場合）、暦に無い日付、`from` が `to` より後の期間があると、`defaultValue` 全体を取り除いて `filter_default_invalid` を出す（厳格モードではエラー） |
| `bindings` | object[] | ✓ |  | 絞り込むデータセットと列。そのデータセットを参照する chart・table・custom ブロックが絞り込まれる（KPI と insight は絞り込まない） |

## `filters[].defaultValue`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `from` | string |  |  | 期間の初日（`YYYY-MM-DD`）。省略できる |
| `to` | string |  |  | 期間の末日（`YYYY-MM-DD`）。省略できる |

## `filters[].bindings[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `dataset` | string | ✓ | 1 文字以上 | データセット（`datasets` のキー） |
| `field` | string | ✓ | 1 文字以上 | 列の `key`。select と multi_select は string か number の列、date_range は date か datetime の列、search は string の列 |
