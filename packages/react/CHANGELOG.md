# @8sk-tty/distill

## 1.0.0-rc.8

### Minor Changes

- 33072dd: 対応する大きさの目安（推奨の大きさ）を決め、超えた文書に警告を出すようにしました。文書の形式と、いまの上限は変わりません。
  
  - 文書の合計で、グラフ 30、グラフの点 5,000、画面に出す表のセル 20,000、ブロック 500、JSON の中のデータのセル 1,000,000 を超えると、`charts_over_recommended`・`chart_points_over_recommended`・`table_cells_over_recommended`・`blocks_over_recommended`・`data_cells_over_recommended` を出します。文書はそのまま描きます。
  - この 5 つは `strict: true` でも警告です。`distill validate` の終了コードは変わりません。`limits` では変えられません。
  - 「診断が 0 件」を条件に文書を通すバッチは、この警告でも止まります。「`severity` が `"error"` の診断が無いこと」に変えてください。
  - Renderer の `onError` にも届きます。要らないときは、コードの末尾の `_over_recommended` で除いてください。
  - グラフの点の合計が 1,500 を超える文書では、グラフに登場の動きを付けません。

### Patch Changes

- Updated dependencies [33072dd]
  - @8sk-tty/distill-schema@1.0.0-rc.8

## 1.0.0-rc.7

### Minor Changes

- 864c823: 最初に読み込む JS を、圧縮後で約 4 割減らしました。文書の形式、props、型は変わりません。
  
  - グラフを描く部品（Recharts を含む）は、組み込みで描くグラフが文書にあるときだけ、最初の描画の直後に読み込みます。スライドのページ割りは、`mode="slides"` のときだけ読み込みます。配布する JS は複数のファイルになります。
  - `onReady` と `readyTimeout` は、この読み込みも含みます。`onReady` より前の Ctrl+P では、グラフとスライドの場所に「読み込まれていません」の文が出ることがあります。
  - 読み込めないときは自動で 1 回読み直し、だめなら代替表示にして `onError` で知らせます。印刷ボタンで印刷すると、もう一度読みます。
  - `rechartsAdapter.component` を直接描くと、1 回目は読み込んでから描きます。
  - 印刷の知らせ `printNotLoaded` の既定の文を「内容が読み込まれていません。全体は印刷ボタンから印刷してください」に変えました。表とスライドの両方で使います。キーは変わりません。
  - 依存から `remark-gfm` を外し、`mdast-util-gfm` と `micromark-extension-gfm` を直接使います。インストールされるパッケージは増えません。markdown の描く結果は変わりません。
  - 系列の多いグラフの準備を速くしました。小さな折れ線などで、行が 12 万を超えても例外になりません。

### Patch Changes

- @8sk-tty/distill-schema@1.0.0-rc.7

## 1.0.0-rc.6

### Minor Changes

- 厳格モードで新しく検出: `markdown_cells_limit_exceeded`。
  
  - `limits.maxMarkdownTableCells`（既定 100,000）を追加しました。markdown の文章が描く表のセルの、文書全体の合計の上限です。超えるブロックは代替表示（文言のキー `markdownTableLimit`）にし、寛容な検証では警告です。型 `DistillLimits` と文言の型 `Messages` に必須の項目が 1 つずつ増えます（`limits` と `messages` に渡す値は一部だけでかまいません）。
  - `url` か関数のデータを使う表が多い文書で、スライドと印刷の準備を速くしました。1 枚に収まらない列の行数を決める計算と、フィルターの値を比べる計算も速くしました。描く結果は変わりません。
  - 絞り込みの要約で、アラビア語やヘブライ語の名前と値が、隣の文字の並びを変えないようにしました。

### Patch Changes

- Updated dependencies
  - @8sk-tty/distill-schema@1.0.0-rc.6

## 1.0.0-rc.5

### Minor Changes

- 厳格モードで新しく検出: `insight_items_limit_exceeded`、200 文字を超える `contains`（`transform_invalid`）と `search` の `defaultValue`（`filter_default_invalid`）。
  
  - `limits.maxInsightItems`（既定 100）を追加しました。考察の箇条書き 1 つが描く項目の数の上限です。超えた分は描かず、終わりに「他 N 件」（文言のキー `omittedItems`）と出します。寛容な検証では警告です。型 `DistillLimits` に必須の項目が 1 つ増えます（`limits` に渡す値は一部だけでかまいません）。
  - `transform` の `filter` の `contains` で探せるのは、200 文字までになりました。超えた条件は使わず、寛容な検証では警告です。
  - `filters` の `search` の `defaultValue` も 200 文字までになりました（画面の入力欄と同じ）。超えた値は取り除きます。
  - 考察の数値の照合で、同じ行を何度も読まないようにしました。並べ替えと日付の処理が保持する部品の数に、上限を付けました。

