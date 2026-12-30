---
"@8sk-tty/distill-schema": minor
"@8sk-tty/distill": minor
"@8sk-tty/distill-cli": minor
---

厳格モードで新しく検出: `insight_items_limit_exceeded`、200 文字を超える `contains`（`transform_invalid`）と `search` の `defaultValue`（`filter_default_invalid`）。

- `limits.maxInsightItems`（既定 100）を追加しました。考察の箇条書き 1 つが描く項目の数の上限です。超えた分は描かず、終わりに「他 N 件」（文言のキー `omittedItems`）と出します。寛容な検証では警告です。型 `DistillLimits` に必須の項目が 1 つ増えます（`limits` に渡す値は一部だけでかまいません）。
- `transform` の `filter` の `contains` で探せるのは、200 文字までになりました。超えた条件は使わず、寛容な検証では警告です。
- `filters` の `search` の `defaultValue` も 200 文字までになりました（画面の入力欄と同じ）。超えた値は取り除きます。
- 考察の数値の照合で、同じ行を何度も読まないようにしました。並べ替えと日付の処理が保持する部品の数に、上限を付けました。
