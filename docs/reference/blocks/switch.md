<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# `switch` ブロック

子のブロック（候補）を 1 つだけ表示するコンテナ。候補の名前は子の `title`（無ければ `id`）で、子の `colSpan` は無視する。root に置ける。

下の表のほかに、[ブロックの共通フィールド](../blocks.md) を書ける。

## フィールド

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `type` | `"switch"` | ✓ |  | ブロックの種類 |
| `props` | object | ✓ |  | このブロックの設定 |
| `children` | [ブロック](../blocks.md)[] | ✓ |  | 候補のブロック |

## `props`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `control` | `"tabs"` \| `"select"` \| `"segmented"` | ✓ |  | 切り替えの見た目。`segmented` は予約で、タブとして描画して警告する |
| `label` | string |  |  | 切り替えの操作の名前。省略時は `title`（無ければ `id`） |
| `printAs` | `"all"` \| `"current"` \| `"hide"` |  |  | 印刷と report モードの画面での出し方。`all` はすべての候補、`current` は表示中の候補、`hide` は出さない。省略時は、`control` が `tabs` か `segmented` で候補が 5 個以下なら `all`、ほかは `current` |
| `defaultValue` | string |  |  | 最初に表示する候補の `id`。省略時は、代替表示にならない先頭の候補 |