### Patch Changes

- `distill validate` を、`@8sk-tty/distill-cli` のファイル 1 つで入れられるようにしました。検証の処理はコマンドの中に入り、依存は `zod` だけです。
  
  - `--help`（`-h`）と `--version`（`-v`）を足しました。
  - `minRenderer` の助言が、v0.2 だけでなく 1.0.0-rc.2 までの機能を調べます。勧める版は、文書が使う機能のうち最も新しい版です。助言は終了コードに影響しません。
  - 出力の中の、CI のログが命令として読む並び（行頭の `::` と `##`）を、文字コードの表記に変えます。
  - リファレンスの「どの版から」の印を、同じ対応表から作るようにしました。
- MIT ライセンスを付けました。`LICENSE` を各パッケージに同梱します。
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @8sk-tty/distill-schema@1.0.0-rc.5

## 1.0.0-rc.4

### Patch Changes

- 74e8c71: 見た目の変更: Tailwind v4 のリセットが、Distill の表示（表紙のロゴ、グラフの凡例、切り替えのタブなど）に影響しないようにしました。
  
  - 編集フォームの印刷用コピーで、印刷されない閉じた章の中の参照先に、番号を付けないようにしました。
  - 日本語などの変換を Esc で取り消したとき（Safari）に、数値の照合の詳細と、省略した文字の全文の箱が閉じないようにしました。
  - README: Tailwind v4 では、レイヤーの順序の宣言を、Distill の CSS より先に読み込むことを明記しました。
  - README: Tailwind v3 のリセットと、要素を直接指定した CSS の影響を避ける方法を、確かめたものに直しました（既知の制約 26）。
- 74e8c71: 互換性を約束する範囲を、ドキュメントの「変更の規則」と README に明記しました。`package.json` に、対応する Node.js の版（`engines`。22 以上）、問い合わせ先（`bugs`）、`keywords` を足しました。
- Updated dependencies [74e8c71]
  - @8sk-tty/distill-schema@1.0.0-rc.4

## 1.0.0-rc.3

### Minor Changes

- 9df966a: 文書全体の上限を 4 つ追加しました。とても大きい文書でも、画面が固まる前に止まります。`limits` で上げ下げできます。
  
  - `maxTotalReplicas`（既定 2,000）: 文書のすべての `repeat` が作る複製の数の合計。超えた分は描きません。
  - `maxTableCells`（既定 125,000）: 文書のすべての表が描くセルの数の合計。先に印刷の行を減らし、画面の分も入らない表は代替表示にします。
  - `maxSeriesPerChart`（既定 500）: 1 つのグラフの系列の数。超えたグラフは代替表示にします。
  - `maxSlides`（既定 1,000）: スライドの枚数。先頭から上限までを描き、画面と印刷で知らせます。
  
  超えたときの診断は `replicas_limit_exceeded`・`table_cells_limit_exceeded`・`chart_series_limit_exceeded` で、寛容な検証では警告、厳格な検証と `distill validate` ではエラーです。スライドの上限は、Renderer が `slides_limit_exceeded` で知らせます。型 `DistillLimits` には 4 つの必須の項目が増えます。`limits` に渡す値は一部だけでよいので、`DistillLimits` の全項目を自分で書いているコードだけ、項目の追加が必要です。点の数の上限を超えたグラフは、`chart_points_limit_exceeded` だけを報告します。

### Patch Changes

- 9df966a: 見た目の変更: 狭い画面の表のカード表示でも、群の小計を群の見出しに出します。切り替えの全件印刷（`printAs: "all"`）で、callout のタイトルが二重に出ないようにしました。解析に時間がかかりすぎる markdown（強調やリンクの記号が多すぎるものなど）は、装飾なしの文章として表示し、診断で知らせます。
  
  - CSV の書き出し: 表計算ソフトが数式として読む値の判定を広げました。先頭の空白の後や、区切り文字の後の記号も対象にし、`'` を付けます。
  - 並べ替え: `"mismatch"` という文字列の値を、型の違う値として最後に回さないようにしました。
  - 独自ブロックの `schema` が例外を投げても、そのブロックだけを代替表示にします。
  - `applyBlockEdit` は、描画されるブロックと、そのブロック自身のキーだけを編集します。
  - 文書が指定する名前（`sourceKey` など）は、渡したオブジェクト自身のキーだけを引きます。
  - 要素や文字数が非常に多い文書でも、解析は例外を投げません。データセット・フィルタ・セクション・`when`・診断・スライドの割り付けが多い文書の処理を速くしました。
  - 同じデータセットと列に重ねて結び付けたフィルタは、1 つにまとめます（結果は変わりません）。
  - `distill validate` は、200 文字を超えるキーと id を切り詰めて表示します（`--json` の出力も同じ）。
