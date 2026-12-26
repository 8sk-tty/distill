# GLOSSARY

プロジェクト内で使う用語の正本。コード・テスト名・コミットメッセージはこの用語に揃える。コード上の名前は括弧内の英語を使う。

| 用語 | 意味 | 使わない言い方 |
|---|---|---|
| 文書（document） | Distill が受け取る JSON 1つ。`version`・`meta`・`datasets`・`root` などを持つ。型は `DistillDocument` | レポートJSON、設定ファイル |
| ブロック（block） | 文書の木を作る単位。`id` と `type` を必ず持つ。コンテナも含む | ウィジェット、パネル、コンポーネント（JSON 側の意味で） |
| コンテナ（container） | 子のブロックを `children` に持つブロック。grid・switch・stack・section。`root` に置けるのは grid と switch だけ | レイアウト、ラッパー |
| 候補（candidate） | switch の子のブロック。1つだけが表示される | タブ（control の見た目を指すときだけ「タブ」と言う） |
| カスタムブロック（custom block） | `{ type: "custom", name, props }` で書き、`defineBlock` で登録する利用者定義のブロック | プラグイン |
| データセット（dataset） | `datasets` に定義するデータ。ブロックからはキーで参照する | データソース、テーブル（table ブロックと紛らわしいため） |
| inline / ref / url | データセットの種類。inline は行を JSON に直接書く。ref は `sourceKey` に対応する resolver で取得する。url は `url` の行をホストの `urlHandler` で取得する（M5） | 埋め込み / 外部 |
| resolver | ref データセットの行を返す、利用者が渡す関数（ページ番号ごと・カーソルごと・全行をまとめての 3 通り） | fetcher、ローダー |
| urlHandler | url データセットの行を取りに行く、利用者が渡す関数。ライブラリ自身は通信しない。許可リスト（既定は空）を通った URL だけで呼ぶ（M5） | fetcher、ローダー |
| 列定義（column） | データセットの列の `key`・`label`・`type`・`format` など。ref でも JSON 側に必須 | スキーマ（Zod スキーマと紛らわしいため） |
| モード（mode） | 描画の形。`dashboard`（12列グリッド）/ `report`（A4 縦）/ `slides`（16:9。v0.4・M4） | 表示形式、ビュー |
| target | 描画先。`screen`（画面）/ `print`（印刷用ツリー。自動 PDF にも使う） | 出力先 |
| tier | 枠の幅の段階。`narrow`（640px 未満）/ `medium`（1024px 未満）/ `wide` / `print` | ブレークポイント、デバイス |
| 枠の幅 | Renderer が置かれた要素の幅。tier の判定に使う（画面幅ではない） | 画面幅、ビューポート |
| 代替表示（fallback） | 不正・未知のブロックや取得エラーのとき、そのブロックだけに出す表示。文書全体は失敗させない | エラー画面、プレースホルダー |
| 警告（warning） | 描画は続けられる問題の通知（未知のキー、無視したフィールドなど） | エラー（描画できないものだけを「エラー」と言う） |
| 厳格モード（strict） | 未知のキーもエラーにする検証。Playground・CLI・公開 JSON Schema で使う | — |
| 寛容な検証 | 実行時の既定の検証。未知のキーは無視して警告にする | ゆるいモード |
| 印刷パイプライン | `print()` から `window.print()` までの手順（印刷用ツリーを作る → 取得 → 描画完了 → 印刷 → 破棄） | PDF 出力（PDF はその結果の一つ） |
| 印刷用ツリー | `target="print"` で画面外に組む描画ツリー。`mode` は、印刷ボタンでは常に `"report"`、`target="print"` と Ctrl+P では Renderer の `mode`。スライドの印刷では `"slides"`（M4） | 印刷プレビュー |
| フィルタ（filter） | 文書の `filters` に書く絞り込み。`select`・`multi_select`・`date_range`・`search`。データセットの列に `bindings` で結びつける | 検索条件、クエリ |
| フィルタバー（filter bar） | dashboard モードの画面で、フィルタを並べる操作の帯。report モードと印刷では、かかっているフィルタの一覧（サマリー）に替わる | ツールバー（表の `toolbar` と紛らわしいため） |
| 合計行（total row） | 表の `props.totalRow` に書く、文書に書いた値をそのまま出す行。ライブラリは合計しない。フィルタがかかっている間は隠れる | フッター行、集計行 |
| カード表示（card view） | 表の `props.mobile: "cards"` で、狭い画面に行をカードで並べる表示。高さが大きすぎるときは行の表示に戻る | モバイル表示 |
| 表紙（cover） | `report.cover: true` で印刷の先頭に付ける 1 ページ。印刷ボタンと `target="print"` だけに出る | タイトルページ、カバー |
| 印刷の経路（print route） | 印刷の 3 通り。印刷ボタン（`useDistillPrint`）・`target="print"`・Ctrl+P | 印刷方式 |
| 描画完了（ready） | 表示中の全ブロックが落ち着き、フォントと2フレームの待ちが終わった状態。`onReady` と `data-distill-ready` で知らせる | ロード完了 |
| 落ち着く（settled） | ブロックが success / empty / error のどれかになること。カスタムブロックは `reportSettled` で知らせる | 完了（ready と紛らわしいため） |
| sentiment | KPI の色を決める良し悪し（positive / negative / neutral）。値の増減の向きとは別 | トレンド、増減 |
| 比較（comparison） | KPI の前月比などの比較値。`comparisons[]` の1件 | 差分 |
| minRenderer | 文書が必要とする `@8sk-tty/distill` の最低バージョン（semver）。判定は Renderer が行う | 対応バージョン |
| 拡張フィールド（x-*） | `x-` で始まる、利用者が自由に使うキー。ライブラリは無視する | カスタムフィールド |
| Renderer | `<DistillRenderer>`。文書を検証して描画する React コンポーネント | ビューア |
| Playground | JSON を編集して検証結果とプレビューを並べて見る開発用アプリ（`apps/playground`） | エディタ、ビルダー（ビルダーは v1.0 の別アプリ `apps/studio`） |
| バッチ（batch） | 利用者側で集計し、LLM に考察を書かせて文書を作る処理。ライブラリの外 | バックエンド |
