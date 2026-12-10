# 0001. 責任範囲：検証と描画だけを担う

- 状態: 承認
- 日付: 2026-12-08

## 背景
Distill は、集計済みデータと AI の考察テキストを 1 つの JSON（文書）で受け取り、ダッシュボードと A4 レポート（v0.3 からスライド）を描画する React ライブラリ。BI ライブラリは機能を足すうちに集計・式言語・データ接続・PDF サーバーまで抱えがちで、そうなると依存とバンドルが膨らみ、「同じ文書から同じ描画」という性質も崩れる。どこまでをライブラリが持つかを最初に固定し、全フェーズで変えない。

出典: 設計書「責任範囲」「ロードマップ」の範囲外の記述、7章、8章、12章。

## 決定

### ライブラリが持つもの
- 文書の検証（`@8sk-tty/distill-schema`。サーバーでもブラウザでも動き、React に依存しない）
- 文書の描画（`@8sk-tty/distill`。`<DistillRenderer>`）
- ref データセットの取得の制御（ページング、まとめ、キャッシュ、破棄）。取得そのものは利用者が渡す resolver が行う
- ブラウザ印刷（印刷パイプライン、`useDistillPrint`）と、自動 PDF 生成を支援する目印（`target="print"`、`data-distill-ready`、`data-distill-errors`、`onReady`）
- JSON Schema の出力（`toJSONSchema`、insight 用の `insightSchema`）

### 全フェーズで持たないもの
- SQL・集計・式言語。データの加工は v0.2 の transform（filter / sort / limit / pick）までで、集計はしない
- LLM の呼び出しと API キーの管理
- サーバー側での PDF 生成
- PowerPoint（.pptx）出力

### 利用者側（バッチ）の責任
- 集計値を出し、考察テキストだけを LLM に書かせる。LLM には `insightSchema` を構造化出力の型として渡し、結果を `{ id, type: "insight", props }` に包む
- ref データの取得（resolver の実装）と、その認可
- PDF の自動生成：`mode="report" target="print"` で描画したページをヘッドレスブラウザ（Chromium）で開き、`data-distill-ready` を待って `page.pdf()` を呼ぶ。手順は `apps/example-next` に例として置き、ライブラリには含めない

### 本体の外に置くもの
- 作成キット（Playground、CLI、サンプル、ビルダー）は別のアプリ・パッケージとして作る。ドラッグ&ドロップのビルダーは `apps/studio`（`@8sk-tty/distill-studio`、v1.0）とし、dnd-kit などの依存はそのアプリだけに入れる
- Playground のエラー位置特定用の JSON パーサーも Playground だけの依存にする

### 「毎回同じ結果」の範囲
同じ文書・同じ Distill のバージョン・同じブラウザで同じ描画になること。Intl の出力はブラウザ間で差があるため、それ以上は保証しない。

前提として固定するもの：resolver が返すデータ、Renderer の設定（mode・target・theme・locale・state・登録したカスタムブロック）、枠の幅、ホストの CSS 変数とフォント。ライブラリはこれら以外の入力（現在時刻、乱数、閲覧場所のタイムゾーンなど）で描画を変えない。ref データの中身が変われば描画も変わるのは正しい挙動で、再現性のテストでは resolver の応答を記録したものと、固定したホストを使う。

## 理由・検討した代替案
- LLM 呼び出しの内蔵: 不採用。API キーの管理と非決定的な出力がライブラリに入り、同じ文書から同じ描画という性質が崩れる。構造化出力用のスキーマを渡すだけで、バッチ側は十分に組める
- 集計・式言語（transform での group by など）: 不採用。集計エンジンを持つと SQL の再実装になり、範囲が際限なく広がる。集計済みデータを受け取る前提ならブラウザ側では選択と並び替えで足りる
- @react-pdf/renderer による PDF 生成: 不採用。描画処理を別に作る二重実装になり、Recharts も使えない。ブラウザ印刷なら画面と同じ描画を CSS で改ページできる
- サーバー側 PDF（ライブラリ同梱のヘッドレスブラウザ）: 不採用。サーバー資源と重い依存が要る。目印（`data-distill-ready`）を出せば利用者側で数行で組める
- PPTX 出力: 不採用。大きな依存が増え、チャートを .pptx 側で描き直す二重実装になる。スライドは v0.3 で画面と PDF（横向き）で提供する
- ビルダーを本体に同梱: 不採用。DnD の依存が描画だけを使う利用者にも入る

## 影響
- 新しい機能の提案は、まずこの範囲に入るかで判断する。範囲を変えるときは、この ADR を置き換える新しい ADR を出す
- schema パッケージは zod 以外に依存しない。サーバーで使う関数は schema パッケージからだけ出す
- 自動 PDF の対応ブラウザは Chromium とし、`apps/example-next` の `/print` ルートと Playwright のスクリプトで確認する（v0.1 の完了条件）
- データの正しさ（集計値、考察と数値の一致）は利用者の責任。v1.0 の insight の数値照合（claims）は、食い違いを警告するだけで、データは直さない

## 追補（2026-12-10、状態: 提案。v1.0 までの設計の PR のマージで承認）
「毎回同じ結果」の範囲の「前提として固定するもの」を次のとおり改める（`docs/design/v1/m3.md` の 7 章の項目 3a・3b）。
- Renderer の設定は「Renderer の props のすべて」と読む。M3 で足す `palette`・`colorScheme`・`allowDocumentTheme`・`density`・`dir`・`messages`・`imageOrigins`・`editable`・`reviewBadge` も含む。
- 閲覧環境のうち次の 2 つを、描画を変えてよい入力に加える。どちらも印刷 3 経路（印刷ボタン・`target="print"`・Ctrl+P）の結果を変えない。
  - OS の配色（`prefers-color-scheme`）: Renderer の `colorScheme: "auto"` か文書の `theme.colorScheme: "auto"` のときだけ、画面の配色に使う。印刷は常にライト。
  - 入力装置（`pointer: coarse`）: 編集 UI の編集ボタンを常に出すかどうかだけに使う。編集 UI は印刷と発表中には出ない。
- これ以外の閲覧環境（現在時刻・乱数・閲覧場所のタイムゾーンなど）で描画を変えない決まりは変えない。
- 理由: どれも開発者が渡す値か画面だけの見た目で、同じ文書・同じ設定から作る PDF と紙の結果は変わらない。OS の配色に合わせたいホストごとに `matchMedia` の購読を書かせずに済む。