- Updated dependencies [9df966a]
- Updated dependencies [9df966a]
  - @8sk-tty/distill-schema@1.0.0-rc.3

## 1.0.0-rc.2

### Minor Changes

- d3210ec: スキーマの追加: `ref` の `paging: "none"` と列の `sortable`。`paging: "none"` は、Renderer の `rowsResolvers` で全行を一度に受け取り、`url` と同じようにチャート・`repeat`・考察の数値の照合に使えます（照合は、ほかのブロックが行を取ってきたときに、描かれている insight だけです）。`sortable: false` の列は、画面の並べ替えの操作を出しません。カーソル方式（`cursorResolvers`）の応答は 100 行ちょうどでなくてよくなり、1 回 10,000 行まで何行でも返せます。`"none"` か `sortable` を使う文書には `minRenderer: "1.0.0"` を勧めます（rc の間は満たされません）。
  
  スライド: 横に並べたブロックが 1 枚に入らないとき、切らずに 1 つずつの行に組み直します（枚数が増えることがあります。`hero` と `two-column` は、切れる行が出る section では使いません）。最少の行数でも入らない `repeat` の表は、最少の行数で描きます。それでも切れるときの印「このスライドに入りきらない内容があります」は、発表中と印刷にも出ます。

### Patch Changes

- Updated dependencies [d3210ec]
  - @8sk-tty/distill-schema@1.0.0-rc.2

## 1.0.0-rc.1

### Major Changes

- v1.0 の安定版。スキーマ v1、公開の関数と型、Renderer の props、診断のコード、文言のキー、CSS の変数の名前を固定しました。1.x で行うのは追加だけです。0.9.0 で書いた文書とコードは、そのまま使えます。

### Minor Changes

- 898b51d: 見た目の変更: 紙とスライドで、表の中身が黙って欠けないようにします。スライドの `repeat` の中の表は、1 枚に入る行だけを描いて、省いた件数を示します。印刷とスライドの表は、等しい列幅だと数値や日付が切れるとき、それらの列に必要な幅を取ります。値は見出しとラベルより優先し、足りなければ見出しを折り返し（A4）、余白を詰めて 12px の文字にし（A4）、日付を折り返し（A4）、最後に見出しやラベルを「…」にします。切れていなかった表は変わりません。

### Patch Changes

- f3431f2: 見た目の変更: `dataLabels` の値のラベル（散布図と waterfall を含む）は、ほかの系列や点のラベル、隣の扇形のラベル、注釈、参照線の文字と重なるときに省きます（省かれた値は、画面ではツールチップかキーボード操作で読めます。紙に全部の値を残すには、テーブルのブロックを併せて置きます）。参照線の文字は、注釈と重なり、線の反対側に注釈もほかの参照線の文字もないときは、反対側に置きます。凡例で系列を消して戻しても、棒の並び、積み上げの順、線の重なり順は系列の順のままになります（アニメーションがあるときは、切り替えるとグラフ全体が描き直されます）。
- 012e76d: Safari で見つかった不具合を直しました。
  
  - 編集の確認メニューは、マウスで開いた後も Esc で閉じます。数値の確認の詳細も開いているときは、最初の Esc は詳細だけを閉じます。
  - `shadow` を使うとき、文字をドラッグで選択してもブロックのクリックは通知しません。
  - `editable` で幅の狭い画面に 1px の横スクロールが出ないようにしました。
  - 表の固定見出しが、Tab で移ったボタンのフォーカスの枠に重ならないようにしました。
  - 非表示にした表は、行の高さが（`density` の切り替えなどで）変わっても、再表示で表の中のスクロール位置を保ちます（Chromium でも直っています）。
  - 数値の確認の詳細が 2 つ開いているとき（フォーカスとポインター）は、Esc 1 回で 1 つずつ閉じます。
- Updated dependencies [4bf9b0d]
- Updated dependencies
  - @8sk-tty/distill-schema@1.0.0-rc.1

## 0.9.0

### Minor Changes

