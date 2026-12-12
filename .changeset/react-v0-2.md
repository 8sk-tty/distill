---
"@8sk-tty/distill": minor
---

v0.2。レポートと表示の操作を足す。

- フィルタ（`filters`）: 画面の絞り込み。値は `state.filters` で制御できる。`ref` のデータセットでは resolver に `filters` が渡る。「すべて解除」は `onStateChange` を 1 回だけ呼ぶ
- 表の CSV 書き出し（`csvExport`）: `ref` は resolver を `purpose: "export"` で呼ぶ
- `stack` / `section` / `page_break` と、レポートの表紙・ページ番号
- 表の合計行・固定列・カード表示
- コピー用部品（registry）

動かすときに気をつけること。

- `Renderer` の `purpose` に `"export"` が加わった。`never` で網羅する `switch` は、既定の枝が要る
- `DistillErrorEvent` に `kind: "export"` が加わった（CSV の組み立て・保存の失敗。`render` はブロックの描画の失敗だけ）。`kind` を `never` で網羅するホストは、枝が要る
- CSV 書き出しは、どのページでも期待した行数より少なく返ると失敗してファイルを作らない
- 横並びの `stack` の下の `page_break` は、行の前の 1 つの改ページになる
- `state` を渡しても、フィルタは `state.filters` を渡したときだけ制御される
