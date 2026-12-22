# 0003. CSS の配布方法：ビルド済み CSS を同梱する

- 状態: 承認
- 日付: 2026-12-08
- 改訂: 2026-12-10（スライドの `@page` の追補。承認（2026-12-14、ユーザーが一括で承認））

## 背景
Distill は Next.js などのホストアプリに組み込まれる。ホストには Tailwind v4 のもの、v3 のもの、Tailwind を使わないものがあり、shadcn を入れているかもまちまち。どのホストでも Distill の見た目が変わらず、逆に Distill を入れてもホストの見た目が変わらないことが必要。印刷時はホストの画面を隠すが、Distill の無いページの印刷には影響させない。

出典: 設計書「推奨技術スタック」、比較表 B、7章（印刷用 CSS）、10章、v0.1 の完了条件（CSS）。

## 決定
- **配布物**: Tailwind v4 でビルドした CSS を `@8sk-tty/distill/styles.css` として npm パッケージに同梱する。利用者は `import "@8sk-tty/distill/styles.css"` の1行で使える。ソースは `packages/react/src/styles/index.css`
- **依存**: `tailwindcss` は開発時の依存だけにし、peerDependencies に入れない。shadcn 関連の依存も持たない（部品は自前）
- **衝突回避**:
  - ユーティリティは `ds:` 接頭辞（Tailwind v4 の `prefix(ds)`）で生成する
  - 出力はすべて `@layer distill` の中に置く。利用者には `@layer theme, base, components, distill, utilities;` の宣言を推奨する
  - リセット CSS（preflight）は出さない。`@import "tailwindcss"` は preflight を含むので使わず、theme と utilities だけを接頭辞付きで読み込む構成でビルドする。必要な初期化はルート要素（`.ds-root`）の下だけに書く
  - 出力した `dist/styles.css` に対するテストで、すべての規則が `@layer distill` の中にあること、preflight の規則が無いこと、セレクタが `.ds-root` の下か `ds:` 付きのクラスか `html[data-distill-printing]` に限られること、を確かめる（`@property` の登録は別に一覧して確認する）
  - 利用者の `className` はルート要素に付けるだけにして、tailwind-merge は使わない
- **テーマ変数（二段構え）**:
  - 既定では `--distill-*` → 既定値の順に読む。Tailwind v3 の HSL 数値形式のアプリでも色が壊れない
  - `theme="shadcn"` を指定したときだけ、`--distill-*` → shadcn の変数（`--background`・`--primary`・`--chart-1` など）→ 既定値の順に読む（v4 の完全な色値が前提）
  - 内部では `--ds-*` に解決してから使う。チャートの配色は `--chart-1..5` 相当、KPI の色は `--ds-positive` / `--ds-negative`
  - ダークモードは `.dark` と `[data-theme]` の両方に対応する
- **印刷用 CSS の閉じ込め**:
  - 名前付きのページ `@page distill-a4` を使い、ホストの印刷設定に影響させない（例外: スライドの印刷中の余白。下の追補）
  - `print-color-adjust: exact` と明るいテーマを強制する
  - ホスト画面を隠す指定は、印刷ボタンの処理中か `target="print"` のマウント中（`html[data-distill-printing]`）に限って効かせ、layer 内で `!important` を付ける。Distill の無いページで Ctrl+P しても普通に印刷される
  - ブラウザ標準の印刷（Ctrl+P）では `data-distill-printing` を付けず、ホスト画面は隠さない。ページ全体がそのまま印刷され、Distill の部分だけが `beforeprint` で印刷向けに描き直される（設計書 7章の代替表示）。描き直しは `afterprint`、来ない環境では画面に戻ったときに元へ戻す
  - 確認する4通り: 印刷ボタン、`target="print"` の直接表示、Distill のあるページでの Ctrl+P、Distill の無いページでの Ctrl+P
- **追加の配布経路**: 自前の部品を shadcn レジストリでコピー配布する経路は v0.2 で追加する（npm パッケージと併用。置き換えではない）

## 理由・検討した代替案
- Tailwind のソースを配布し、利用者側でビルドさせる: 不採用。CSS の重複は無くなるが、利用者が `@source` を設定し忘れると表示が崩れ、Tailwind v3 では動かない。利用者全員が v4 の社内向けライブラリなら選ぶ余地がある
- shadcn レジストリのみ（コピー配布）: 不採用。更新が利用者に届かず、ロジックが二重化する。見た目だけを差し替えたい人向けに v0.2 で併用する
- CSS-in-JS: 検討外。印刷と SSR で扱いが難しく、ビルド済み CSS で足りる
- 弱み（ユーティリティクラス単位での上書きがしにくい）は、CSS 変数と className で補う