- bd2cc9e: v0.9。大きすぎる文書でブラウザやサーバーが止まらないように上限を付け、攻撃用のデータで安全を点検する。3 パッケージは固定グループで同じ 0.9.0 になる。
  
  0.8 から見た目・動きが変わること。
  
  - **文書の大きさに既定の上限が付く**。主なものは、1 データセット 100,000 行・200 万セル、ブロック 2,000、チャート 300、1 チャート 10,000 点、1 つの文字列 100,000 文字。超えた分は切るか代替表示にし、読む人に知らせを出す
  - **厳格モード（`strict: true`）と `distill validate` では、上限を超えた文書がエラーになる**。0.8 で通っていた大きな文書が落ちることがある。`strict` は `limits` で上限を変えられる。CLI は既定の上限だけ
  - 切った行は CSV の書き出しにも入らない
  - 1 チャートが 10,000 点を超えると、グラフの代わりに知らせを出す。フィルタで減れば描く
  - 点が 1,000 を超えるチャートと、チャートが 20 個を超える文書のチャートは、登場の動きを付けない
  - 20,000 文字を超える markdown と、解析や表示が重くなりすぎる markdown（深すぎる入れ子、10,000 個を超える表のセルなど）は、装飾なしの文字として全文を出す
  - 同じブロック・データセット・フィルタの同じ診断は 100 件までで、残りは `diagnostics_truncated` にまとめる
  
  足したもの。
  
  - `DistillRenderer` の prop `limits`、`safeParseDocument` と `getInitialQueries` のオプション `limits`（型 `DistillLimits`、既定 `DEFAULT_LIMITS`）。Renderer と `getInitialQueries` には同じ値を渡す
  - `ParsedDocument.truncated`: 何を切ったか
  - `messages` のキー `rowsTruncated`・`valuesTruncated`・`blocksTruncated`・`filtersDropped`・`chartLimit`・`chartTooManyPoints`。`Messages` 型の全部のキーを自分で並べているコードは、型のためにこの 6 つを足す必要がある
  - 上限の診断のコード。`DiagnosticCode` で網羅的に分岐しているコードには既定の枝を置く
  - README の「大きさの上限」と「安全」の節
  
  動かすときに気をつけること。
  
  - 既定より大きい上限を渡すと、描画が遅くなり、ブラウザが止まることがある
  - 文書の書き方は増えていないので、`minRenderer` を上げる必要は無い

### Patch Changes

- Updated dependencies [bd2cc9e]
  - @8sk-tty/distill-schema@0.9.0

## 0.8.0

### Minor Changes

- bf837e9: v0.8。空・読み込み中・失敗の表示、省略した文字の全文、グラフの値のキーボード操作、表の行の高さの変数を足し、操作と読みやすさの抜けを直す。3 パッケージは固定グループで同じ 0.8.0 になる。
  
  0.7 から見た目・動きが変わること。
  
  - A4 の印刷（report と dashboard の 3 経路）では、表とカードの文字の列・列の見出し・グループ行・合計行を「…」で切らずに折り返す。行が高くなるので、改ページの位置やページ数が変わることがある。数値の列、文字の列の幅が 56px に満たない表、スライドは 1 行と「…」のまま
  - 値のラベル（`dataLabels`）は、棒・折れ線・面・複合グラフで 1 系列のラベルが入り切らないとき、最初の項目から k 個おきに書く。0.7 では重なって全部出ていた。waterfall・円・散布図は変わらない
  - 読み込み中の表示は灰色の骨組みになる。失敗の表示と不正なブロックの代替表示は、`role="alert"` ではなく `role="note"` になる（画面を開いた途端に読み上げが割り込まないように）。フィルタで 0 件になったときの既定の文言は「条件に合うデータがありません」（`emptyFiltered`）に変わる
  - `ref` の表を読み直す間（並び替え・絞り込み・再試行）は、行があったときの高さを保つ
  - 入力欄とセレクトの枠は `--distill-border` ではなく `--distill-muted-fg` の色で引く（背景に対して 3:1 以上）
  - 狭い画面と中間の画面では、押せる部品の当たり判定を 44×44px 以上にした。編集できる考察とコールアウトの編集ボタンは常にブロックの上の行に出て、ブロックが約 52px 高くなる。`showClaimWarnings` と `claims` のある考察は、カードの上端に 44px の行を空ける
  - `onBlockClick` もクロスフィルタも無いグラフに、Tab の止まりが 1 つ増える
  - グラフの目盛りと値の数字も等幅になる
  - shadow root の中でも、押せる部品のフォーカスの枠線が出る（0.7 までは消えていた）
  
  足したもの。
  
  - `emptyMessage`（全ブロックの省略できるフィールド。1〜200 文字、1 行）: データが 0 件のときの文言
  - `messages` のキー `emptyFiltered`・`loadingBlock`・`retryBlock`。`Messages` 型の全部のキーを自分で並べているコードは、型のためにこの 3 つを足す必要がある
  - 公開トークン `--distill-row-height`: 画面の表の行の高さ（28〜80px）。指定なしは今までと同じ高さ
  - グラフの値をキーボードで読む操作（← →、PageUp / PageDown、Home / End）。読んでいる値はグラフの上にも出る
  - 画面で省略された文字の全文。マウスは `title`、タッチとペンは押すと小さな箱に出る
  
  動かすときに気をつけること。
  
  - `minRenderer: "0.8.0"` を、`emptyMessage` を使う文書に書くことを勧める。0.7 の Renderer は `emptyMessage` を知らないキーとして無視し、既定の文言を出す。`distill validate` の助言は、v0.8 の機能を見ない
  - `--distill-row-height` はブラウザーで読む。サーバーで行まで描く画面（`initialData`）では、hydration の後に 1 回だけ高さが変わる

