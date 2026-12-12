# @8sk-tty/distill

## 0.2.0

### Minor Changes

- e857133: v0.2。レポートと表示の操作を足す。
  
  - フィルタ（`filters`）: 画面の絞り込み。値は `state.filters` で制御できる。`ref` のデータセットでは resolver に `filters` が渡る。「すべて解除」は `onStateChange` を 1 回だけ呼ぶ
  - 表の CSV 書き出し（`csvExport`）: `ref` は resolver を `purpose: "export"` で呼ぶ
  - `stack` / `section` / `page_break` と、レポートの表紙・ページ番号
  - 表の合計行・固定列・カード表示
  - コピー用部品（registry）
  
  動かすときに気をつけること。
  
  - `Renderer` の `purpose` に `"export"` が加わった。`never` で網羅する `switch` は、既定の枝が要る
  - `DistillErrorEvent` に `kind: "export"` が加わった（CSV の組み立て・保存の失敗と、行を頼めなかった失敗。resolver の失敗は `resolver` のまま。`render` はブロックの描画の失敗だけ）。失敗すると、表の横に「失敗した」と出る（inline・`ref` のどちらも。`onError` が無くても出る）。`kind` を `never` で網羅するホストは、枝が要る
  - CSV 書き出しは、どのページでも期待した行数より少なく返ると失敗してファイルを作らない
  - 横並びの `stack` の下の `page_break` は、行の前の 1 つの改ページになる
  - `state` を渡しても、フィルタは `state.filters` を渡したときだけ制御される

### Patch Changes

- 9e3554b: 円の通貨記号を実行環境によらず U+00A5（¥）に統一する。Node や Chromium は ja-JP で全角の ￥（U+FFE5）を返すため、サーバー描画とブラウザで文字が食い違うことがあった。
- Updated dependencies [0497ee1]
- Updated dependencies [e857133]
  - @8sk-tty/distill-schema@0.2.0

## 0.1.0

### Minor Changes

- b3e2569: v0.1 の初版。
  
  - `@8sk-tty/distill`: `DistillRenderer`（ダッシュボードと A4 レポート、grid / switch / kpi_grid / chart / table / insight / markdown / custom）、ref データセットの resolver、印刷（`useDistillPrint`、`target="print"`、Ctrl+P）、ビルド済みの `styles.css` を提供する。README に既知の制約（Ctrl+P まわり）を記載。

### Patch Changes

- Updated dependencies [b3e2569]
  - @8sk-tty/distill-schema@0.1.0