## 影響
- v0.1 の完了条件として、Tailwind v4 + shadcn、Tailwind v3 + shadcn、素の CSS の3種のホストで、Distill の見た目が変わらないこと、`styles.css` を読み込んでもホスト画面が変わらないことを、読み込み順の前・後の両方で確かめる
- 部品のスタイルは `ds:` 付きのクラスと `--ds-*` 変数だけで書く。ホストのクラス名や変数を直接参照しない（`theme="shadcn"` の解決部分を除く）
- 未確認: Tailwind v4 が全体に登録する `@property --tw-*` が、接頭辞付きのビルドでもホストの定義と衝突しないか。CSS 衝突テストで確かめ、衝突する場合はこの ADR を改訂する
- 追補（2026-12-10、C5 の検証結果）: ページ番号と余白の文字（v0.2）のために、Renderer は実行時に `<style>` 要素を 1 つだけ出す。
  - この要素は `@layer distill` の外に置く。レイヤー内に置くと、ホストのレイヤー外の `@page` の指定に負けるため。
  - 中身は次のものだけにする: インスタンスごとのページ名の `@page` 規則（`size` と `margin` も書き直す。ページ番号用と、下の追補のスライド用）と、`html[data-distill-printing]` を条件にしたセレクタ。
  - 追補（2026-12-10、v1 の詳細設計 m4。承認（2026-12-14、ユーザーが一括で承認））: スライド（v0.4）の `@page` 規則（`size: 1280px 720px; margin: 0`）も、静的な `styles.css` ではなく、この同じ `<style>` に入れる。レイヤー内に置くとホストの `@page { size: A4 }` に負けるため。
    - ページ名はインスタンスごとに作る（例 `distill-slide-<id>`、ページ番号の名前付きページも同じ関数で作る）。
    - `<id>` は React の `useId()` の値から作る。`useId()` は React 18 で `:r0:`、React 19.1 以降で `«r0»` のような値を返し、どちらも CSS の識別子として正しくない。そこで英数字以外の文字（`_` を含む）を `_` ＋ 16 進のコードポイント ＋ `_` に置き換え、先頭に `distill-` を付ける。置き換えは 1 対 1 なので、違う id が同じ名前にならない。
    - 名前はこの関数でしか作らず、文書の文字列をページ名に使わない。
    - 各スライドの要素にページ名を当てる `page: distill-slide-<id>` は、この `<style>` ではなく、その要素のインラインの style 属性で付ける。画面に描画したまま Ctrl+P で印刷する経路では `data-distill-printing` が付かず、条件付きのセレクタでは当たらないため。インラインの値も同じ関数で作った名前だけにする。
    - 例外（2026-12-23、ユーザーが承認）: スライドを印刷する間だけ、スライドを囲むホスト側の要素（`html`・`body`・途中の要素）の `margin` と `padding` を 0 にする規則を、この `<style>` に入れる。`data-distill-printing` を条件にしないので、Ctrl+P でも効く。
      - 理由: スライドは余白なしの 1280×720 のページに 1 枚ずつ収める。Ctrl+P ではホスト画面を隠さないため、ブラウザ標準の `body` の余白だけでもスライドがページからずれる。
      - 範囲: スライドの印刷用の描画を中に含む要素だけ。スライドの無いページと、画面の表示には影響しない。
      - 欠点: 同じページにあるホスト側の内容も、印刷するときの余白が変わる。
    - 例外（2026-12-23、ユーザーが承認）: スライド用の `@page` 規則の `size` と `margin` に `!important` を付ける。
      - 理由: Chromium は名前の有無によらず後に書かれた `@page` を採る。`!important` が無いと、文書の後ろにあるホストの `@page { size: A4 }` に負けて、1 枚が 1 ページに収まらない。
      - 範囲: Distill が作ったページ名の `@page` だけ。ホストのページの大きさは変えない。
    - 例外（2026-12-23、ユーザーが承認）: スライドの印刷用の描画を直下に持つ Renderer のルート（`.ds-root`）に、同じページ名を当てる `page` の規則を、この `<style>` に入れる。`data-distill-printing` を条件にしない。
      - 理由: 絞り込みの条件の一覧と `minRenderer` の注意は、1 枚ごとの要素の外に描く。ルートにもページ名が無いと、そのページだけホストの大きさになる。
      - 範囲: その描画を持つルートだけ。`page` は印刷だけに効き、画面の表示は変わらない。
  - 文字はすべて CSS 文字列のエスケープ関数を通す。挿入は `dangerouslySetInnerHTML` で行う（React 18.3 の SSR は子のテキストを HTML エスケープし、CSS が壊れるため）。
  - 対応は Chromium 系（Chrome / Edge 131 以上）だけ。Safari と Firefox では番号が出ない。
  - 既知の制限（README に書く）:
    - ホストが自分で定義した余白ボックス（例: `@top-center`）は、Distill のページにも出る。
    - nonce の無い `<style>` を禁じる厳格な CSP では番号が出ない（nonce の prop は必要になったら任意の prop として足す）。