### Patch Changes

- Updated dependencies [bf837e9]
  - @8sk-tty/distill-schema@0.8.0

## 0.7.0

### Minor Changes

- v0.7。配色プリセットと印刷用の配色、チャートの装飾、余白と文字組みのトークンを足す。3 パッケージは固定グループで同じ 0.7.0 になる。
  
  0.6 から見た目・動きが変わること。
  
  - `density="compact"` は、表の行の高さに加えて、余白と隙間も狭くする（カードの余白 1rem → 0.75rem、格子の隙間 16px → 12px）。KPI カードと callout の余白、`stack` の隙間も同じ比で狭くなる。文字の大きさは変わらない。既定の密度の画面は 0.6 と同じ
  - 印刷用の表示（印刷ボタン・`target="print"`・Ctrl+P の 3 経路と改ページ表示）の余白と隙間は、mm の固定の値になる（カードの余白 3mm、格子の隙間 4mm ほか）。0.6 より狭いので、改ページの位置やページ数が変わることがある。`target="print"` を画面に出したときも同じ値を使う
  - スライドと印刷用の表示の本文の文字は 1rem に固定し、Renderer の周りの要素の文字の大きさに従わない（`html` の文字の大きさには従う）
  - チャートの `props` の `dataLabels` / `legend` / `grid` は、0.6 では知らないキー（`unknown_key`）として無視していた。0.7 では値を検査して描く。すでに同じ名前のキーを書いている文書は、表示が変わるか、不正な値なら `unknown_value` / `field_dropped` が出る
  
  足したもの。
  
  - 配色プリセット `colorblind`（Okabe-Ito を基にした 7 色）と `grayscale`（4 段の灰色）。`palette` prop と文書の `theme.palette` に書ける。色以外の手がかりも付く: `colorblind` は折れ線と散布図の点の形、`grayscale` は点の形・破線・塗りの模様
  - `printPalette` prop: 印刷用の表示だけの配色。`theme.palette` と `palette` より優先する
  - `PALETTE_PRESETS`（各プリセットの明るい用と暗い用の色）と型 `PaletteColors`
  - チャートの `dataLabels`（値のラベル。既定 `false`）、`legend`（`auto` / `top` / `bottom` / `none`）、`grid`（`horizontal` / `both` / `none`）
  - 余白と文字組みの公開トークン `--distill-space-unit`・`--distill-card-padding`・`--distill-grid-gap`・`--distill-font-size`・`--distill-line-height`・`--distill-heading-line-height`・`--distill-h2-size`・`--distill-h3-size`・`--distill-h4-size`・`--distill-kpi-value-size`（画面だけに効く）
  
  直した不具合。
  
  - 行が 1 つだけの折れ線・面のチャートが、描画の完了として扱われず、`readyTimeout`（既定で約 10 秒）まで待っていた。印刷もその分遅れていた
  
  動かすときに気をつけること。
  
  - `minRenderer: "0.7.0"` を、v0.7 の機能を使う文書に書くことを勧める。0.6 の Renderer は `colorblind` / `grayscale` を知らないプリセット名として捨てて既定の配色で描き、`dataLabels` / `legend` / `grid` は無視する。`distill validate` の助言は、v0.7 の機能を見ない
  - 値のラベルは重なりを完全には避けない。系列と点の少ないチャートで使うことを勧める（幅 14px 未満の棒と、高さ 14px 未満の積み上げの区間には出さないので、画面に出る値が印刷に出ないことがある）。積み上げの面のラベルは、面が動いている間も最初から表示される

### Patch Changes

- Updated dependencies
  - @8sk-tty/distill-schema@0.7.0

## 0.6.0

### Minor Changes

