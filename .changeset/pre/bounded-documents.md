---
"@8sk-tty/distill-schema": minor
"@8sk-tty/distill": minor
"@8sk-tty/distill-cli": minor
---

文書全体の上限を 4 つ追加しました。とても大きい文書でも、画面が固まる前に止まります。`limits` で上げ下げできます。

- `maxTotalReplicas`（既定 2,000）: 文書のすべての `repeat` が作る複製の数の合計。超えた分は描きません。
- `maxTableCells`（既定 125,000）: 文書のすべての表が描くセルの数の合計。先に印刷の行を減らし、画面の分も入らない表は代替表示にします。
- `maxSeriesPerChart`（既定 500）: 1 つのグラフの系列の数。超えたグラフは代替表示にします。
- `maxSlides`（既定 1,000）: スライドの枚数。先頭から上限までを描き、画面と印刷で知らせます。

超えたときの診断は `replicas_limit_exceeded`・`table_cells_limit_exceeded`・`chart_series_limit_exceeded` で、寛容な検証では警告、厳格な検証と `distill validate` ではエラーです。スライドの上限は、Renderer が `slides_limit_exceeded` で知らせます。型 `DistillLimits` には 4 つの必須の項目が増えます。`limits` に渡す値は一部だけでよいので、`DistillLimits` の全項目を自分で書いているコードだけ、項目の追加が必要です。点の数の上限を超えたグラフは、`chart_points_limit_exceeded` だけを報告します。
