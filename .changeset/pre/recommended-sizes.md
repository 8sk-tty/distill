---
"@8sk-tty/distill-schema": minor
"@8sk-tty/distill": minor
"@8sk-tty/distill-cli": minor
---

対応する大きさの目安（推奨の大きさ）を決め、超えた文書に警告を出すようにしました。文書の形式と、いまの上限は変わりません。

- 文書の合計で、グラフ 30、グラフの点 5,000、画面に出す表のセル 20,000、ブロック 500、JSON の中のデータのセル 1,000,000 を超えると、`charts_over_recommended`・`chart_points_over_recommended`・`table_cells_over_recommended`・`blocks_over_recommended`・`data_cells_over_recommended` を出します。文書はそのまま描きます。
- この 5 つは `strict: true` でも警告です。`distill validate` の終了コードは変わりません。`limits` では変えられません。
- 「診断が 0 件」を条件に文書を通すバッチは、この警告でも止まります。「`severity` が `"error"` の診断が無いこと」に変えてください。
- Renderer の `onError` にも届きます。要らないときは、コードの末尾の `_over_recommended` で除いてください。
- グラフの点の合計が 1,500 を超える文書では、グラフに登場の動きを付けません。
- スライドで、遅れて大きさが決まるブロックが 2 つ以上あるとき、読んでいたブロックと違うスライドに移ることがある不具合を直しました。