- v0.6。小さなグラフの繰り返し、考察の数値の照合、チャートのアダプターを足す。3 パッケージは固定グループで同じ 0.6.0 になる。
  
  0.5 から動きが変わること・受け付ける範囲が狭くなること。
  
  - `repeat:` で始まるフィルタの id は、repeat ブロックが問い合わせに足すフィルタの予約になる。厳格モードではエラー。寛容な検証ではフィルタを残して `filter_id_reserved` の警告を出し、同じ文書の repeat の `repeat:{id}` と一致するものだけを取り除く
  - メッセージのキー `claimWarning` と `claimDetail` が増えた。`messages` の prop は一部の指定でよいので、そのままで動く。`Messages` 型の値を全部そろえて書いているホストは、この 2 つを足さないと型エラーになる
  - `getInitialQueries` は、`ref` の repeat では複製ごとに 1 件の問い合わせを返す（`repeat:{id}` のフィルタ付き）
  - heatmap の軸で、同じ目盛りが行の数だけ重なって描かれていたのを直した
  
  足したもの。
  
  - `repeat` ブロック: 列の値ごとに、同じ形のチャート・テーブル・カスタムブロックを並べる。`ref` のデータセットは、テーブルと `values` の指定が要る
  - insight の `claims`: 本文の数値をデータのセルと照合して診断を出す。`checkClaims`（schema パッケージ）と、画面に「数値の確認」の印を出す `showClaimWarnings`（既定は `false`）
  - チャートのアダプター: `chartAdapters` の prop、公開の型（`ChartAdapter`・`ChartAdapterProps` ほか）、`rechartsAdapter`
  - `DistillState.repeat` と `InitialQueryState.repeat`（複製ごとの並び順。`DistillState.repeat` は隠した系列も）。`onBlockClick` のイベントの `repeat`（どの複製か）
  - 診断: `repeat_invalid` / `filter_id_reserved` / `claim_mismatch` / `claim_row_not_found` / `claim_invalid` / `claim_unverifiable`（schema）、`repeat_truncated`（Renderer）
  
  動かすときに気をつけること。
  
  - `minRenderer: "0.6.0"` を、v0.6 の機能を使う文書に書くことを勧める。0.5 の Renderer は `repeat` を代替表示にし、`claims` は無視する。`distill validate` の助言は、v0.6 の機能を見ない
  - 印刷とスライドはすべての複製を描く（画面は見える範囲とその近くだけ）。複製が多いと、`readyTimeout`（既定 10 秒）に近づくことがある

### Patch Changes

- Updated dependencies
  - @8sk-tty/distill-schema@0.6.0

## 0.5.0

### Minor Changes

- v0.5。インタラクションとデータの受け渡しを足す。3 パッケージは固定グループで同じ 0.5.0 になる。
  
  0.4 から動きが変わること・受け付ける範囲が狭くなること。
  
  - `url` データセットは予約ではなくなり、厳格モードで検査する。0.4 の厳格モードを通っていた文書も落ちることがある（ADR 0002 D-8）: `url` が絶対の http(s) URL でない（小文字の `http://` / `https://`、2048 文字まで）か `columns` が無い、`x-` で始まらない未知のキー、知らない `format`、列のキーの重複・型に合わない `format`、宣言していない列・型の合わない列を指すブロック、`url` の列に合わないフィルタの指定。寛容な検証では警告になる
  - スライドのテーブルは、`ref` データを画面で先に取るとき 1 回の要求で `print.maxRows` 行（500 行まで。超える分は続きのページ）を求める。0.4 までは 100 行だった。1 ページの件数に上限がある API をつないだ resolver は、0.4 で動いても 0.5 で失敗することがある
  - `defineBlock` で作ったブロックは、データセット（`url` か `ref`）の読み込みが終わるか失敗するまで `data-distill-ready` を待たせる。`async` を指定せず、読み込み中に自分で `reportSettled` を呼ぶブロックは、その呼び出しの時点で確定する
  - スライドで編集フォームに未保存の下書きがある間は、フィルタの変更（フィルタバーとチャートのクリック）を止める。`state` を渡して変える場合は止めない
  - インラインの行にある `__proto__` という列の値を、黙って落とさなくなった
  
  足したもの。
  
  - チャートの `crossFilter`（クリックでフィルタに値を入れる）と `onBlockClick`
  - 条件付き表示 `when`（非表示のブロックは、見出し番号・改ページ・目次・スライド・データの要求に数えない）
  - `slots`: `blockHeader` / `blockLoading` / `blockEmpty` / `blockError` の差し替え
  - サーバーで先に取ったデータを渡す `initialData` と `getInitialQueries`（schema パッケージ）
  - `url` データセット: `urlHandler` と `allowedUrls`。ライブラリ自身は通信しない
  - `PrintDatasetState.retry`（画面の `url` データセットの取得が失敗したときだけ）
  - メッセージのキー `chartPrintNotLoaded` と `crossFilterApplied`
  - 診断: schema に `cross_filter_invalid` / `when_invalid`、Renderer に `slot_error` / `initial_data_unused` / `url_not_allowed` / `url_handler_missing`
  
  動かすときに気をつけること。
  
  - `minRenderer: "0.5.0"` を、v0.5 の機能を使う文書に書くことを勧める。`distill validate` の助言は、v0.5 の機能を見ない
  - `url` データセットは、`allowedUrls` に入れた URL だけを `urlHandler` に渡す。指定しなければ、どの URL も読まない

### Patch Changes

- Updated dependencies
  - @8sk-tty/distill-schema@0.5.0

## 0.4.0

### Minor Changes

- 2c4aed7: v0.4。スライドを足す。3 パッケージは固定グループで同じ 0.4.0 になる。
  
  - スライド（`mode="slides"`）: 16:9 の 1 枚に自動で分け、入りきらない中身は「続き」へ送る。発表（全画面、キー、スワイプ、発表者ノート、一覧）、テンプレート 4 種（`layout.slides.template`）、`target="print"` と Ctrl+P で 1 枚 = 1 ページ
  - `DistillRenderer`: `pagePreview`（A4 の改ページ表示）、`onPresentingChange`、`state.slide`、`DistillHandle` の `startPresenting()` / `stopPresenting()` / `goToSlide()`
  - 目次（`report.toc` / `tocDepth`）。画面ではリンク、印刷ではページ番号なし
  - チャート: scatter（バブル）/ heatmap / funnel / waterfall。率と累計は文書に書いた値を出す
  - テーブル: 行ごとのスパークライン（`sparklines`）
  
  動かすときに気をつけること。
  
  - `minRenderer: "0.4.0"` を、v0.4 の機能を使う文書に書くことを勧める。`distill validate` の助言は、v0.4 の機能を見ない
  - `mode="slides"` は、0.3 までの「report として描いて `unsupported_mode` を出す」動きから、スライドの描画に変わる。`unsupported_mode` は型に残るが、もう出ない
  - `scatter` / `heatmap` / `funnel` / `waterfall` は、代替表示から実際の描画に変わる。0.3 の厳格モードを通っていた文書も、heatmap に `y` の指定が無い・列の型が合わない（`chart_props_invalid`）、種類に合わない指定がある（`chart_option_ignored`）と落ちることがある
  - schema の診断に `chart_props_invalid` と `sparkline_invalid` が増えた。どちらも厳格モードではエラー、寛容な検証では警告
  - `RendererDiagnosticCode` が増えた（`slide_block_overflow`・`slide_template_ignored`・`chart_adapter_error`・`chart_option_unsupported`）。コードで網羅する分岐には既定の枝を置く
  - スライドを印刷する間だけ（3 経路とも）、Renderer を包むホストの要素の margin と padding を 0 にする

### Patch Changes

- Updated dependencies [2c4aed7]
  - @8sk-tty/distill-schema@0.4.0

## 0.3.0

### Minor Changes

- 74349aa: v0.3。表現力の土台と部品を足す。3 パッケージは固定グループで同じ 0.3.0 になる。
  
  - 色・文言・向き: 配色（`palette` / `colorScheme` / 文書の `theme`。ライトとダーク、印刷は常にライト）、`messages`（文言の差し替え）、`density`、`dir`（RTL）
  - 部品: `callout`・`image`・`divider`、出典・注記（`source` / `footnote`）、KPI の比較 3 件・目標と達成率・スパークライン
  - チャート: pie / donut、複合（棒 + 折れ線）、二軸、参照線、注釈、ツールチップの書式、中央の数値、凡例の切り替え（`state.hiddenSeries`）
  - テーブル: グループ化（小計つき）、条件付き書式、行の展開（明細）
  - 折りたたみの section（`collapsible` / `defaultOpen`、`state.openSections`、アコーディオン）。印刷では常に展開する
  - insight: `format`（text / markdown）、`refs`（章・ブロックへの移動）、確認状態、元の AI の文章に戻す
  - 代替テキスト、`rowSpan` / `minHeight`、再試行、カーソル型ページング（`cursorResolvers`）、`transform`（filter → sort → limit → pick。集計はしない）
  - 考察とコールアウトの編集（`editable` / `onBlockEdit`。schema の `applyBlockEdit` で JSON に反映する。永続化は利用側）
  - schema: `applyBlockEdit`、`applyTransform`、`DocumentTheme`・`PalettePreset` などの型を足す。内部用の `./internal` サブパスを足す（`@internal`。互換の対象外）
  
  動かすときに気をつけること。
  
  - `minRenderer: "0.3.0"` を、v0.3 の機能を使う文書に書くことを勧める。書いておくと、判定する古い Renderer が開いたときに「Distill 0.3 以上が必要」の案内が出る。書かないと、0.2 の Renderer は新しいブロック種別を代替表示にする
  - ブロック種別が増えた（`callout` / `image` / `divider`）。ブロック種別を `never` で網羅する `switch` は、既定の枝が要る
  - `RendererDiagnosticCode` が増えた（`palette_invalid`・`message_invalid`・`image_src_blocked`・`image_load_failed`・`kpi_comparisons_truncated`・`chart_value_skipped`・`chart_annotation_unmatched`・`series_state_invalid`・`section_state_invalid`・`table_group_ref_limited`・`table_subtotal_unmatched`・`cursor_invalid`・`cursor_repeated`・`edit_handler_missing`）。コードで網羅する分岐には既定の枝を置く
  - schema の診断が増えた: `insight_ref_not_found`・`transform_invalid`・`conditional_format_invalid`・`chart_option_ignored`。4 つとも、寛容な検証では警告で（該当する部分だけが無効になる）、厳格モードではエラー。v0.3 の機能を書いた文書で出る
  - 画像は、data URI（png / jpeg / webp / gif）か、`imageOrigins` に一致する origin の https だけ表示する。相対パスと http は表示しない
  - `--ds-chart-N` は `--ds-series-N` の別名になった。`--distill-chart-N` での上書きは今までどおり効く
  - チャートの内部（軸・系列の並び・ツールチップ）は、`dir="rtl"` でも左から右に描く。タイトル・凡例・注釈の一覧は RTL に従う
  - `transform` を書いたテーブルの `totalRow` / `subtotals` は、JSON の値のまま変わらない。行を減らした表に合計を出すのは文書の責任
  - `distill validate`（CLI）は、v0.3 の文書を検証できる。`minRenderer` の助言は v0.2 の機能だけを見る。v0.3 の文書でも、v0.2 の機能（折りたたみの `section` を含む `section` など）を使い `minRenderer` が無ければ、`0.2.0` を勧める `min_renderer_missing` が出る。v0.3 の機能を使う文書は、助言に関わらず `"0.3.0"` を書く

### Patch Changes

- ba152b9: 印刷で、ブロックのタイトル（説明があれば説明も）と節の見出しを、ページの末尾に取り残さないようにしました。表・チャート・markdown・insight・KPI グリッドのタイトルは、下のブロックと同じページに送られます。ブラウザの `break-after: avoid` だけで守り、px の余白は使いません（説明の行数、見出しの入れ子、折りたたみの節でも同じです）。収まるブロックは今のページに残り、最後のページが増えることもありません。印刷では Card と、全幅のセルだけの Grid を縦に並べるブロックにします（Chromium が flex / grid の中で見出しと中身を離したり、分割した表の後ろの内容を落としたりするため）。本体が分けられない 1 つの塊だけの表（1 行、行 + 展開した詳細、グループ見出し + 1 行）は Card ごとページを分けません（表ブロックが `<table>` に付ける `data-distill-unsplittable` 属性で決めます。markdown の中の GFM 表には付かないので、1 行の GFM 表を持つ背の高い markdown が次のページへ押し出されることはありません。markdown の中身が 1 行の GFM 表だけのときは、構造で同じ扱いにします）。Card と KPI グリッドのタイトルと説明をまとめる `<header>` に `data-ds-block-title` 属性、Card の `<section>` に `data-ds-card` 属性、表ブロックの `<table>` に `data-distill-table` 属性が付きます（画面の DOM にも出ます）。空白だけの説明は無いものとして扱います。また、グラフの x 軸で空文字のカテゴリがあっても、印刷時のラベル配置が止まらないようにしました（ラベルが空文字に変わる再描画でも、隣のラベルは配置し直されます）。
- 35f1b21: switch の `printAs: "all"` で、候補の並び順を画面と印刷で同じ決まりにそろえました。`order` を持つ候補が描画されない（空・非表示・改ページだけ）とき、その候補は位置を取らず書いた場所に残ります。この組み合わせの文書では、画面のタブの並びが grid と同じ決まりに変わります。
- Updated dependencies [74349aa]
  - @8sk-tty/distill-schema@0.3.0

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
