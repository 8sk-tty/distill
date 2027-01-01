# @8sk-tty/distill

集計済みデータと AI の考察テキストを 1 つの JSON で受け取り、ダッシュボードと A4 レポートを毎回同じ結果で描画する React ライブラリ。集計・LLM の呼び出し・サーバー側の PDF 生成はしない（[ADR 0001](../../docs/adr/0001-scope-of-responsibility.md)）。

- スライド（`mode="slides"`）は[スライド](#スライド)
- ESM 専用。`"use client"` はこのパッケージの出力に付く（`@8sk-tty/distill-schema` と CLI には付かない）
- サーバー側で使う関数（`parseDocument` など）は [`@8sk-tty/distill-schema`](../schema/README.md) から import する

## インストール

```sh
pnpm add @8sk-tty/distill react react-dom react-is zod
```

| peerDependencies | 範囲 |
|---|---|
| `react` / `react-dom` / `react-is` | `^18.3.0 \|\| ^19.0.0`（3 つは同じ版にそろえる） |
| `zod` | `^4.0.0` |

サーバーで描画・検証するときの Node.js は 22 以上（22.0.0 と 24 で確認）。

`@8sk-tty/distill-schema` は依存として入る。アプリのコードから直接 import する（検証・サーバー・バッチ）ときは、アプリの依存にも `pnpm add @8sk-tty/distill-schema` で加える（pnpm では、依存の依存は import できない）。`tailwindcss` は不要（ビルド済みの CSS を同梱している）。

## 最小の使い方

```tsx
import { DistillRenderer } from "@8sk-tty/distill";
import "@8sk-tty/distill/styles.css";

export function Report({ document }: { document: unknown }) {
  return <DistillRenderer document={document} mode="report" />;
}
```

`document` は JSON をパースしたオブジェクト。不正なブロックは代替表示になり、文書全体は失敗しない。致命的なのは「文書がオブジェクトでない」「`version` が `"1"` でない」「`root` が無い」の 3 つだけ（[ADR 0002](../../docs/adr/0002-schema-v1.md) 規則 1）。

### 公開 API

| 名前 | 内容 |
|---|---|
| `DistillRenderer` | 描画コンポーネント。`ref` は `DistillHandle`（`print()` / `getState()`。v0.4 で、スライドの `startPresenting()` / `stopPresenting()` / `goToSlide(index)`） |
| `useDistillPrint(ref)` | 印刷ボタン用フック。`{ print, status }`（`status` は `"idle" \| "preparing" \| "printing"`） |
| `defineBlock({ name, props, component, async? })` | カスタムブロックの定義 |
| `VERSION` | このパッケージの版（`minRenderer` の判定に使う） |
| `rechartsAdapter` | 組み込みのチャートアダプター（[チャートのアダプター](#チャートのアダプター)） |
| 型だけの再エクスポート | `@8sk-tty/distill-schema` の型 `DistillDocument`、`Cell`、`Column`、`Diagnostic`、`Format`、`Row`、`FilterValue`、`DocumentTheme`、`PalettePreset`、`ReviewStatus`、`BlockEdit`、`ApplyBlockEditResult`。関数や Zod スキーマ（`parseDocument` / `safeParseDocument` / `documentSchema` / `toJSONSchema` など）は再エクスポートしない。それらは `@8sk-tty/distill-schema` から import する |
| 型 | `DistillRendererProps`、`DistillHandle`、`DistillState`、`BlockDefinition`、`BlockComponentProps`、`Resolver`、`ResolverQuery`、`ResolverResult`、`CursorResolver`、`CursorResolverQuery`、`CursorResolverResult`、`RowsResolver`、`RowsResolverQuery`、`RowsResolverResult`、`Messages`、`Mode`、`Target`、`Tier`、`Theme`、`PrintStatus`、`UseDistillPrint`、v0.5 の `DistillSlots`・`SlotBlockInfo`・`BlockHeaderSlotProps`・`BlockStateSlotProps`・`BlockErrorSlotProps`・`BlockClickEvent`・`InitialData`・`InitialQuery`・`UrlRequest`・`UrlResult` ほか |

### `DistillRenderer` の props

| prop | 型 | 必須 | 内容 |
|---|---|---|---|
| `document` | `unknown` | 必須 | 文書（パース済みの JSON） |
| `mode` | `"dashboard" \| "report" \| "slides"` | 省略可 | 既定は `dashboard` |
| `target` | `"screen" \| "print"` | 省略可 | `"print"` は印刷用の木をそのまま描く（自動 PDF 用）。既定は `screen` |
| `theme` | `"default" \| "shadcn"` | 省略可 | `"shadcn"` のときだけ shadcn の CSS 変数を読む |
| `resolvers` | `Record<string, Resolver>` | 省略可 | `paging: "page"`（既定）の `ref` データセットの取得関数（`sourceKey` で引く） |
| `blocks` | `BlockDefinition[]` | 省略可 | カスタムブロック |
| `chartAdapters` | `readonly ChartAdapter[]` | 省略可 | チャートを描くアダプター（[チャートのアダプター](#チャートのアダプター)） |
| `showClaimWarnings` | `boolean` | 省略可 | v0.6。`true` で、データと合わない考察の数値があるブロックに「数値の確認」の印を出す（画面だけ）。既定は `false`（[考察の数値の照合](#考察の数値の照合claims)） |
| `locale` | `string` | 省略可 | `meta.locale` より優先 |
| `state` / `defaultState` / `onStateChange` | `DistillState` ほか | 省略可 | switch の選択、表の並び順、フィルタの値（`filters`）、チャートの凡例で隠した系列（`hiddenSeries`）、折りたたみの section の開閉（`openSections`）、`repeat` の複製ごとの並び順と隠した系列（`repeat`。v0.6）、スライドの現在の番号（`slide`。0 から。v0.4）。`state` を渡すと switch の選択と表の並び順は制御される。フィルタは `state.filters` を渡したときだけ制御される。`hiddenSeries` と `openSections` の、文書に無い id や形の合わない値は捨てられ、`series_state_invalid` / `section_state_invalid` で通知される |
| `csvExport` | `boolean` | 省略可 | `true` で表に CSV の書き出しボタンを出す。既定は `false`（[CSV の書き出し](#csv-の書き出し)） |
| `onReady` / `onError` | 関数 | 省略可 | 描画完了（`{ errors }`）と診断・エラーの通知。`DistillErrorEvent.kind` の値は後の版で増えうるので、`kind` で分岐する `switch` には既定の枝を置く |
| `readyTimeout` | `number` | 省略可 | ブロックが完了しないときにエラー扱いにするまでのミリ秒。既定 10000。グラフとスライドの部品を読み込む時間も含む |
| `scrollElement` | `HTMLElement \| null` | 省略可 | 狭い画面の仮想化テーブルが使う、ホスト側のスクロール要素。`null` は「まだ付いていない」（最大 1 秒待つ）。渡さなければブロック内でスクロールする |
| `className` | `string` | 省略可 | ルート要素にだけ付く |
| `palette` | `"default" \| "colorblind" \| "grayscale" \| string[]` | 省略可 | v0.3。チャートの系列の色。プリセット名（`colorblind` / `grayscale` は v0.7）か、`#rgb` / `#rrggbb` の 1〜12 色。正しくなければ `palette_invalid` を出して無視する。文書の `theme.palette` が使えるときは文書が優先する（[テーマ](#テーマ)） |
| `printPalette` | `palette` と同じ | 省略可 | v0.7。印刷用の表示だけの系列の色。指定すると、印刷では文書の `theme.palette` と `palette` より優先する。正しくなければ `palette_invalid` を出して無視する（[テーマ](#テーマ)） |
| `colorScheme` | `"light" \| "dark" \| "auto"` | 省略可 | v0.3。省略すると v0.1 のとおり、ホストの `.dark` などで決まる。`"auto"` は OS の設定に従う（画面だけ）。印刷は常にライト。文書の `theme.colorScheme` が使えるときは文書が優先する |
| `allowDocumentTheme` | `boolean` | 省略可 | v0.3。文書の `theme` が `palette` / `colorScheme` を上書きしてよいか。既定は `true`。`false` にすると文書の `theme` は無視される |
| `messages` | `Partial<Messages>` | 省略可 | v0.3。ライブラリが出す文言の一部を差し替える。値は文字列として出し、HTML としては扱わない。文字列でない値は `message_invalid` を出して無視する |
| `density` | `"comfortable" \| "compact"` | 省略可 | v0.3。既定は `comfortable`。印刷は常に `comfortable`。v0.7 から、表の行の高さに加えて余白と隙間も変える（[余白と文字組みのトークン](#余白と文字組みのトークン)） |
| `dir` | `"ltr" \| "rtl" \| "auto"` | 省略可 | v0.3。既定は `ltr`。`"auto"` は、使う言語（`locale` prop ＞ `meta.locale`）が ar / he / fa / ur のときだけ `rtl`。チャートの内部は `rtl` でも左から右（[既知の制約](#既知の制約)の 8） |
| `imageOrigins` | `string[]` | 省略可 | v0.3。`image` ブロックが読み込んでよい https の origin（`https://cdn.example.com` の形）。https の画像は、ここに一致するときだけ表示する。既定は空（data URI は関係なく表示する）。[既知の制約](#既知の制約)の 10 |
| `cursorResolvers` | `Record<string, CursorResolver>` | 省略可 | v0.3。`paging: "cursor"` の `ref` データセットの取得関数（`sourceKey` で引く）。[既知の制約](#既知の制約)の 11 |
| `rowsResolvers` | `Record<string, RowsResolver>` | 省略可 | rc.2。`paging: "none"` の `ref` データセットの全行を返す関数（`sourceKey` で引く。[全行を返す関数](#全行を返す関数rowsresolvers)） |
| `editable` / `onBlockEdit` | `boolean` / 関数 | 省略可 | v0.3。`editable` を `true` にすると、画面の insight と callout に編集の UI が出る（印刷では出ない）。`onBlockEdit` に、保存された編集（`BlockEdit`）が渡る。`@8sk-tty/distill-schema` の `applyBlockEdit` で JSON に反映する。保存は利用側の仕事。`onBlockEdit` が無いと `edit_handler_missing` |
| `reviewBadge` | `boolean` | 省略可 | v0.3。`true` で、`reviewStatus`（`ai` / `reviewed` / `edited`）を持つ insight と callout に文字のバッジを出す。既定は `false` |
| `pagePreview` | `boolean` | 省略可 | v0.4。`true` で、`mode="report"` の画面に A4 の改ページの位置を出す。既定は `false`（[改ページ表示](#改ページ表示)） |
| `onPresentingChange` | `(presenting: boolean) => void` | 省略可 | v0.4。スライドの発表が始まった・終わったときに呼ばれる |
| `slots` | `DistillSlots` | 省略可 | v0.5。見出しと読み込み中・空・エラーの表示を置き換える（[slots](#slots)） |
| `onBlockClick` | `(event: BlockClickEvent) => void` | 省略可 | v0.5。チャートの点や棒・表の行・KPI の項目を押したとき（画面だけ。[`onBlockClick`](#onblockclick)） |
| `initialData` | `InitialData` | 省略可 | v0.5。サーバーで先に取った `ref` の行（[データ](#データ-initialdata-と-url)） |
| `urlHandler` | `(request: UrlRequest) => Promise<UrlResult>` | 省略可 | v0.5。`url` のデータセットを取得する |
| `allowedUrls` | `readonly string[]` | `[]` | v0.5。`url` を許可する接頭辞。空なら全部拒否する |
| `limits` | `Partial<DistillLimits>` | 省略可 | v0.9。文書の大きさの上限。書いた項目だけ既定を置き換える（[大きさの上限](#大きさの上限limits)） |

描画の完了は、ルート要素の `data-distill-ready="true"` と `onReady` で分かる（自動 PDF はこれを待つ）。

## CSS

```ts
import "@8sk-tty/distill/styles.css";
```

- すべての規則が `@layer distill` の中にある。クラスは `ds:` 接頭辞、変数は `--distill-*`（内部は `--ds-*`）。リセット CSS は出さない（[ADR 0003](../../docs/adr/0003-css-distribution.md)）
- 利用者側の Tailwind v4 では、レイヤーの順序を宣言する。アプリの CSS の先頭（どの `@import` よりも前）に書き、その CSS を `@8sk-tty/distill/styles.css` より先に読み込む:

  ```css
  @layer theme, base, components, distill, utilities;
  ```

  `distill` のスタイルが、ホストの `utilities` より弱く、`base` / `components` より強くなる。順序は、それぞれの名前が最初に現れた位置で決まる。Distill の CSS を宣言や Tailwind より先に読み込むと、後から宣言しても変わらず、Tailwind のリセットが勝って、余白・罫線・見出しの太さが崩れる。宣言が無くても Tailwind を先に読み込めば崩れないが、`distill` は `utilities` より強くなる
- レイヤーの外に書いた CSS（Tailwind v3 のリセットなど）は、いつも Distill より強い（[既知の制約](#既知の制約) 26）
- ダークモードは `.dark` と `[data-theme]` の両方に対応する

### 公開の CSS 変数

利用側が `--distill-*` を定義すると、その値を使う。Distill 自身は `--distill-*` を定義しない。`--ds-*` は内部の変数で、名前も意味も変わることがある。

#### 色と書体のトークン

| 変数 | 既定値（ライト） | 既定値（ダーク） | 効く場所 |
| --- | --- | --- | --- |
| `--distill-bg` | `oklch(1 0 0)` | `oklch(0.145 0 0)` | 全体の背景 |
| `--distill-fg` | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` | 文字 |
| `--distill-card` | `oklch(1 0 0)` | `oklch(0.205 0 0)` | カードの背景 |
| `--distill-card-fg` | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` | カードの文字 |
| `--distill-muted` | `oklch(0.97 0 0)` | `oklch(0.269 0 0)` | 控えめな背景 |
| `--distill-muted-fg` | `oklch(0.45 0 0)` | `oklch(0.708 0 0)` | 控えめな文字 |
| `--distill-border` | `oklch(0.9 0 0)` | `oklch(0.32 0 0)` | 枠線 |
| `--distill-primary` | `oklch(0.205 0 0)` | `oklch(0.922 0 0)` | 選択中のボタンなど |
| `--distill-primary-fg` | `oklch(0.985 0 0)` | `oklch(0.205 0 0)` | その上の文字 |
| `--distill-ring` | `oklch(0.55 0.19 260)` | `oklch(0.65 0.17 260)` | フォーカスの輪 |
| `--distill-positive` | `oklch(0.5 0.13 150)` | `oklch(0.75 0.15 150)` | 良い変化 |
| `--distill-negative` | `oklch(0.5 0.19 27)` | `oklch(0.72 0.17 25)` | 悪い変化 |
| `--distill-warning` | `oklch(0.5 0.12 70)` | `oklch(0.8 0.14 80)` | 警告 |
| `--distill-info` | `oklch(0.5 0.15 250)` | `oklch(0.75 0.12 250)` | 情報 |
| `--distill-chart-1` 〜 `-12` | `default` プリセットの色（`-9` 〜 `-12` は 1〜4 番目） | 同左のダークの色 | 系列の色。`palette` かプリセット名を指定すると、そちらが優先する |
| `--distill-tone-info-bg` | `oklch(0.95 0.03 250)` | `oklch(0.3 0.05 250)` | callout、表の条件付き書式、参照線（以下の `tone-*` も同じ） |
| `--distill-tone-success-bg` | `oklch(0.95 0.04 150)` | `oklch(0.3 0.05 150)` | 同上 |
| `--distill-tone-warning-bg` | `oklch(0.96 0.05 80)` | `oklch(0.32 0.06 80)` | 同上 |
| `--distill-tone-danger-bg` | `oklch(0.95 0.03 25)` | `oklch(0.3 0.06 25)` | 同上 |
| `--distill-tone-neutral-bg` | `--distill-muted` と同じ | 同左 | 同上 |
| `--distill-tone-emphasis-bg` | `oklch(0.94 0.01 260)` | `oklch(0.32 0.01 260)` | 同上 |
| `--distill-tone-{info,success,warning,danger,neutral,emphasis}-fg` | `--distill-fg` と同じ | 同左 | 同上の文字 |
| `--distill-radius` | `0.5rem` | 同左 | 角の丸み |
| `--distill-font-sans` | `ui-sans-serif, system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji"` | 同左 | 書体 |

色と書体のトークンは印刷にも効く（印刷は常にライト）。

#### 余白と文字組みのトークン

v0.7。画面だけに効く。印刷用の表示とスライドは固定の値を使い、利用側の定義を読まない。画面では、利用側の定義は `density` のどちらでも優先する。`density` は文字の大きさを変えない。

| 変数 | `comfortable` | `compact` | 印刷（固定） | 効く場所 |
| --- | --- | --- | --- | --- |
| `--distill-space-unit` | `0.25rem` | `0.25rem` | `1mm` | カードと KPI の中の、見出し・本文・注記の間（3 倍） |
| `--distill-card-padding` | `1rem` | `0.75rem` | `3mm` | チャート・表・考察のカード、代替表示、`repeat` の 1 件の仮の表示。KPI のカード（左右 0.75 倍、上下 0.625 倍）、callout（左右 1 倍、上下 0.75 倍）。印刷のカードは左右の余白が無い |
| `--distill-grid-gap` | `16px` | `12px` | `4mm` | grid、section、`repeat`、切り替えの操作が無く全部出す switch の間隔。stack は `sm` 0.5 倍・`md` 1 倍・`lg` 1.5 倍。KPI のカードの間隔は半分 |
| `--distill-font-size` | 指定なし | 指定なし | `1rem` | 本文。指定なしは周りの文字の大きさに従う |
| `--distill-line-height` | 指定なし | 指定なし | 指定なし | 本文の行の高さ（指定なしは 1.5、markdown の段落は 1.625） |
| `--distill-heading-line-height` | 指定なし | 指定なし | 指定なし | 見出しの行の高さ（指定なしは場所ごとに 1.375〜1.556） |
| `--distill-h2-size` | `1.25rem` | 同左 | 同左 | 深さ 2 の section の見出し、markdown の `#` |
| `--distill-h3-size` | `1.125rem` | 同左 | 同左 | 深さ 3 の section、markdown の `##`、目次の見出し、スライドのブロックの見出し |
| `--distill-h4-size` | `1rem` | 同左 | 同左 | 深さ 4・5 の section（6 はトークンを読まない）、カード・KPI・callout・`repeat` の見出し、markdown の `###` |
| `--distill-kpi-value-size` | `1.25rem` | 同左 | 同左 | KPI の値 |
| `--distill-row-height` | `36px` | `29px` | 読まない（固定） | 画面の表の行の高さ（下の節） |

スライドは `comfortable` の値で固定し、本文は `1rem`。小さい文字（`0.875rem` 以下）、フィルタ、編集フォーム、チャートは、これらのトークンを読まない。表の中身が読むのは `--distill-row-height` だけで、行の文字の大きさと左右の余白は変わらない。

##### 表の行の高さ（`--distill-row-height`）

画面の表の行の高さを CSS だけで変える。

```css
.my-dashboard { --distill-row-height: 44px; }
```

- 指定すると、`density` に関係なく全部の行がその高さになる。指定なしは `comfortable` が 36px、`compact` が 29px。
- 範囲は 28〜80px。整数の px に丸め、範囲の外は端の値にする。`px` / `rem` / `em` / `calc()` などの長さを書ける。`%`・`auto`・`0`・負の数・長さでない値は「指定なし」と同じで、診断は出ない。`calc()` の中で `%` は使えない。
- 効く所: データ・グループ・合計・読み込み中・失敗の行、行の詳細を開くボタン、スクロールの領域の高さ（見出し＋10 行）、読み込み中の骨組み。見出しの行（44px）、行の詳細の中身、狭い画面のカード、印刷、スライドは変わらない（カードで並べる表でも、行数が分かる前の骨組みは表と同じ高さになる）。
- セルの中は折り返さない。行を高くしても、見える文字は増えない。
- 値はブラウザーで読むので、サーバーの HTML と hydration の直後は `density` の既定の高さで描き、その後で 1 回だけ変わる。サーバーで行まで描く画面（`initialData`）では、この 1 回がレイアウトのずれになる。Next.js の例（1280×720）の CLS は、指定なし 0、`28px` で 0.02、`60px` で 0.23、`80px` で 0.42。
- スクロールの途中で高さが変わっても、先頭の行、フォーカスのある行、開いた詳細は保たれる。狭い画面で `scrollElement` を渡している場合は、上端で読んでいた行や文章が同じ位置に残る（残りが 80px 未満のブロックは読み終えたものとして、その次を保つ）。

### 読みやすさと操作

- コントラストは、付属の配色のライト・ダーク・印刷で、文字 4.5:1、系列色とフォーカスの輪と入力欄の枠 3:1 以上。入力欄・セレクトの枠は `--distill-muted-fg` の色で引く（`--distill-border` は区切りの線）。
- 表の数値、カード、合計、行の詳細の数値、チャートの目盛りと値は、等幅の数字（`tabular-nums`）。
- 押せる部品はすべてキーボードだけで操作でき、Tab の順は画面の並びと同じ。フォーカスの輪（`--distill-ring`）はキーボードで動かしたとき（`:focus-visible`）だけ出る。同じページに Renderer が 2 つあっても、キーはフォーカスのある側だけに効く。
- `prefers-reduced-motion: reduce` のときは、遷移・アニメーション・チャートの描画の動きがない。
- 狭い画面と中間の画面では、押せる部品の当たり判定が 44×44px 以上で重ならない（表の行とカードの中は、横 44px・縦は行の高さ）。除くのは、大きさが値で決まるチャートの印、本文の中のリンク、全体を縮めて描くスライドの中。編集できるブロックの編集ボタンは、常にブロックの上の行に出る。数値の確認をする考察ブロック（`showClaimWarnings` と `claims`）は、バッジのためにカードの上端に 44px の行を空ける（すべて一致すれば空のまま）。

## 文書のフィールド

正本は `@8sk-tty/distill-schema` の Zod スキーマ（`packages/schema/src`）。編集時の補完には JSON Schema（`@8sk-tty/distill-schema/v1.json`）を使う。

### 文書（`document`）

| フィールド | 必須 | 内容 |
|---|---|---|
| `version` | 必須 | `"1"` |
| `meta` | 必須 | `title`（必須）、`subtitle`、`generatedAt`（ISO 8601、オフセット付き）、`locale`、`currency`（ISO 4217 の大文字 3 文字）、`timezone`、`period`（`{ from, to }`、どちらも `YYYY-MM-DD` で両端を含む）、`author`、`confidentiality`（どちらも 1〜100 文字）。`period`・`author`・`confidentiality` は表紙に出る |
| `root` | 必須 | `grid` または `switch` のブロック。`stack` と `section` は置けない |
| `datasets` | 省略可 | データセット名 → データセット |
| `filters` | 省略可 | 絞り込み（[フィルタ](#フィルタ)） |
| `report` | 省略可 | 表紙・ページ番号・目次: `cover`、`pageNumbers`、`toc`（v0.4。どれも既定 `false`）、`tocDepth`（目次に載せる section の深さ。1〜3。v0.4）。目次は画面ではリンクになる。印刷の目次にページ番号は出ない。[表紙とページ番号](#表紙とページ番号) |
| `theme` | 省略可 | v0.3。`{ palette?, colorScheme? }`。チャートの系列の色（プリセット名か `#rgb` / `#rrggbb` の 1〜12 色）と配色（`light` / `dark` / `auto`）。[テーマ](#テーマ) |
| `minRenderer` | 省略可 | 必要な `@8sk-tty/distill` の最低バージョン（semver）。v0.8 の機能を使う文書には `"0.8.0"`、v0.7 の機能までなら `"0.7.0"`、v0.6 の機能までなら `"0.6.0"`、v0.5 の機能までなら `"0.5.0"`、v0.4 の機能までなら `"0.4.0"`、v0.3 の機能までなら `"0.3.0"`、v0.2 の機能だけを使う文書には `"0.2.0"` を書くことを勧める。rc.2 の機能は `"1.0.0-rc.2"`（[`minRenderer`](#minrenderer)） |
| `$schema` | 省略可 | JSON Schema の場所 |
| `x-*` | 省略可 | 文書・ブロック・データセット・列に置ける拡張キー。無視される |

### ブロック

共通フィールド: `id`（必須、文書内で一意）、`type`（必須）、`title`、`description`、`dataset`、`layout`、`visibility`（`"dashboard" | "report" | "slides"` の配列）、`print`（`maxRows`、`breakBefore`、`keepTogether`）。v0.3 で `source`（出典。1 行、300 文字まで）、`footnote`（注記。複数行、1000 文字まで）、`transform`（inline のデータセットから行を選ぶ。`filter` → `sort` → `limit` → `pick` の順に 1 回だけ適用する。合計や列の追加はしない。inline 以外のデータセットでは `transform_invalid` を出して無視する）が足された。`source` と `footnote` はブロックの下に出る。v0.8 で `emptyMessage`（データが 0 件のときの文言。1〜200 文字のプレーンテキスト）が足された（[空・読み込み中・失敗の表示](#空読み込み中失敗の表示)）。

| `type` | 役割 | `props` |
|---|---|---|
| `grid` | 12 列のグリッド（コンテナ） | `columns`（`12` のみ、省略可）。`children` が必須 |
| `stack` | 縦または横に並べる（コンテナ） | `direction`（`vertical` / `horizontal`、既定 `vertical`）、`gap`（`none` / `sm` / `md` / `lg`、既定 `md`）、`align`（`start` / `center` / `end` / `stretch`、既定 `stretch`）。`children` が必須。子の `colSpan` は無視する |
| `section` | 見出し付きのまとまり（コンテナ） | `numbered`（既定 `true`）、`collapsible`（画面で開閉できる。v0.3）、`defaultOpen`（`collapsible` のときの初期状態。既定 `true`）、`accordionGroup`（同じ名前の `collapsible` な section は、並んだものどうしで 1 つだけ開く。開いた section の内側に入れ子になった同じ名前の section は、親と同時に開ける。1〜50 文字）。`notes`（スライドの発表者ノート。2000 文字まで。v0.4）。見出しは `title`。子は `grid` と同じ 12 列で並ぶ。`children` が必須。印刷では常に開く（[stack と section](#stack-と-section)） |
| `page_break` | 印刷の改ページ | `props` は無い |
| `switch` | 切り替え（コンテナ） | `control`（必須: `tabs` / `select` / `segmented`。`segmented` は警告つきで `tabs` として描く）、`label`、`printAs`（`all` / `current` / `hide`）、`defaultValue`。`children` が必須 |
| `kpi_grid` | KPI タイル | `items`（必須）: `label`、`value`（数値または `null`）、`format`、`sentiment`、`comparisons`（`label`・`value`・`kind`（`relative` / `absolute`）・`format`・`sentiment`。3 件まで表示し、超えた分は `kpi_comparisons_truncated`）、`target`（`value`・`label`・`format`・`achievement`。達成率は文書に書く。ライブラリは計算しない）、`sparkline`（`values`: 2〜366 件の数値または `null`） |
| `chart` | チャート | `chartType`、`x`、`series`（1 件以上: `field`、`label`、`format`、`type`（複合: `bar` / `line` / `area`）、`axis`（二軸: `primary` / `secondary`））、`stacked`、`axes`（`primary` / `secondary` の `label`・`format`・`min`・`max`）、`referenceLines`（10 件まで）、`annotations`（20 件まで）、`percentField`・`centerValue`（pie / donut）、`alt`、`y`（heatmap の行の列。必須）、`size`・`pointLabel`（scatter の点の大きさと名前）、`conversion`（funnel の段の間の率）、`cumulative`・`totalFlag`（waterfall の累計と、合計の棒の印）。`y` 以降は v0.4 で、値は文書に書く（ライブラリは計算しない）。`dataset` が必須。pie / donut / heatmap / funnel / waterfall は最初の系列だけを使い、使えない指定（pie / donut の二軸・参照線・注釈、種類に合わない列の指定など）は `chart_option_ignored` を出して無視する。heatmap / funnel の参照線・注釈は描かず、`chart_option_unsupported` を出す |
| `table` | 表 | `columns`（表示する列のキー）、`defaultSort`（`field`、`dir`）、`totalRow`、`frozenColumns`、`mobile`、`csv`、`groupBy`（グループ化と小計。v0.3）、`conditionalFormats`（条件付き書式。20 件まで。v0.3）、`rowDetail`（行の展開。v0.3）、`sparklines`（行ごとの小さな折れ線・棒。`key`・`label`・`columns`（数値の列 2〜60）・`kind`（`line` / `bar`）。10 件まで。v0.4）（[表の機能](#表の機能)）。`dataset` が必須 |
| `insight` | AI の考察 | `summary`（必須）、`highlights`、`concerns`（各 `{ text }` の配列、省略または `null`）、`format`（`text` / `markdown`。v0.3）、`refs`（根拠にしたブロックの `blockId`。10 件まで。v0.3）、`reviewStatus`（`ai` / `reviewed` / `edited`。v0.3）、`original`（人が直す前の AI の文章。v0.3）、`claims`（本文の数値とデータの照合。50 件まで。v0.6。[考察の数値の照合](#考察の数値の照合claims)） |
| `markdown` | Markdown | `content`（必須）。生の HTML は無効 |
| `callout` | 注意書きの枠（v0.3） | `body`（必須。1〜10,000 文字）、`tone`（`info` / `warning` / `success`）、`format`（`text` / `markdown`）、`reviewStatus`、`original` |
| `image` | 画像（v0.3） | `src`（必須。base64 の data URI か https の URL。[既知の制約](#既知の制約)の 10）、`alt`（必須。飾りの画像は空文字）、`caption`、`width`・`height`（px。両方あると、読み込む前に枠の形を取り、表示の幅は `width` か枠の幅の小さい方） |
| `divider` | 区切り線（v0.3） | `label`（1〜100 文字） |
| `repeat` | 列の値ごとの繰り返し（v0.6） | `by`（値を分ける列）、`template`（`chart` / `table` / `custom`）、`values`、`max`、`columns`。`dataset` が必須（[繰り返し](#繰り返しrepeat)） |
| `custom` | 利用者定義 | `name`（必須）と、`defineBlock` で決めた `props`。`dataset`（`ref` / `url`）があるブロックは、データが届くか取得に失敗するまで `data-distill-ready` を待たせる（v0.5） |

- `when`: フィルタの値に応じてブロックを出し分ける（v0.5。[`when`](#when)）
- `layout`: `colSpan`（1〜12）、`rowSpan`（dashboard で占める行数。1〜6。v0.3）、`minHeight`（枠の最小の高さ。px、0〜1200。v0.3）、モード別の上書き（`layout.dashboard` / `layout.report` / `layout.slides` の `colSpan` と `order`）、画面幅別の上書き（`layout.narrow` / `layout.medium` の `colSpan`・`order`・`hidden`）が反映される。section の `layout.slides.template`（`cover` / `hero` / `two-column` / `kpi-chart`。v0.4）は、スライドの並べ方を選ぶ。中身が合わないとき、または `hero` / `two-column` で 1 枚に入らない行が出るときは、`slide_template_ignored` を出して、通常の並びで描く
- `chartType` の値: `bar` / `line` / `area`、v0.3 から `pie` / `donut`、v0.4 から `scatter` / `heatmap` / `funnel` / `waterfall`。scatter の `x` は数値の列。v0.5 の `crossFilter`（`{ "filter", "field"? }`）は[クロスフィルタ](#クロスフィルタ)
- `insight` を LLM に書かせるときは `@8sk-tty/distill-schema` の `insightSchema`（全キー必須、無いものは `null`）を厳格な構造化出力に使う。`{ id, type: "insight", props }` で包んで文書に入れる

**ブロック種別と列挙値は v1 の中で増えることがある。網羅的な分岐には既定の枝を置く。**

### 空・読み込み中・失敗の表示

`dataset` を使う組み込みのブロック（`chart` / `table` / `repeat`）の表示（v0.8）。`custom` は部品側で決める。

| 状態 | 画面 | 印刷 |
|---|---|---|
| 読み込み中 | 動きのない灰色の骨組み（`prefers-reduced-motion: no-preference` のときだけ明滅する）。`role="status"` と `aria-busy="true"` が付き、名前は `loadingBlock`（`title` が無ければ `loading`） | `target="print"` は行が届くのを待つ |
| 0 件 | `emptyMessage`、無ければ `empty` | 画面と同じ |
| フィルタで 0 件 | `emptyMessage`、無ければ `emptyFiltered`（そのデータセットに結びついたフィルタに値が入っていて、行が 1 件も残らないとき。行があるのに描くものが無いチャートと、行の無い `repeat` は `empty`） | 画面と同じ |
| 失敗 | 枠と `error`。`ref` / `url` なら「再試行」のボタン（読み上げる名前は `retryBlock`。`messages` の差し替えで表示中の文言 `retry` を含まなくなるときは、ボタンの文言がそのまま名前になる）。`role="alert"` は使わない | 枠と `error`（ボタンは出ない） |

- 骨組みの高さは、チャートは描くときの高さ、表は見出しと 5 行ぶん。`ref` のデータセットを分ける `repeat` の中の表は、届いた後に下が動かないように、描くときの高さ（見出しと 10 行ぶん。見えるまでの仮の枠は、説明・CSV ボタン・`source`・`footnote` も含めて、描くカードと同じ高さ）。行を一度描いた `ref` の表は、読み直す間（並び替え・絞り込み・再試行）は行があったときの高さのまま（エラーや 0 件の表示の高さは引き継がない）。slides の表の骨組みは、枠が予定の高さをはみ出さないように、見出しと 1 行ぶん。
- 再試行は、そのブロックの問い合わせだけを出し直す（同じ問い合わせを使うブロックは一緒に更新される）。
- 文言はすべて `messages` で差し替えられる。`emptyMessage` は文書の文字列で、HTML としては扱わない。区切りの無い長い文字列（URL など）は枠の中で折り返す。空白だけなら無いものとする。
- データセットを使わないブロックの `emptyMessage` は使わない。

### データセット

| `type` | フィールド |
|---|---|
| `inline` | `columns`（必須）、`rows`（必須: キー → 文字列・数値・真偽値・`null`） |
| `ref` | `sourceKey`（必須）、`columns`（必須）、`paging`（`page`（既定）/ `cursor`（v0.3） / `none`（rc.2））。行は `page` なら `resolvers[sourceKey]`、`cursor` なら `cursorResolvers[sourceKey]`、`none` なら `rowsResolvers[sourceKey]` が返す |
| `url` | v0.5。`url`・`format`（`json`（既定） / `csv`）・`columns`。ホストの `urlHandler` が取得し、`allowedUrls` に一致する URL だけを許す（[データ](#データ-initialdata-と-url)） |

列（`columns[]`）: `key`（必須）、`type`（必須: `string` / `number` / `boolean` / `date` / `datetime`）、`label`、`format`、`align`（`left` / `center` / `right`）、`unit`、`sortable`（rc.2。既定 `true`。[並べ替えできない列](#並べ替えできない列sortable-false)）。`date` は `YYYY-MM-DD`（暦日のまま表示。タイムゾーンでずらさない）、`datetime` は ISO 8601（オフセット付き）。`null` は欠損で、どの型でも使える。

`ref` の resolver:

```ts
const resolvers = {
  orders: async ({ page, pageSize, sort, filters, purpose, signal }) => {
    // purpose は v1 の中で値が増えることがある。知らない値は断る
    if (purpose !== "screen" && purpose !== "print" && purpose !== "export") {
      throw new Error(`unsupported purpose: ${String(purpose)}`);
    }
    return {
      rows, // この 1 ページ分の行
      total, // 全体の行数（必須）
    };
  },
};
```

- `page` は 0 始まり
- 500 までのどの `pageSize` にも応える。多くの場合は 100 だが、スライドの表は `print.maxRows`（既定 500、上限 500）行を一度に頼む。返った行が `min(pageSize, total − page × pageSize)` より少ないページは失敗する。1 回の上限が 500 より小さい API は、カーソル方式にするか、関数の中で何回か呼んでつなぐ
- `sort` は表示中の列だけに整えられて渡る
- `filters` は、取りにいくデータセットに結びついた、値のある有効なフィルタだけ（無ければ省略）。形は[フィルタ](#フィルタ)
- `purpose` は `"screen"`（画面）・`"print"`（印刷）・`"export"`（CSV の書き出し）。**`"export"` は v0.2 で足された値**で、`never` の検査をする網羅的な `switch` は v0.2 でコンパイルできなくなる。既定の枝を置いて、知らない値は断る。断ったときは resolver の失敗と同じ代替表示になる
- `signal` は並び替えやスクロールで不要になった取得の中断に使う

#### カーソル方式（`cursorResolvers`）

`paging: "cursor"` の `ref` は、`page` の代わりに `cursor`（前の応答の `nextCursor`。最初は無し）を受け取り、`{ rows, nextCursor, total? }` を返す。`nextCursor: null` が終わり。

- 1 回の応答は、10,000 行まで何行でもよい（空でもよい）。`pageSize`（100）は目安で、Renderer が応答を 100 行のページに詰め直す。10,000 行を超えると失敗する。全件を一度に返すなら `paging: "none"` を使う
- 空の応答が 100 回続くと失敗する。空のページが何度も続く API は、関数の中で読み飛ばす
- 読むのは先頭から順。離れた行へ直接飛べるのは `resolvers` だけ。呼び出しは 1 つずつなので、遅い応答は後ろのページも遅らせる
- 1 回の件数が少ないと、最初の表示までに何度も呼ぶ。API が許す最大の件数を使う
- 全行の並べ替えと絞り込みは、API 側の対応（か `paging: "none"`）が要る。並べ替えや絞り込みを変えると、最初から読み直す
- 読んでいる間にデータが変わると、行が重なったり抜けたりする。読み直した応答の行数が前と違い、その後ろも読んでいた場合は、そのページを失敗にする。再試行は先頭から全部を読み直し、表は 1 行目に戻る
- cursor の期限が短い API では、手放したページを読み直せないことがある
- 印刷の `print.maxRows` と CSV の 10,000 行に達したときは、続きがあるかを知るために、上限の先を 1 回以上呼ぶことがある。その呼び出し（空の応答が 100 回続いた場合を含む）だけが失敗したときは、集めた行を残し、ほかにも行があるかもしれない（件数は不明）ものとして扱う。失敗は 1 回通知し、CSV の結果は `truncated: true` になる
- `total` は省略できる。無いときは、読んだ行数に 1 を足した数をスクロールの長さにし、省略の知らせに件数を出さない

#### 全行を返す関数（`rowsResolvers`）

`paging: "none"` の `ref` は、`rowsResolvers[sourceKey]` が全行を一度に返す。

```ts
const rowsResolvers = {
  regions: async ({ signal }) => ({ rows: await listRegions({ signal }) }),
};
```

- 渡るのは `sourceKey`・`signal`・`purpose`（`"screen"` / `"print"`）だけ。呼び出しはデータセットごとに 1 回。関数が無ければ `resolver_missing`（`resolvers` や `cursorResolvers` は使わない）
- 並べ替えと絞り込みは Renderer が行う
- `url` のデータセットを使えるところすべて（表・チャート・`repeat`・考察の数値の照合・CSV）で使える（照合は、ほかのブロックが行を取ってきたときに、描かれている insight だけ。照合のための取得はしない）。呼ぶ時期、失敗と再試行、印刷、[大きさの上限](#大きさの上限limits)も `url` と同じ。CSV は読み込み済みの行を使い、呼び直さない
- 列は文書の `columns` に従う
- `options` を省いたフィルタを、このデータセットだけに結びつけると `filter_binding_invalid`
- `getInitialQueries` の対象外（サーバーで行を持っているなら `inline` で渡す）。`allowedUrls` は当てない
- `paging` が `page` か `cursor` の `ref` は、これまでどおりチャートで使えない

### 整形（`format`）

列・KPI・チャートの系列・比較に置ける。Intl の一部だけを許す: `style`（`decimal` / `percent` / `currency` / `unit`）、`currency`、`unit`、`notation`（`standard` / `compact`）、`signDisplay`、`minimumFractionDigits`、`maximumFractionDigits`（0〜20）、`useGrouping`、`dateStyle`、`timeStyle`（`full` / `long` / `medium` / `short`）。`style: "currency"` は `format.currency` か `meta.currency` が要る。`style: "unit"` は `format.unit` が要る。

### テーマ

`theme="default"` は `--distill-*` の CSS 変数 → 既定値の順に読む。`theme="shadcn"` は `--distill-*` → shadcn の変数（`--background`・`--primary`・`--chart-1` など。v4 の完全な色値が前提）→ 既定値の順。v0.3 から、文書の `theme` で、チャートの系列の色と配色（ライト / ダーク）を指定できる。`theme` は `{ palette?, colorScheme? }`。

- `palette`: プリセット名（[配色プリセット](#配色プリセット)）か、`#rgb` / `#rrggbb` の色を 1〜12 個並べた配列。系列の順に色を当て、系列が色の数より多ければ先頭へ戻る。正しくない `palette` だけが捨てられ（`unknown_value` / `field_dropped`）、`colorScheme` は残る
- `colorScheme`: `"light"` / `"dark"` / `"auto"`。`"auto"` は OS の設定（`prefers-color-scheme`）に従う（画面だけ。印刷は常にライト）

決まる順序:

- 系列の色（画面）: 文書の `theme.palette`（`allowDocumentTheme` が `false` でなく、値が使えるとき）→ `palette` prop → 上の CSS 変数（`--distill-chart-N`、`theme="shadcn"` では続けて `--chart-N`）→ 既定値。`palette` prop が正しくないときは、文書の `theme.palette` が勝つときも `palette_invalid` を出す
- 系列の色（印刷）: `printPalette` prop → 文書の `theme.palette` → `palette` prop → CSS 変数 → 既定値。`printPalette` が無ければ、画面と同じ配色のライトの色を使う
- 配色: 文書の `theme.colorScheme`（同じく `allowDocumentTheme` が `false` でないとき）→ `colorScheme` prop。どちらも無ければ、ホストの `.dark` などで決まる（`data-ds-scheme` は付かない）
- `allowDocumentTheme={false}` にすると、文書の `theme` は無視され、利用者のアプリの設定だけが効く

プリセット名を含め、`palette` を使うと、系列の色はルート要素に直接書かれ（`--ds-series-1` 〜 `--ds-series-12`）、CSS 変数より優先される。

#### 配色プリセット

| 名前 | 色の数 | 色以外の手がかり |
| --- | --- | --- |
| `default` | 8 | なし |
| `colorblind`（v0.7） | 7（Okabe-Ito を基にした色） | 折れ線と散布図の点の形 |
| `grayscale`（v0.7） | 4（灰色） | 点の形、折れ線と面の破線、面・棒・扇形の塗りの模様。waterfall は増加・減少・合計を塗りの模様で分ける |

```tsx
// 画面は色覚に配慮した色、印刷は白黒
<DistillRenderer document={document} palette="colorblind" printPalette="grayscale" />
```

プリセット名は、文書の `theme.palette` にも書ける（`{ "theme": { "palette": "grayscale" } }`）。各プリセットのライトとダークの色は `PALETTE_PRESETS` で参照できる。

### チャートの装飾（`dataLabels` / `legend` / `grid`）

v0.7。チャートの `props` に書く。

```json
{ "chartType": "bar", "x": "month", "series": [{ "field": "sales" }], "dataLabels": true, "legend": "top", "grid": "both" }
```

- `dataLabels`: `true` で、値をグラフに書く。既定は `false`。書式は系列の `format`。幅 14px 未満の棒と、高さ 14px 未満の積み上げの区間（棒・面・折れ線）には書かない。円と donut は扇形の外に書き、外周の弧が 14px 未満の扇形には書かない。狭い画面で点が 12 個を超えるときは書かない。棒・折れ線・面・複合グラフで 1 系列のラベルが入り切らないときは、最初の項目から k 個おきに書く。waterfall・funnel・heatmap は、指定に関係なく値を書く。系列と点の少ないチャート向け（[既知の制約](#既知の制約)の 22）
- `legend`: `"auto"`（既定。狭い画面は下、ほかは上）/ `"top"` / `"bottom"` / `"none"`。`"none"` は凡例を出さず、系列の表示の切り替え（`hiddenSeries`）も効かない。代わりに、チャートの代替テキストに系列の名前（円と donut は扇形の名前）を足す
- `grid`: `"horizontal"` / `"both"` / `"none"`。折れ線・棒・面・waterfall の既定は `"horizontal"`。散布図は省略すると両方向。円・donut・funnel・heatmap では効かない

### 印刷のオプション（`print`）

- `maxRows`: 表ブロックの印刷する最大行数。超えた分は「他 N 件」の注記になる（表以外のブロックでは無視される）。CSV の書き出しの上限とは別
- `breakBefore`: `true` でそのブロックの前で改ページする。トップレベルの section（祖先に section も横並びの stack も無いもの）の 2 つ目以降のうち、全幅の列にあるものは、書かなくても前で改ページする。その section に `false` を書くと、この既定の改ページが止まる
- `keepTogether`: `true` でそのブロックを 1 ページの中に収める。1 ページより高いときは切らずにページで分けて描く

## フィルタ

文書の `filters` に書いた絞り込みは、dashboard モードの画面ではブロックの上のフィルタバーになる。report モードと印刷では、バーの代わりに、かかっているフィルタの一覧が先頭に出る。

```json
{
  "filters": [
    {
      "id": "region",
      "type": "select",
      "label": "地域",
      "options": ["東京", "大阪"],
      "defaultValue": "東京",
      "bindings": [{ "dataset": "orders", "field": "region" }]
    }
  ]
}
```

| `type` | 値 | 結びつけられる列 | 一致の規則 |
|---|---|---|---|
| `select` | 文字列 | string / number | 等しい値 |
| `multi_select` | 文字列の配列 | string / number | どれかに一致 |
| `date_range` | `{ from?, to? }`（`YYYY-MM-DD`。片側だけも可） | date / datetime | 両端を含む。datetime 列は `meta.timezone` での日の境界で比べる |
| `search` | 文字列 | string | 大文字小文字を区別しない部分一致。結びついた列のどれかに一致 |

- フィルタどうしは AND。空の値（`""`・`[]`・`{}`・空白だけの search）は絞り込まない
- 絞り込まれるのは `dataset` を持つブロック（chart・table・custom）。KPI と insight は絞り込まない
- `options` を省くと、結びついた inline のデータセットの値から作る。`ref` や `url`（`paging: "none"` の `ref` を含む）だけに結びついた `select` / `multi_select` は選択肢が要る
- inline・`url`・`paging: "none"` の `ref` は Renderer が絞り込む。`page` と `cursor` の `ref` は resolver に `filters` を渡す
- 値の決まり方: 制御しない場合は、最初の描画で `defaultState.filters` ＞ `filter.defaultValue`。`state.filters` を渡す場合は `state.filters` が正本で、そこに無い id は値なし（`defaultValue` も使わない）。フィルタが制御されるのは `state.filters` を渡したときだけで、`state` だけを渡して `filters` が無い（または `filters: null` の）ときは制御されず、制御しない場合と同じく `defaultState.filters` ＞ `filter.defaultValue` になる。`onStateChange` と `getState()` は検査の後の値を返す
- `state.filters` は URL などから来る信用できない値として検査される。文書に無い id（`filter_state_unknown`）や、type に合わない値・選択肢に無い値・正しくない日付・200 文字を超える search（`filter_state_invalid`）は捨てられ、診断として通知される
- 印刷（`purpose: "print"`）も、検査の後の同じフィルタで絞り込む。かかっているフィルタは印刷の先頭に一覧で出る
- 表の合計行は、そのデータセットにフィルタがかかっている間は隠れる（[表の機能](#表の機能)）

### resolver に渡る `filters`

```ts
type ResolvedFilter = {
  id: string;
  type: "select" | "multi_select" | "date_range" | "search";
  conditions: ResolvedCondition[]; // 1 つの filter の中は OR、filters どうしは AND
};
type ResolvedCondition =
  | { field: string; op: "eq"; value: string | number }
  | { field: string; op: "in"; value: (string | number)[] }
  | { field: string; op: "range"; value: { gte?: string; lt?: string } } // 下端を含み上端を含まない
  | { field: string; op: "contains"; value: string }; // 大文字小文字を区別しない
```

- `value` は string 列なら文字列、number 列なら数値。`range` は date 列でも datetime 列でも `{ gte?, lt? }`。date 列は `YYYY-MM-DD` で、`lt` は選んだ終わりの日の翌日。datetime 列は `meta.timezone` での日の境界を、オフセット付き ISO 8601 の時刻にしたもの
- `op` と `type` は v1 の中で値が増えることがある。分岐には既定の枝を置き、知らない値は断る
- `field` は文書が書いた列のキー。**SQL などに直接埋め込まない**。`sourceKey` ごとの許可リストで実際の列に対応づけ（`sort[].field` も同じ）、値はパラメータで渡す。`contains` を `LIKE` で実装するときは `%`・`_` とエスケープ文字をエスケープする
- `repeat` の `ref` の複製は、`{ id: "repeat:{repeat の id}", type: "select", conditions: [{ field: by, op: "eq", value }] }` を末尾に足して問い合わせる（v0.6）。resolver は通常のフィルタと同じに扱う
- フィルタは認可の境界ではない。何を見せてよいかは resolver が決める（[ADR 0001](../../docs/adr/0001-scope-of-responsibility.md)）

## クロスフィルタ

チャートに `"crossFilter": { "filter": "region", "field": "region" }` を書くと、点や棒を押してその値を文書のフィルタに入れる（v0.5）。`field` は値を取る列で、既定は `x`。`filter` は `select` か `multi_select` のフィルタの id（それ以外や無い id は、スキーマの診断 `cross_filter_invalid`）。

- **操作**: クリック、`Enter`、`Space`、タッチでは同じ点の 2 回目のタップ。矢印キーで点や棒の間を移る。もう一度同じ値を押すと、`select` は値が空に戻り、`multi_select` はその値だけが外れる。`multi_select` は押すたびに値が増える。選んでいない点や棒は薄くなる
- **書き込まない場合**: 値が `null`・欠損・空文字のときは何もしない。フィルタの選択肢に無い値は捨てて `filter_state_invalid` を出す
- **制御するとき**: `state.filters` を渡している場合は、`onStateChange` を呼ぶだけ。ホストが `state` を更新するまで表示は変わらない
- **画面だけ**: `target="print"`・印刷ボタン・Ctrl+P の表示では操作できない。凡例を押すと系列の表示が切り替わるだけで、フィルタには書かない
- **限界**: 幅が 2px ほどの細い棒はタッチで押しにくい（当たりの領域は高さを 8px 以上に広げるが、幅は広げない）。そうなる場合はフィルタバーを使ってもらう。点が密な散布図では、ツールチップの位置が数 px ずれることがある

## `onBlockClick`

チャートの点や棒、表の行、KPI の項目を押したことをホストに知らせる（v0.5）。

| `kind` | 渡る値 |
|---|---|
| `chart_mark` | `row`（その点の行）、`field`（その系列の列） |
| `table_row` | `row`、`index`（表示している順で 0 から） |
| `kpi_item` | `index` |

- `repeat` の複製の中を押したときは、`blockId` が repeat の id になり、`repeat: { index, value }`（1 始まりの何番目の複製か、その `by` の値）が付く（v0.6）
- どれも `blockId`・`blockType` と、元のイベント `native` を持つ。`row` は凍結した素の写し。`kind` は v1 の中で増えることがあるので、分岐には既定の枝を置く
- クロスフィルタのあるチャートでは、フィルタへの書き込みが先で、そのあとに `onBlockClick` を呼ぶ
- 表の行と KPI の項目は、`onBlockClick` を渡したときだけフォーカスできる（`Enter` で呼ぶ。`Space` では呼ばない）。リンク・ボタン・入力欄などの上のクリックや、文字を選択した直後のクリックでは呼ばない。ハンドラの例外は捕まえない
- 印刷用の表示では呼ばない
- 仮想化した表では、`onBlockClick` を渡していないと、フォーカスしていた詳細・カードの開閉ボタンがスクロールで画面の外へ出たときに、フォーカスが失われる

## 繰り返し（`repeat`）

列の値ごとに、同じ形のチャート・テーブル・カスタムブロックを並べる（v0.6）。集計はしない。`by` の値が等しい行に絞って描く。

```json
{
  "id": "by-region",
  "type": "repeat",
  "title": "地域ごとの売上",
  "dataset": "sales",
  "props": {
    "by": "region",
    "columns": 3,
    "template": {
      "id": "trend",
      "type": "chart",
      "props": { "chartType": "line", "x": "month", "series": [{ "field": "sales" }] }
    }
  }
}
```

| `props` | 内容 |
|---|---|
| `by` | 必須。値を分ける列。`datetime` の列は使えない |
| `template` | 必須。`chart` / `table` / `custom` のブロック |
| `values` | 並べる値（1〜100 件）。省くと、データセットの全行（フィルタを掛ける前）の値を、最初に現れた順に重複なしで並べる（`null` は除く） |
| `max` | 描く複製の上限（1〜100。既定 24）。超えた分は「他 {count} 件」を出し、`repeat_truncated` で知らせる |
| `columns` | 横に並べる数（1〜6。既定 3）。画面の幅が中くらいなら 2 まで、狭いと 1。印刷は 3 まで。スライドは指定のまま |

- **見出し**: 各複製の見出しは `by` の値（列の `format` で整える）。repeat の `title` はまとまりの見出し
- **説明**: `template` の `description` は、すべての複製の見出しの下に出る。まとまりの説明は repeat の `description` に書く
- **`template` で使わない指定**: `title`・`when`・`dataset`（repeat の `dataset` を使う）・`visibility`、`layout`（`minHeight` はスライドの高さに使う）、`print`（`maxRows` は複製ごとの行数の上限に使う）。repeat 自身の `transform` は使わず、`transform_invalid` を出す
- **合計と小計**: 複製は `totalRow` と小計を表示しない（合計はデータセット全体の値で、複製の行と合わないため）
- **`paging` が `page` か `cursor` の `ref`**: `values` が必須で、`template` は `table` だけ、`by` は `boolean` の列にできない。複製ごとに resolver へ問い合わせる（[resolver に渡る `filters`](#resolver-に渡る-filters)）
- **`url` と `paging: "none"` の `ref`**: `values` を省くと、行が届くまでは `template` を 1 つ描く（読み込み中・エラーと再試行。CSV のボタンは出ない）
- **描けない指定**: 無い列、型に合わない `values`、上の `ref` の条件に反する指定、使えない種類の `template` は `repeat_invalid` で、repeat を代替表示にする
- **画面と印刷**: 画面は、見える範囲とその前後 1 行ほどの複製だけを描く（`IntersectionObserver` が無い環境ではすべて）。印刷とスライドはすべての複製を描く。複製が多いと、描画の完了が `readyTimeout` に近づくことがある。画面でまだ描いていない `page` と `cursor` の `ref` の複製は、Ctrl+P では行が読み込まれていない旨の表示になる（印刷ボタンか `target="print"` を使う）
- **操作**: 並び順と凡例の表示は複製ごと（`state.repeat`）。`template` のチャートの `crossFilter` は、repeat 全体を選択元にする（同じ repeat の複製は、その値で絞り込まない）。チャートは動かさず（`animate` が false）、画面と印刷の高さは 200px

## 考察の数値の照合（`claims`）

insight の本文に書いた数値を `props.claims` に並べると、データのセルと比べて、合わなければ診断を出す（v0.6）。**本文の文章は読まない**。比べるのは `claims` に書いた値とデータだけで、文章は書き換えない。

`claims` は LLM 向けの `insightSchema` には含まれない。数値を LLM に渡した側（バッチなど）が作って足す。

```ts
const claims = [
  {
    text: "北の 1 月の解約率", // 本文のどの数値かのメモ（比べない）
    dataset: "sales",
    where: { region: "North", month: "2026-01-01" }, // 1〜10 列。ちょうど 1 行に当たること
    field: "churn", // 数値の列
    value: 0.124, // データの生の値（12.4% は 0.124）
    tolerance: 0.0005, // 許す差の絶対値（既定 0）
  },
];
const block = { id: "insight", type: "insight", props: { ...llmOutput, claims } };
```

| 診断 | 出るとき |
|---|---|
| `claim_mismatch` | 値が `tolerance` を超えて違う |
| `claim_row_not_found` | `where` に当たる行が 1 行でない |
| `claim_invalid` | データセットが使えない、`field` が数値の列でない、`where` の列が無い、そのセルに数値が無い |
| `claim_unverifiable` | `paging` が `page` か `cursor` の `ref` のデータセット（照合しない） |

- 厳格モードでは `claim_unverifiable` 以外がエラーになる。`claims` の形が不正なときは、寛容な検証では `claims` 全体を捨てる
- `inline` のデータセットは、`safeParseDocument` が全行（フィルタと `transform` を掛ける前）と比べる
- `url` と `paging: "none"` の `ref` のデータセットは、ほかのブロックが行を取ってきたときに、画面で描かれている insight だけを Renderer が比べる。**照合のために取得はしない**。サーバーやバッチで行を持っているなら `checkClaims(parsed.document, { データセット名: rows })`（[`@8sk-tty/distill-schema`](../schema/README.md)）で比べられる
- `reviewStatus: "edited"` の insight（人が直した文章）は照合しない
- `showClaimWarnings` を `true` にすると、`claim_mismatch` があるブロックの画面に「数値の確認」の印を出す。印刷には出ない

## `when`

ブロックに `"when": [{ "filter": "region", "op": "eq", "value": "東京" }]` を書くと、条件がすべて成り立つ間だけ描く（v0.5、1〜8 個）。`op` は `set`（値がある）・`unset`（値が無い）・`eq`（値が `value`）・`in`（値が `value` の配列のどれか）。条件を書けないもの（無いフィルタなど）は診断 `when_invalid`。

- 隠れているブロックは、画面でも改ページ表示でも印刷でも、section の番号・改ページ・目次の項目・スライドの枚数・resolver の呼び出しを持たない。子がすべて隠れた section は見出しも出ない
- `when` は表示の切り替えで、認可ではない。隠れたブロックの中身も JSON に入っている
- 診断はフィルタの値に追従しない（隠れたブロックの診断も出る）
- 検査に通らず代替表示になるブロックは、`when` を無視して出る
- スライドでは、編集フォームに未保存の下書きがある間、フィルタの操作（クロスフィルタの点の操作も）を止める。ホストが `state` で指定した値の変更は止めない
- スライドでカスタムブロックが受け取る `document.root` には、隠れたブロックが無い

## slots

見出しと、読み込み中・空・エラーの表示を置き換える（v0.5）。

```tsx
import { DistillRenderer, type DistillSlots } from "@8sk-tty/distill";

const slots: DistillSlots = {
  blockError: ({ children, retry }) =>
    retry ? (
      <div>
        <p>データを取得できませんでした</p>
        <button type="button" onClick={retry}>
          もう一度読み込む
        </button>
      </div>
    ) : (
      <div>{children}</div>
    ),
};

export function Report({ document }: { document: unknown }) {
  return <DistillRenderer document={document} slots={slots} />;
}
```

- `blockHeader`（`headingLevel` 付き）・`blockLoading`・`blockEmpty`・`blockError`。どれも、ブロックの `id`・`type`・`title`・`description`・`mode`・`target`・`tier` と、既定の表示の `children` を受け取る
- スロットのコンポーネントは、描画する関数の外で定義する（描画のたびに作ると、そのたびにマウントし直す）。同期の表示だけを返す（`ready` はスロットを待たない）
- `blockHeader` の高さはスライドの枚数の計算に入る。同じ `title` には同じ大きさを返す（ヘッダーが高いと、チャートは描画領域を減らして収める）。スロットのコンポーネントを差し替えると、スライドは組み直す
- `blockError` の `retry` は、`ref` / `url` のデータの取得に失敗したときだけ渡る。保持しておいて後で呼んでもよく、やり直すものが無ければ何もしない。許可されない URL には渡らない。`retry` が渡るときの `children` には既定の「再試行」ボタンが入っているので、自分のボタンを出すなら `children` は描かない
- `blockHeader` は印刷にも当たる。`blockLoading` は印刷では使わない。一覧（サムネイル）では `blockError` を呼ばない
- スロットが例外を投げたら、そのブロックは既定の表示に戻り、`onError`（`kind: "render"`）と診断 `slot_error` を出す

## チャートのアダプター

チャートの描画は差し替えられる。Renderer が何を描くか（列・系列・色・参照線と注釈・扇形・大きさ）を決め、アダプターは描画の領域の中だけを描く。型は 0.6.0 から凍結していて、フィールドは足すだけ。

```tsx
import { useEffect } from "react";
import { DistillRenderer, type ChartAdapter, type ChartAdapterProps } from "@8sk-tty/distill";

function Bars({ x, series, rows, width, height, onSettled }: ChartAdapterProps) {
  // 1 回の描画ごとに別の onSettled が渡る。その描画の終わりに 1 回だけ呼ぶ。
  useEffect(() => onSettled(rows.length === 0 ? "empty" : "success"), [onSettled, rows]);
  const shown = series.filter((s) => !s.hidden);
  const max = Math.max(1, ...rows.flatMap((row) => shown.map((s) => Number(row[s.key] ?? 0))));
  const step = width / Math.max(1, rows.length);
  return (
    <svg width={width} height={height}>
      {rows.map((row, r) => (
        <g key={r} transform={`translate(${r * step}, 0)`}>
          {shown.map((s, i) => {
            const h = (Math.max(0, Number(row[s.key] ?? 0)) / max) * (height - 20);
            const w = (step * 0.8) / shown.length;
            return (
              <rect key={s.key} x={i * w} y={height - 20 - h} width={w} height={h} fill={s.color} />
            );
          })}
          <text y={height - 4} fill="currentColor">
            {x.format(row[x.key] ?? null)}
          </text>
        </g>
      ))}
    </svg>
  );
}

// 描画の外で定義する（描画のたびに作ると、そのたびにマウントし直す）
const bars: ChartAdapter = { name: "my-bars", supports: (type) => type === "bar", component: Bars };

export const Report = ({ document }: { document: unknown }) => (
  <DistillRenderer document={document} chartAdapters={[bars]} />
);
```

- **選び方**: `chartAdapters` を先頭から見て、`supports(chartType)` が true の最初のもの。無ければ `rechartsAdapter`。配列は要素ごとに比べるので、上のように書いても描き直さない。中のアダプターが変わると、代替表示になっていたチャートを描き直し、描画が終わると `onReady` をもう一度呼ぶ（アダプターのオブジェクトは描画の外で定義する）
- **`onSettled`**: 1 回の描画（値の props か書式化の関数が変わるまで）ごとに別の関数が渡る。描画を始めたときの関数を、その描画の終わりに呼ぶ（`"success"` / `"empty"` / `"error"`）。印刷（`target: "print"`）でも必ず呼ぶ。呼ばないと `readyTimeout` の後に `ready_timeout`
- **文字列はすべて信頼できない**: 列のラベル、系列の名前、`format` の結果、`rows` のセル、注釈の文は文書から来る。SVG の `text` や React の子要素として**文字で**描き、`innerHTML` / `dangerouslySetInnerHTML` や、HTML の文字列を返すフォーマッタには渡さない（HTML でツールチップを描くライブラリでは、文字だけの描画を選ぶか、すべてエスケープする）
- **数値**: 表示する数値は、`format` を通したセルの値だけ。軸の目盛りは `x.format` と `formatNumber(value, axisFormat[axis])`
- **色**: `color` をそのまま使う（`var(--ds-series-N)` などの CSS の文字列）。canvas のように CSS 変数を読めない描画では `needsResolvedColor: true` にすると `resolvedColor`（`#rrggbb`）が付き、揃うまで描かれない。直せない色があれば代替表示（`chart_adapter_error`）
- **Renderer が描くもの**: 図の枠、代替テキスト、凡例（隠した系列は `hidden`）、donut の中央の値、注釈の一覧。アダプターは状態を持たず、凡例を描かない
- **参照線と注釈**: `marks` をそのまま描く（`options` から作り直さない）。`marks.numbered` が true なら番号 `n` だけを描く
- **描けないオプション**: `supportsOption(name, chartType)` が false を返すと、診断 `chart_option_unsupported` がブロック・オプション・アダプターごとに 1 回出る（チャートは描く）。省略すると、すべて描けるとみなす。`rechartsAdapter` は heatmap と funnel の `referenceLines` / `annotations` に false を返す。`rechartsAdapter` を包むときは `supportsOption` も引き継ぐ
- **例外**: `component` か `supportsOption` が投げると、そのブロックは代替表示になる。`component` の例外は `onError`（`kind: "render"`）と診断 `chart_adapter_error` を出し、`supportsOption` の例外は `onError`（`kind: "render"`）を出す。`supports` が投げると、その chartType は false とみなし（次のアダプターか `rechartsAdapter` が描く）、文書がその種類を使っていれば診断 `chart_adapter_error` を文書・アダプター・chartType ごとに 1 回出す。`chartAdapters` の、オブジェクトでない要素は無視する
- **大きさと印刷**: 固定の大きさを仮定せず `width` / `height` で描く。`animate` が false（印刷・動きの抑制・repeat の複製）なら動かさない。印刷は SVG で描くことを前提にしている
- `<pattern>` などの id を作るときは `blockId` を含めて一意にする
- **組み込みのグラフの読み込み**: `rechartsAdapter` が描く部分（Recharts を含む）は、組み込みで描くグラフが文書にあるときだけ、最初の描画の直後に別のファイルとして読み込む。`onReady` は読み込みも待つ。全部の種類を自分のアダプターで描くアプリでは読まない。`rechartsAdapter` を `{ ...rechartsAdapter, supports }` のように包んでも同じに扱う
  - 自分の部品の中で `rechartsAdapter.component` を描く場合は、その部品が画面に出てから読み始める。閉じた区画や選んでいないタブの中にしかなければ、`onReady` の後の Ctrl+P でも、読み込まれていない旨の文になることがある
  - 自分の部品の中で描く場合、読み込みの前に Ctrl+P を押すと、読み込まれていない旨の文を描いた時点で `onReady` が 1 回呼ばれることがある。印刷を閉じた後に読み込みが終わると、グラフを描いて（失敗なら代替表示と `onError` を出して）、`onReady` をもう一度呼ぶ
  - `DistillRenderer` の外で `rechartsAdapter.component` を直接描く場合は、読み込めなくても例外は投げず、`onSettled("error")` を呼んで何も描かない

## データ: `initialData` と `url`

### `initialData`（サーバーで先に取った行を渡す）

`getInitialQueries`（[`@8sk-tty/distill-schema`](../schema/README.md)）が、最初の画面で `ref` に出す問い合わせを返す。サーバーで resolver を実行し、`initialData` に `{ query, result }` の組で渡すと、同じ問い合わせはクライアントで呼び直さない（v0.5）。

```ts
import { getInitialQueries } from "@8sk-tty/distill-schema";
import type { InitialData } from "@8sk-tty/distill";

const queries = getInitialQueries(document, { mode: "dashboard", state });
const initialData: InitialData = await Promise.all(
  queries.map(async (query) => ({ query, result: await runQuery(user, query) })),
);
```

- 問い合わせを返すのは `paging: "page"`（既定）の `ref` だけ。`cursor` と `none` には返さない
- `ref` の `repeat` は、複製ごとに 1 件の問い合わせになる（v0.6。`state.repeat` の並び順を使う）
- **サーバーの resolver も、誰に何を見せるかを必ず判定する**。行は HTML に埋め込まれてブラウザに届く
- 最初の画面は広い画面とみなす。狭い画面で出ないブロックの分も取りに行くことになり、使わなかった組は `initial_data_unused`（開発時だけ）になる
- Renderer に `limits` を渡すなら、`getInitialQueries` にも同じ `limits` を渡す（使えるフィルタの判定が揃う。v0.9）
- 500 行を超える問い合わせは、最初のページだけを返す。残りはクライアントが取りに行く
- `state.filters` を制御する Renderer は、`defaultValue` を持つフィルタを省くと値なしになる。`getInitialQueries` は省いた id に `defaultValue` を使うので、問い合わせが合わないことがある。外したフィルタは、空の値（`""`・`[]`・`{}`）を明示して渡す
- `ref` の number 列と url の string 列の両方に結びついた `select` は、値を文字列として比べる

### `url` データセット

```json
{ "type": "url", "url": "https://api.example.com/reports/sales.json", "format": "json", "columns": [{ "key": "region", "label": "地域", "type": "string" }] }
```

ライブラリは `fetch` しない（[ADR 0001](../../docs/adr/0001-scope-of-responsibility.md)）。取得するのはホストの `urlHandler` で、許可するのは `allowedUrls` に一致する URL だけ（v0.5）。

```tsx
import { DistillRenderer, type UrlRequest, type UrlResult } from "@8sk-tty/distill";

// token と parseCsv はアプリ側で用意する
async function urlHandler({ url, format, signal }: UrlRequest): Promise<UrlResult> {
  // 認証情報を付ける先と、リダイレクトを追うかは、ここでホストが決める
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}` },
    redirect: "error",
    signal,
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const rows = format === "json" ? await response.json() : parseCsv(await response.text());
  return { rows };
}

const allowedUrls = ["https://api.example.com/reports/"];

export function Report({ document }: { document: unknown }) {
  return <DistillRenderer document={document} urlHandler={urlHandler} allowedUrls={allowedUrls} />;
}
```

- **`allowedUrls`**: 既定は `[]`（すべて拒否）。文書の `url` は信用しない。解析した URL のスキーム・ホスト・ポートが接頭辞と完全に一致し、パスが一致する必要がある（接頭辞が `/` で終われば前方一致、そうでなければ完全一致）。**origin だけの要素（`https://api.example.com`）は、そのホストのすべてのパスを許す**。`http:` は接頭辞に `http:` を書いたときだけ
- 次の接頭辞は無視し、開発時に警告を 1 回出す: ユーザー情報・`?`・`#`・`.` か `..` の区切り（`%2e` も）を含むもの、解析できないもの
- 次の URL は拒否する（`url_not_allowed`）: `http(s)` 以外、ユーザー情報を含む、ホスト名の末尾が `.`、ホスト名に英数字・`_`・`.`・`-`・IPv6 の角括弧以外の文字がある、**パスに `%2f` / `%5c` を含む、パスに `|` / `%7c` を含む**（解析がブラウザごとに違う形）
- `urlHandler` が渡す URL は正規化した `href`。`urlHandler` が無いと `url_handler_missing`。どちらもそのデータセットを参照するブロックは代替表示
- 呼ぶのはデータセットごとに 1 回で、同じデータセットのブロックは結果を分け合う。`purpose` は `"screen"` か `"print"`（印刷を最初に描くとき）。印刷と CSV の書き出しは取り直さず、同じ結果を使う。一度も読み込んでいない `url` の書き出しは失敗する
- 返した行は inline と同じに扱う（型の検査、画面でのフィルタと並び替え、CSV。大きさの上限も同じ）
- 取得に失敗したチャートと表には画面で「再試行」が出る（印刷とサムネイルには出ない。拒否された URL には出ない）。まだ読み込めていない `url` は、印刷に「読み込まれていない」の注記が出る。スライドの一覧のサムネイルは取得を始めない

## CSV の書き出し

`<DistillRenderer csvExport />` のときだけ、表の上に書き出しのボタンが出る（既定は出ない）。文書の表の `props.csv: false` はその表だけ止める。文書だけで書き出しを有効にすることはできない。ボタンは画面だけで、印刷には出ない。

- **inline のデータセット**: 使っている行をすべて書き出す。書き出しだけの上限は無い。[大きさの上限](#大きさの上限limits)で切った行は、画面と同じく含まない（ファイルに注記は入らない）
- **`url` と `paging: "none"` の `ref` のデータセット**: 画面が読み込んだ行を書き出す（inline と同じ扱い。取り直さない）。読み込んでいなければ書き出しは失敗する
- **`paging` が `page` か `cursor` の `ref` のデータセット**: `resolvers`（`cursor` なら `cursorResolvers`）を `purpose: "export"` で呼び、先頭から 1 つずつ順に取る（並行しない）。上限は 10,000 行（印刷の `print.maxRows` とは別）。上限で切ったときは画面に知らせる。resolver が失敗したとき、中断したとき（`signal` の abort、表が画面から消えたとき）はファイルを作らない。resolver の失敗の原因は `kind: "resolver"` で `onError` に届く。行を集めた後にファイルの組み立てや保存（ダウンロードの開始）が失敗したとき（例: sandbox 付きの iframe がダウンロードを止める）、行をそもそも頼めなかったとき（例: データセットに出せる行が無い）も、表は残り、画面には「失敗した」と出て、原因は `kind: "export"` で `onError` に届く（`blockId` は表のブロック。`kind: "render"` はブロックの描画の失敗だけ）。inline の表も同じ: ファイルの組み立てや保存が失敗したら、表は残り、画面には「失敗した」と出て（`onError` を渡していなくても出る。並べ替え・絞り込み・データが変わると消え、続けて失敗したらもう一度読み上げられる）、原因は `kind: "export"` で届く
- **中身**: 表示している列を、今の並び順とフィルタで書き出す。値は整形しない（日付は ISO、数値はそのまま、欠損と列の型に合わない値は空）。合計行は含めない。UTF-8（BOM 付き）、CRLF、RFC 4180 のクォート。ファイル名はブロックの `title`（無ければ `id`）＋ `.csv`
- **数式の無効化**: 見出しとセルのどちらも、`=` `+` `-` `@`（全角・小字形を含む）、`−`（U+2212）、タブ・CR・LF のどれかで始まる文字列には、先頭に `'` を足す（数値には足さない）。空白や見えない文字の後にこれらの記号が続く文字列も同じ。どの列でも、値の途中の `;`・タブ・改行の後に記号が続くところには `'` を 1 つ足す（区切りが続くときは最後の区切りの直後。`;` やタブで列を分ける表計算ソフトで、そこから新しいセルが始まるため）

### resolver を書く人へ

- **認可の判断は開発者のもの**: `purpose` を見ない resolver は、書き出しに画面と同じデータを返す。`csvExport` を有効にすることは、その表のデータを全ページ書き出させてよいという判断になる。書き出しを記録・禁止したい resolver は `purpose === "export"` を見る
- **ページの取り方**（ここから 2 つは `resolvers`）: `pageSize` は Renderer が決め、約束しない（どの `pageSize` にも応える）。`pageSize` より多い行を返したページは先頭の `pageSize` 行に切る。集めた行が `min(total, 10,000)` に達したら止める
- **行が足りないと失敗**: どのページも（最後のページを含む）、返った行が `min(pageSize, total − それまでに集めた行数, 10,000 − それまでに集めた行数)` より少ないと、書き出しは失敗してファイルを作らない。終わる前に空のページを返した場合も同じ。書き出し中に `total` が減ったら、新しい `total` で同じ規則を当てる
- **書き出し中のデータの変化**: ページ番号で取るので、書き出し中にデータが変わると、行が重なったり抜けたりする

## 表の機能

`table` の `props`:

| フィールド | 内容 |
|---|---|
| `totalRow` | `{ label?, values }`。合計行。`label` の既定は「合計」（`en` は `Total`）。`values` は列のキー → 値（文字列・数値・`null`） |
| `frozenColumns` | 左から固定する列の数（0 以上の整数、既定 0） |
| `mobile` | `"scroll"`（既定）または `"cards"`。`"cards"` は狭い画面で行をカードで並べる |
| `csv` | `false` でこの表だけ CSV の書き出しを止める（既定 `true`。`csvExport` が有効なときだけ意味を持つ） |

- **合計行**: 文書に書いた値をそのまま出す（ライブラリは合計しない）。`label` は表示している最初の列に出る（`values` にその列のキーがあっても使わない）。値には列の `format` が当たり、列の型に合わない値は欠損として出る。そのデータセットにフィルタがかかっている間は隠れる（書いた合計と行が合わなくなるため）。CSV には含まれない。印刷で `maxRows` により行を打ち切っても出る
- **固定列**: 表示している列の数より 1 少ない数までに丸められる（少なくとも 1 列は動く）。**狭い画面（narrow）では `frozenColumns` を無視する**（固定列が画面より広いと、ほかの列に届かないため）
- **カード表示**: `mobile: "cards"` は狭い画面の画面表示だけが対象。カード一覧の高さが 8,000,000 px を超える（ブラウザが 1 つの要素に許す高さを超えて、末尾のカードに届かなくなる）行数・列数のときは、`"cards"` でも行の表示にする。行の数が分かるまで（最初の読み込み中）も行の表示

### 「…」で省略した文字

表とカードの文字は、列に収まらないと 1 行のまま「…」で省略する。全文は次の形で読める。

| 場所 | 全文の出し方 |
|---|---|
| 画面（マウス） | セルに重ねると `title` で出る |
| 画面（タッチ・ペン） | 省略されたセル・見出し・グループ行・合計行・カードの見出しと項目を押すと、小さな箱に全文が出る。もう一度押す、外を押す、Esc、スクロール、その行が描かれなくなる、のどれかで閉じる |
| A4 の印刷（report と dashboard の 3 経路） | 文字の列・見出し・グループ行・合計行は折り返して全文を出す。列の見出しは 6 行までで、超える分は「…」（`title` が付く。見出しが高すぎると、次のページで繰り返されなくなるため）。数値の列は 1 行のまま（合計行などの数値も同じ）。文字の列に余白を除いて 56px（14px の全角 4 文字）の幅がとれない表は、全体を 1 行と「…」のままにする（`title` も付く）。表の全幅を使うグループ見出しだけは折り返す |
| スライド（画面と印刷） | 1 行と「…」のまま（1 枚に収まる行数を変えないため） |

箱が開くのは、押した時点で実際に省略されている文字だけ。並べ替えや開閉のボタン、リンクを押したときは、それぞれの動きをする。

### 並べ替えできない列（`sortable: false`）

列に `sortable: false` を指定すると、見出しのボタンと、カード表示の並べ替えの選択肢を出さない（どの種類のデータセットでも使える）。

- `state.sort`・`defaultSort`・`groupBy` は効く。そのため resolver には、そこから来る並び順が渡る（見出しを押して渡ることはない）
- 実際にその列で並んでいるときは、矢印・`aria-sort`・カード表示の選択中の値が出る。並べ替えられる列が 1 つも無い表では、カード表示も今の並び順を示すだけで、「指定なし」は選べない
- `defaultSort` がこの列にあると、ほかの列で並べ替えた読み手は、画面からは既定の順に戻せない

## stack と section

- `stack`: 子を縦（既定）または横に並べる。横は子を等分の幅で 1 行に並べ（折り返さない）、狭い画面では縦に並ぶ。子の `colSpan` は無視する
- `section`: `title` を見出しにしたまとまり。`collapsible: true`（v0.3）で、見出しのボタンで開閉できる。`title` が無い section は開閉の対象にならず、常に開く。`defaultOpen`（既定 `true`）が初期状態で、`state.openSections` が優先する。同じ `accordionGroup` の `collapsible` な section は、同時に 1 つだけ開く（`defaultOpen` が複数なら、文書の順で最初の 1 つ）。ただし、開いた section の内側へ入れ子になった同じ群の section は、親と同時に開ける（開いた連鎖に沿った section だけ）。印刷では全部開き、ボタンも出ない。`numbered`（既定 `true`）のとき、section だけを数えて `1`、`1.1`、`1.1.1` と番号を振る。LLM に書かせる `title` には番号を書かせない（番号が重なる）。見出しは h2 から始まり、入れ子ごとに 1 段下がって h6 で止まる。`title` の無い section と `numbered: false` の section は番号を持たず、数えない
- 何も描画しないブロック（そのモードの `visibility` で除かれたもの、描画する子が無いコンテナなど）は、枠も番号も取らない
- `root` には置けない（`grid` か `switch` だけ）。入れ子の深さは 32 まで
- `page_break`: dashboard の画面では何も描画しない。report の画面では破線を出し、印刷ではその位置で改ページする（dashboard モードの印刷でも）。横並びの `stack` の下では、画面でも何も描画しない（印刷では行の前の 1 つの改ページになる。下の「印刷の規則」を参照）。縦並びの `stack` や `grid` の子が `page_break` だけ（入れ子の中も含めて）のときも、その入れ物は画面で何も描画せず、report の破線も出さない。印刷での改ページは残る

## 表紙とページ番号

文書の `report` で、印刷にだけ効く。どちらも既定は `false`（v0.1 の文書は今までどおり印刷される）。

- `report.cover: true`: 印刷の先頭に表紙を付ける。`meta.title` を見出しにして、`period`・`author`・`generatedAt`・`confidentiality` のうち書いてあるものを並べる（`subtitle` は出ない）。表紙の後は必ず改ページする
- `report.pageNumbers: true`: 印刷の各ページの右下に `n / N` を出す。総ページ数は表紙を含めて数え、表紙には番号を出さない。`meta.confidentiality` があれば左下にも出る
- 表紙とページ番号は、印刷ボタンと `target="print"` の経路だけに出る。Ctrl+P では出ない（[印刷](#印刷)）。ページの余白に文字を出せないブラウザでは、ページ番号は出ない（[既知の制約](#既知の制約)）

## `minRenderer`

v0.2 の機能（`stack`・`section`・`page_break`・`report`・フィルタ・表の追加フィールドなど）を使う文書には、`"minRenderer": "0.2.0"` を書くことを勧める（必須ではない）。書いておくと、`minRenderer` を判定する古い Renderer が開いたときに「Distill 0.2 以上が必要」の案内が出る（描けるものは描く）。書かないと、0.1 の Renderer では `section` が中身ごと 1 つの代替表示になり、`page_break` は未知のブロックとして見える。CLI（[`@8sk-tty/distill-cli`](../cli/README.md)）は、文書が使う機能を調べ、`minRenderer` が無いか低い文書に、書くべき版を勧める（v0.2 から後のすべての版の機能が対象）。

v0.3 の機能（`callout`・`image`・`divider`、チャートの `pie` / 複合 / 二軸 / 参照線 / 注釈、テーブルの `groupBy` / 条件付き書式 / 行の展開、折りたたみの `section`、`transform`、`ref` の `paging: "cursor"`、insight の `format` / `refs`、文書の `theme` など）を使う文書には、`"minRenderer": "0.3.0"` を書くことを勧める。0.2 の Renderer が開くと「Distill 0.3 以上が必要」の案内が出る（判定する Renderer の場合）。書かないと、0.2 の Renderer では新しいブロック種別が代替表示になる。

v0.4 の機能（`mode="slides"` 向けの `layout.slides.template` と section の `notes`、`report.toc`、チャートの `scatter` / `heatmap` / `funnel` / `waterfall`、テーブルの `sparklines` など）を使う文書には、`"minRenderer": "0.4.0"` を書くことを勧める。

v0.5 の機能（チャートの `crossFilter`、ブロックの `when`、`url` のデータセット）を使う文書には、`"minRenderer": "0.5.0"` を書くことを勧める。0.4 の Renderer は `crossFilter` と `when` を無視して描き、`url` を参照するブロックは代替表示にする。

v0.6 の機能（`repeat` ブロック、insight の `claims`）を使う文書には、`"minRenderer": "0.6.0"` を書くことを勧める。0.5 の Renderer は `repeat` を代替表示にし、`claims` は無視する。

v0.7 の機能（配色プリセット `colorblind` / `grayscale`、チャートの `dataLabels` / `legend` / `grid`）を使う文書には、`"minRenderer": "0.7.0"` を書くことを勧める。0.6 の Renderer は、知らないプリセット名を捨てて既定の配色で描き、`dataLabels` / `legend` / `grid` は無視する。

v0.8 の機能（ブロックの `emptyMessage`）を使う文書には、`"minRenderer": "0.8.0"` を書くことを勧める。0.7 の Renderer は `emptyMessage` を無視して既定の文言を出す。

rc.2 の機能（`paging: "none"`、列の `sortable`）を使う文書には、`"minRenderer": "1.0.0-rc.2"` を書くことを勧める（`1.0.0` もこの指定を満たす）。

## スライド

`mode="slides"` は、同じ文書を 16:9（1280×720）のスライドとして描く（v0.4）。

- **分け方**: トップレベルの section ごとに新しい 1 枚を始める。1 枚に収まらない中身は次の 1 枚へ送り、タイトルに「続き 2/3」のように出す。ブロックの途中で分けるのは表（行で分ける）と `repeat`（複製の行の区切りで分ける）。`repeat` の中の表は次の 1 枚へ分けず、1 枚に入る行だけを描いて、省いた件数を「他 {count} 件」で示す。入る行数は `repeat` を置いた場所ごとに、その場所に実際にある高さから決める。同じ行に複数の `repeat` があるときは、同じ行数で切ってから、空きのある `repeat` の行を書いた順に増やす（1 つの `repeat` の複製はどれも同じ上限）。グループ分けした表は、グループの見出しで終わらせない。`repeat` の中の表が最少の行数でも入らないときは、最少の行数で描く。`page_break` は次の 1 枚へ送る
- **横並びが 1 枚に入らないとき**: 並んだブロックを 1 つずつ別の行にして組み直す（`1.0.0-rc.2`）。今の幅で入るブロックは幅を変えず、入らないブロックは全幅にする（全幅にするとかえって多く切れるものは、今の幅のまま）。中に積んだ表は、通常の表と同じように複数枚に分ける。横並びの `stack` と、`switch` で選ばれた入れ物も同じ。組み直すと枚数が増えることがある。`hero` と `two-column` のテンプレートで切れる行が出る section は、テンプレートをやめて通常の並びで描き、`slide_template_ignored` を出す
- **それでも入らないとき**: 1 つで 1 枚より高いブロック（長い文章など）と、最少の行数でも入らない `repeat` の複製は、はみ出した分を 1 枚の端で切り取り、`slide_block_overflow` を出す。その 1 枚の下の帯、ページ番号の手前に「このスライドに入りきらない内容があります」の印を出す。`repeat` の表の行を省いただけのときも `slide_block_overflow` は出るが、印は出ない（省いた件数の行がある）。印は画面・発表中・印刷のどれでも出る（発表中は、操作のバーが出ている間だけ印に重なることがある）。長い文章は、複数のブロックに分けて渡す
- **操作**: ツールバー、キー（→ / PageDown / Space で次、← / PageUp / Shift+Space で前、Home / End、F で発表、G で一覧、N でノート、Esc）、左右のスワイプ。キーは、フォーカスが Renderer の中にあるか発表中のときだけ効く
- **発表**: ツールバーか `startPresenting()` で始める。全画面にできないブラウザでは、ページの表示領域いっぱいに出す。`startPresenting()` はクリックなどの操作の中で呼ぶ（ブラウザが全画面にする条件）
- **編集との関係**: 編集フォームに未保存の下書きがある間は、移動（一覧で別の 1 枚を選ぶ操作を含む）・発表の開始・ノートを閉じる操作・switch の切り替え・フィルタの変更（v0.5）を止め、入力欄にフォーカスを戻す。`ref` の `startPresenting()` と `goToSlide()` も同じ。`state.slide` で指定した移動は止めない
- **印刷**: 印刷ボタン・`target="print"`・Ctrl+P のどれでも、1 枚が 16:9 の 1 ページになる。A4 のレポートを印刷するときは、`mode="report"` で描く。フィルタがかかっているときは、その一覧だけのページが先頭に 1 枚入る

## 改ページ表示

`mode="report"` で `pagePreview` を渡すと、印刷したときの A4 のページの切れ目を画面に出す（v0.4）。表示中は、フィルタの帯とツールバーを隠す。切れ目は見積もりで、実際の印刷とずれることがある（[既知の制約](#既知の制約)の 17）。

## 印刷

3 通りで印刷できる。A4 のレイアウトの規則（改ページ・見出し・分割）は 3 経路で同じ。違うのは、描画するモードと、表紙・ページ番号・余白の文字が出るかどうか。

| 経路 | 描画するモード | 表紙・ページ番号・余白の文字 |
|---|---|---|
| 印刷ボタン | report（`mode="slides"` のときは slides） | 出る |
| `target="print"` | `DistillRenderer` の `mode` | 出る |
| Ctrl+P | `DistillRenderer` の `mode` | 出ない |

スライドの印刷では、どの経路でも表紙・ページ番号・余白の文字は出ない。代わりに、1 枚ごとの番号「n / N」が出る。

`visibility` は、その経路のモードで判定される。そのため `mode="dashboard"` の Renderer で `visibility` を使う文書は、印刷ボタンとほかの 2 経路とで、印刷されるブロックが違うことがある（そこから決まる section の番号や既定の改ページの数も変わる）。

1. **印刷ボタン**: `useDistillPrint` で、ボタンから `print()` を呼ぶ。ホストの画面は印刷中だけ隠れ、Distill の無いページの印刷には影響しない

   ```tsx
   import { useRef } from "react";
   import { DistillRenderer, useDistillPrint, type DistillHandle } from "@8sk-tty/distill";

   export function ReportWithButton({ document }: { document: unknown }) {
     const ref = useRef<DistillHandle>(null);
     const { print, status } = useDistillPrint(ref);
     return (
       <>
         <button type="button" disabled={status !== "idle"} onClick={() => void print()}>
           印刷
         </button>
         <DistillRenderer ref={ref} document={document} mode="report" />
       </>
     );
   }
   ```

2. **`target="print"`**: 印刷用の木をそのまま画面に出す。サーバー側で Playwright などの `page.pdf()` に渡す用途（`data-distill-ready="true"` を待ち、`data-distill-errors` が `0` であることを確かめてから PDF にする）
3. **Ctrl+P（ブラウザ標準の印刷）**: ホストの画面は隠さず、Distill の部分だけが `beforeprint` で印刷向けに描き直され、`afterprint` で元に戻る。ホストのページも一緒に印刷されて総ページ数が合わなくなるため、表紙とページ番号は出さない

印刷の規則:

- フィルタがかかっているときは、印刷の先頭に、かかっているフィルタの一覧が出る。印刷ボタンと `target="print"` では、`page` と `cursor` の `ref` のデータセットを `purpose: "print"` で、画面と同じフィルタをかけて取り直す。Ctrl+P では resolver を呼び直さない。印刷されるのは、画面に読み込み済みの `page` と `cursor` の `ref` の行（先頭から切れ目なく続く分、`print.maxRows` まで）だけで、スクロールしていない分は含まれない
- トップレベルの section は、2 つ目以降のうち全幅の列にあるものが前で改ページする（`print.breakBefore` で変えられる）。入れ子の section は改ページせず流し込む
- 見出しと、表・チャート・markdown・insight・KPI グリッドのタイトル（説明があれば説明も）を、ページの末尾に取り残さない（タイトルと説明は下のブロックと同じページに送る）。半分幅 2 つの組がページの境目にかかったら、組ごと次のページへ送る。続けて並んだ改ページは 1 つにまとめる
- **横並びの `stack` の下の改ページ**: 横並びの `stack` の下にある `page_break`（`print.breakBefore: true` も同じ。深さは問わない）は、その位置では改ページせず、最も外側の横並びの `stack` の前の 1 つの改ページになる。行の中にも後にも改ページは入らない。行の末尾に `page_break` を置くと、その行が次のページへ移るだけで、行の後ろのブロックは移らない
- **検証した規模**:
  - 1 つのトップレベル section に、入れ物（`grid` / `section`）・`page_break`・空の section を除いたブロック 16（markdown 6・チャート 5・表 3・KPI 1・insight 1。入れ子の section の中の 4 つを含む）を置き、印刷で 3 ページ以上になるサンプル（`samples/clean/section-print-many.json`。1 ページより高い表と、半分幅 2 つの組、入れ子の section、空の section を含む）を、`target="print"`、`useDistillPrint` の印刷ボタン、Ctrl+P（`page.pdf()`。ホスト側に A4・余白 12mm の `@page` を宣言）の 3 経路で確かめている（`e2e/tests/pages.spec.ts`）。確かめたのは次の点: 3 ページ以上で空白のページがないこと、見出しの下に、次のブロックの題だけでなく本文の行が同じページにあること（ページの末尾に取り残されないこと）、48 行の表が 2 ページ以上にまたがって全行が 1 回ずつ出て、行のあるページごとに最初の行の直前に見出し行が出ること、22 段落の markdown が 2 ページ以上にまたがって 1 回ずつ出ること、半分幅 2 つが同じページの同じ行に並ぶこと、空の section の題が出ないこと、ページごとの文字が 3 経路で同じこと（チャートの中身を除く）。さらに `target="print"` の経路で、先頭に 0〜24 行の文字を足して組と見出しがページの境目に来る位置を動かし、どの位置でも組が分かれず見出しが取り残されないことを確かめている。入れ子の section の見出しは、このサンプルでは直前のブロックの末尾と同じページの途中に置かれる（3 経路で確認）。ただし、見出しと入れ子の先頭が直前のブロックの下に収まらなければ、見出しは次のページへ移る（上の位置を動かす確認でこれが起きる）
  - 1 つの文書に section 7 つ・ブロック 30（入れ物と `page_break` を含み、チャート 4・表 3 もある）を置くサンプル（`samples/clean/section-print-long.json`）は、空白のページが出ないこと、見出しがページの末尾に残らないことを `target="print"` の経路だけで確かめている。ほかの 2 経路での確認は取っていない
  - これより大きい文書の確認は別に取っていない。Ctrl+P の確認は、ホストが A4・余白 12mm の `@page` を持つ場合のものだけ。用紙や余白が違えば、ページの切れ目の位置は変わる

## 大きさの上限（`limits`）

大きすぎる文書でブラウザやサーバーが止まらないように、v0.9 から上限がある。超えた分は切るか代替表示にし、文書全体は失敗させない。読む人には「先頭の 100,000 件だけを表示しています」のような知らせを、画面と印刷の両方に出す。

```tsx
<DistillRenderer document={document} limits={{ maxRowsPerDataset: 20_000 }} />
```

| 上限 | 既定 | 数えるもの | 超えたとき | 診断のコード |
|---|---|---|---|---|
| `maxDepth` | 32（最大） | ブロックの入れ子の深さ | そのブロックを代替表示 | `value_too_deep`（32 を超えるときは `block_invalid`） |
| `maxBlocks` | 2,000 | 文書のブロック | 後ろのブロックを捨てる | `blocks_limit_exceeded` |
| `maxRowsPerDataset` | 100,000 | `inline` と `url` の行 | 先頭から上限までを使う | `dataset_rows_truncated` |
| `maxColumnsPerDataset` | 500 | 列 | 先頭から上限までを使う | `dataset_columns_truncated` |
| `maxCellsPerDataset` | 2,000,000 | 行 × 列 | 収まるところまで行を減らす | `dataset_rows_truncated` |
| `maxStringLength` | 100,000 | 1 つの文字列の文字数（画像の `src` など、項目ごとに上限が決まっているものは除く） | セルは空に、ブロックの項目は無かったことにする（必須の項目ならブロックを代替表示） | `string_too_long` |
| `maxFilters` | 50 | フィルタ | 後ろのフィルタを捨てる | `filters_limit_exceeded` |
| `maxOptionsPerFilter` | 1,000 | 1 つのフィルタの選択肢（データから作るものも含む） | そのフィルタを使えなくする | `filter_options_limit_exceeded` |
| `maxRepeatInstances` | 100（最大） | `repeat` の複製（文書の `max` を省くと 24 のまま） | 上限を 100 より下げたとき、`max` をそこまで下げる。文書の `max` が 100 を超えるときは代替表示 | `repeat_limit_exceeded`（100 を超えるときは `block_invalid`） |
| `maxClaimsPerInsight` | 50（最大） | 1 つの考察の `claims` | 上限を 50 より下げたとき、先頭から上限までを照合する。50 を超えて書くと、その `claims` は全部使わない | `claims_limit_exceeded`（50 を超えるときは `field_dropped`） |
| `maxInsightItems` | 100 | 1 つの考察の `highlights` と `concerns`（それぞれ） | 先頭から上限までを描き、「他 N 件」と示す。文書には全部残る | `insight_items_limit_exceeded` |
| `maxCharts` | 300 | チャート（`repeat` の中は複製の数だけ数える） | 後ろのチャートを代替表示 | `charts_limit_exceeded` |
| `maxPointsPerChart` | 10,000 | フィルタの後の行 × 系列 | グラフの代わりに知らせを出す。絞り込みで減れば描く | `chart_points_limit_exceeded` |
| `maxTotalReplicas` | 2,000 | 文書のすべての `repeat` が作る複製の合計 | 残りの数まで `max` を下げる。残りが無ければ `repeat` を代替表示 | `replicas_limit_exceeded` |
| `maxTableCells` | 125,000 | 文書のすべての表が描きうるセルの合計（画面は 1 つの表につき先頭 200 行まで、印刷は `print.maxRows` まで） | 印刷する行を減らす。画面の分も入らない表は代替表示 | `table_cells_limit_exceeded` |
| `maxMarkdownTableCells` | 100,000 | markdown の文章（markdown・callout・insight）が描く表のセルの合計（見出しの行を含む）。参照リンクが繰り返すアドレスは、100 文字を 1 セルと数える。insight の `highlights`・`concerns` の中の表は文字だけで表示するが、同じように数える | 超えるブロックを代替表示。後ろの、残りに収まるブロックは描く | `markdown_cells_limit_exceeded` |
| `maxSeriesPerChart` | 500 | 1 つのチャートの系列 | そのチャートを代替表示 | `chart_series_limit_exceeded` |
| `maxSlides` | 1,000 | スライド（画面と印刷で同じ） | 先頭から上限までを出し、知らせを付ける | `slides_limit_exceeded` |

- `safeParseDocument(document, { limits })` と `getInitialQueries(document, { limits })` にも同じ形で渡せる。解析で切ったものは `ParsedDocument.truncated` で分かる（描くときに切る `maxInsightItems` は、診断だけ）
- 上限の診断は、寛容な解析では警告、`strict: true` ではエラー。v0.8 まで厳格モードで通っていた大きな文書が、エラーになることがある
- 上限より小さい **推奨の大きさ** もある。文書の合計で、グラフ 30・グラフの点 5,000・画面に出す表のセル 20,000（markdown の表も含む）・ブロック 500・JSON の中のデータのセル 1,000,000。超えると警告（`charts_over_recommended`・`chart_points_over_recommended`・`table_cells_over_recommended`・`blocks_over_recommended`・`data_cells_over_recommended`）を `onError` に渡し、文書はそのまま描く。画面には何も出さない。`strict: true` でも警告のまま。`limits` では変えられない。この範囲で使えるように作っていて、超えた文書の速さは約束しない
- 正の整数でない値と、「最大」を超える値は無視して既定を使い、開発時に警告する
- 既定より大きくすると、描画が遅くなり、ブラウザが止まることがある。canvas で描くアダプターなら `maxPointsPerChart` を上げてよい
- 複製・表のセル・markdown の表のセル・スライドは文書全体の合計にも上限がある。それでも、300 個のチャートがすべて 10,000 点、のような組み合わせの速さは保証しない
- `paging` が `page` か `cursor` の `ref` のデータセットは 1 ページずつ取るので、行の上限は当てない。`paging: "none"` の行には、`url` と同じ上限を当てる
- 条件（`when`・`transform.filter`・フィルタの既定値）の中の文字列が長すぎると、その条件をまとめて外す。`when` なら常に表示になる
- フィルタや条件を捨てると、絞り込む前のデータが出る。見せてはいけない行を隠す目的でフィルタを使わない（[安全](#安全)）
- `limits` で変えられない保護もある: 20,000 文字を超える markdown と、解析や表示が重くなりすぎる markdown（入れ子が 100 段を超える、1 行の先頭にリストや引用の印が 100 個を超えて続く、表のセルが 10,000 個を超える、強調やリンクの記号が多すぎて読み取りに時間がかかるなど）は、装飾なしの文字として全文を出す（`markdown_too_complex`）。同じブロック・データセット・フィルタの同じ診断は 100 件までで、残りは `diagnostics_truncated` にまとめる
- 次のチャートは、登場の動きを付けない
  - 点（行数 × 系列の数。円とドーナツは行数）が 1,000 を超えるチャート
  - チャートが 20 個を超えるか、チャートの点の合計が 1,500 を超える文書のチャート。`url` と、全部の行を返す `ref` のチャートは、文書の中の点の残り（1,500 まで）をそのチャートの数で割った点数まで動きを付ける。文書の合計の条件は、読む人のフィルタで点が減っても変わらない。1,000 点の条件は、JSON の中のデータを使うチャートではフィルタの後の点で決まる

## 安全

文書は AI やバッチが書いた信用できない入力として扱う。どの項目も攻撃用のデータでテストしている。

| 分野 | ライブラリの動き |
|---|---|
| 文章（markdown・考察・コールアウト・ノート・セル・グラフの文字） | 文字として出す。HTML としては描画しない |
| markdown のリンク | `javascript:`・`data:`・`vbscript:`・`//` で始まる形などはリンクにしない |
| 画像 | png / jpeg / webp / gif の data URI と、`imageOrigins` に一致する `https:` だけ |
| `url` のデータセット | `allowedUrls` に一致する URL だけを `urlHandler` に渡す |
| 色・ページの余白の文字 | 形を検証した色だけを CSS に入れ、文字はエスケープする |
| 要素の `id` | 文書のブロックの `id` を使わない |
| CSV | 数式として動く文字で始まる文字列（前に空白があるものを含む）に `'` を足す |
| `__proto__` などのキー | 値として扱い、プロトタイプを変えない |

ホストの側でしかできないこと:

- **認可**: 誰に何を見せるかは、resolver・`urlHandler`・`getInitialQueries` を呼ぶサーバーで判定する。文書の行はすべてブラウザに届くので、フィルタや `when` で隠しても秘密にはならない
- **リダイレクト**: `urlHandler` では `redirect: "error"` にするか、行き先を `allowedUrls` と同じ基準で調べ直す
- **入力の形**: 文書には `JSON.parse` の結果を渡す。読むと例外を投げる getter や Proxy を持つオブジェクトは対象外
- **CSP**: `style-src` に `'unsafe-inline'` が要る（色や印刷の設定を `style` 属性と `<style>` で出すため）。インラインの script は出さない
- **差し替えた部品**: カスタムブロック・`slots`・チャートのアダプターの中の安全は、書いた人が守る

## 既知の制約

1. **`afterprint` が届かないブラウザでの Ctrl+P**（iOS Safari / Android は未確認）: ダイアログを閉じても、再読み込みするまで印刷用の表示が画面に残る
2. **React の描画中・コミット中（`useLayoutEffect` やクラスのライフサイクルなど）に `window.print()` を呼ぶ**: 印刷用の木ではなく画面の木が印刷される。イベントハンドラの中か、コミットの後に呼ぶ
3. **印刷ボタンの準備中（実測で約 0.3 秒）に Ctrl+P を押す**: 中途半端な状態のページが印刷される
4. **手動の印刷確認の状況**: [docs/release/v1.0-print-check.md](../../docs/release/v1.0-print-check.md)（v1.0 の確認表。Safari / Firefox / Edge / iOS は未確認。Chrome は v0.1 のときに Ctrl+P を確認済み）
5. **ページ番号と余白の文字**: ページの余白のボックス（`@bottom-right` など）に対応しないブラウザでは出ない
6. **複数選択のフィルタ**: 開いた一覧の中でタッチ・ペンの `pointerup` が失われると（ブラウザが `pointerup` を届けない場合）、その後に一覧の外をマウスで押しても一覧が開いたままになることがある。Esc か、もう一度選択のボタンを押して閉じる
7. **CSV の書き出し**: 書き出し中に並び順やフィルタを変えると、終わりの通知（書き出した・上限で切った・失敗した）は出ない。書き出しは続き、成功すれば、始めたときの並び順とフィルタでファイルが保存される。通知を出したいときは、書き出しが終わるまで並び順とフィルタを変えない
8. **RTL のチャート**（`dir="rtl"`）: チャートの内部（軸・系列の並び・ツールチップ）は左から右のまま描く。Recharts が `dir="rtl"` で反転しないことを Chromium で確かめたため、チャートの描画領域に `dir="ltr"` を付けている。タイトル・凡例・注釈の一覧・テーブルは RTL に従う。二軸の第 2 軸は、RTL でも右に出る
9. **`transform` と `totalRow` / `subtotals`**: `transform`（`filter` → `sort` → `limit` → `pick`）は表の行だけを変え、`totalRow` と `subtotals` の値は JSON のまま（再計算しない）。行を減らした表に合計を出すなら、文書の側で合わせる。M2 のフィルタ（`filters` と画面の絞り込み）を先に当て、そのあとに `transform` を当てる。`limit` はフィルタ後の上位 N 件で、CSV の書き出しは `transform` 後の行と `pick` した列を出す。画面・印刷・スナップショットで結果は同じ
10. **`imageOrigins`**: `src` は、`data:image/(png|jpeg|webp|gif);base64,…` か `https://…` だけ書ける。SVG の data URI・http・相対パスは検証で弾かれ、そのブロックが代替表示になる（`block_invalid`）。https の URL は、origin が `imageOrigins` のどれかと一致するときだけ表示し、一致しないときは alt を枠の中に出して `image_src_blocked` を出す（data URI は `imageOrigins` と関係なく表示する）。`imageOrigins` の要素は `https://host` の形（パス・クエリ・ユーザー情報なし）で書く
11. **カーソル型ページング**（`paging: "cursor"`）: 先頭から順に読み、`total` が無ければ省略の知らせに件数を出さない（[カーソル方式](#カーソル方式cursorresolvers)）。印刷（印刷ボタン・`target="print"`）は `nextCursor` が null になるか `print.maxRows` に達するまで読み、Ctrl+P は読み込み済みの行だけを印刷する。`nextCursor` が文字列でない・4,096 文字を超える場合は `cursor_invalid`、それまでに返したどれかと同じ値が返ったら（直前に限らない）`cursor_repeated` で止まる。応答の行数の制限、空の応答、途中でデータが変わったときは[カーソル方式](#カーソル方式cursorresolvers)
12. **編集（`editable`）と IME**: 考察・コールアウトの編集フォームは、変換中の Esc と Ctrl+Enter を無視する。自動のテストは合成イベントだけ（実際の入力での確認の手順は [`docs/release/v1.0-print-check.md`](../../docs/release/v1.0-print-check.md)）。入力方式によっては、確定のキーが保存として扱われないか確認してほしい
13. **チャートの範囲外の注釈・参照線**: 軸の `min` / `max` を指定したとき、範囲の外にある注釈・参照線は診断なしで描かない。どの x の値・系列にも合わない注釈は `chart_annotation_unmatched`
14. **軸の片側だけの指定**: 軸の `min` と `max` の片方だけを指定すると、指定した側の端は指定した値のまま、もう片側はきりのよい値になる。目盛りは指定した値の内側のきりのよい値に付くので、指定した側の端の値は、きりのよい値でない限り目盛りの数字として出ない。端の数字が要るときは、きりのよい値を指定する
15. **スライドの遅い中身**: カスタムブロックの中身が `readyTimeout` を過ぎて届くと、枚数と番号が後から変わる。画面は、見ていた 1 枚の先頭のブロックに追従する。`ref` の表は、すべての行の取得が終わるまでスライドを 1 枚も描かない。取得が `readyTimeout` を過ぎると、スライドが無いまま `data-distill-ready` が `true` になり、`data-distill-errors` が 1 以上になる。自動 PDF では `data-distill-errors` が `0` であることも確かめる
16. **編集フォームの印刷用コピーの番号**: 編集フォームの印刷用コピーは、画面の木を基に章に番号を振る。画面のまま印刷する経路でだけ使うので、閉じた折りたたみ（`collapsible` の section）の中の参照先には番号が付かない（この経路では、閉じた章の中身は印刷されない）
17. **改ページ表示は見積もり**: 画面で測った高さから切れ目を決めるので、印刷のページ数・位置と一致しないことがある。resolver が `purpose` によって違う行を返すと、さらにずれる
18. **チャートのキーボード操作**: 画面では、どのチャートも点や棒をキーボードで辿れる。クロスフィルタか `onBlockClick` で操作できるチャートは、マークを 1 つずつ辿って押す。それ以外は 1 チャートに 1 つの Tab の止まりで値を読み（← → で 1 つずつ、PageUp / PageDown で 1 割ずつ、Home / End で端）、読んでいる値はグラフの上にも表示する。差し替えたアダプターでは、押す操作はアダプターが受け持ち、`onBlockClick` があっても値はこの Tab の止まりから読める。図の中に点の印や線は出ない。止まりは図が描かれた後に現れ、サーバーの HTML と印刷には出ない
19. **スライドの印刷とホストの余白**: スライドを印刷する間だけ（3 経路とも）、Renderer を包むホストの要素（`html`・`body` を含む）の margin と padding を 0 にし、`@page` の大きさと余白に `!important` を付ける。16:9 の 1 枚をちょうど 1 ページに収めるため
20. **`grayscale` の見分け**: 模様と灰色は 4 種類で、5 系列目からは繰り返す。積み上げない面が重なると、塗りでは見分けにくい。funnel と heatmap には模様が無い
21. **`colorblind` の waterfall**: 増加・減少・合計の手がかりは色だけ
22. **値のラベルの重なりと欠け**: 棒・折れ線・面・複合グラフは、系列ごとに、値のある点だけを軸の順に数え、ラベルどうしが 4px 以上空く最小の k を選んで、最初の点から k 個おきに書く（幅は系列の最も広い値で見るので、値の大小では省かない）。waterfall は、先に入らない文字を 1 つずつ省く。散布図は間引かない。そのうえで、棒・折れ線・面・複合グラフ・散布図・waterfall・円の値のラベルは、先に置いた文字と重なる（横の間が 4px 未満で、縦が重なる）ときに省く。先に置く順は、注釈の文字か番号の丸、参照線の文字、値のラベル（系列は文書の順、散布図の点は行の順、円は描く順）。省くのは値のラベルだけで、動かしたり縮めたりはしない。参照線の文字は、注釈に当たり、線の反対側なら図の中に収まって注釈にもほかの参照線の文字にも当たらないときに、反対側に置く。重なって残るのは、書き手の文字（注釈と参照線の文字）どうしだけ。先に置いた値が残るので、特定の値が省かれやすい（円の小さい扇形、近い 2 本の線の後の系列など）。省かれた値は、画面ではツールチップかキーボード操作で読める。紙に全部の値を残すには、テーブルのブロックを併せて置く。文字の幅は広めに見積もるので、描けば収まるラベルを省くことがある。画面と印刷は幅が違うので、同じグラフで書かれる項目が違うことがある。小さい棒と区間には出さないので、画面に出る値が印刷に出ないことがある。積み上げの面のラベルは、面が動いている間も最初から表示される
23. **タッチで全文を読めない場所**: `onBlockClick` を渡した表の行とカードは、押すとハンドラを呼ぶので、全文の箱は開かない。リンクの上も同じ。並べ替えできる列の見出しは、押すと並べ替える。スライドは省略したままで、箱も開かない。箱はキーボードでは開かない（スクリーンリーダーはセルの全文を読む）。表とカードの外で省略される文字は対象にしていない。A4 の印刷とスライドでは、等しい列幅だと数値・日付・日時が切れる表は、それらの列に値が入る幅を取り、残りを文字の列で分ける。文字の列には、その列のいちばん長い値が入る幅（等しい列幅まで。見出しは値に数えない）を、見出しの幅より先に配る。全部は入らないときは、値より先に見出しとラベルを諦める。A4 では、(1) 見出しを折り返す、(2) 表全体の余白を詰めて 12px の文字にする、(3) 日付と日時を折り返す、(4) 見出しを数文字の幅まで縮める（収まらない分は「…」）、の順に試す。スライドは文字が 1 行のままなので、(1) 列の見出しを「…」にする、(2) 数値と日付に幅が要るときだけ、文字の列の値を「…」にする（幅は最小 80px まで）、(3) 1 列目が数値や日付の表では、合計行のラベルとグループ名も「…」にする、の順に試す。値そのものが入らない表は、数値なども「…」になる（目安: A4 縦の全幅で、短い文字の列と日付の列が 1 つずつ、残りが金額のとき、`$1,234,567.89` は 8 列まで、`$1,000.00` は 10 列まで、`$1,000` は 13 列まで切れない）。幅は値の文字数から見積もるので、字幅の広いフォントに変えると切れることがある。A4 の印刷でも、列が多く文字の列の幅が 56px に満たない表は、文字が「…」のままで、全文は読めない（固定幅のスパークラインの列があると、それより少ない列数で起きる）。列を減らすか、`rowDetail` の `print: "expanded"` に移す。Ctrl+P（印刷ボタンと `target="print"` 以外）では、紙の上の幅がホスト側の箱の幅になる。狭いレイアウトに置いた画面では、列が計算より狭くなり、文字が細い帯に折り返されてページが増える。印刷ボタンか `target="print"` を使う
24. **スライドと行の詳細**: スライドの表は `rowDetail` の詳細を出さない。`print: "expanded"` を指定しても同じで、省いたことの表示も診断も出ない。A4 の印刷（report と dashboard）では出す。スライドにも必要な内容は、列か別のブロックとして渡す
25. **Safari で読んでいる位置が動く場合**: ホストが `scrollElement` を渡しているときだけ起きる。(1) 狭い画面で `--distill-row-height` を指定し、`repeat` を通って上へスクロールすると、読んでいる場所が大きく動くことがある。(2) レンダラー全体を隠してから戻すと、先頭に戻る。どちらも表示する内容は欠けない
26. **レイヤーの外にあるホストの CSS**: Distill の規則はすべて `@layer distill` の中にあるので、レイヤーの外の規則には、要素だけの弱いセレクタでも負ける。避け方は 2 つ
    - Tailwind v3 のリセット（preflight）は、余白・罫線・見出しの太さを崩す。アプリの CSS で、リセットだけを `distill` より前のレイヤーに入れ、その CSS を Distill の CSS より先に読み込む（後から読み込むと直らない）。レイヤーの名前を `base` にすると、Tailwind v3 が自分の指示と解釈してリセットを出力しないので、別の名前にする

      ```css
      @layer host, distill;
      @layer host {
        @tailwind base;
      }
      @tailwind components;
      @tailwind utilities;
      ```

    - `h3 { color: … }` や `table { border: … }` のように要素を直接指定した規則は、Distill の見出しや表にも当たる。Distill が指定していない値はレイヤーに入れても残るので、`h3:where(:not(.ds-root *)) { … }` のように Distill の中を外す（`:where()` で包まないと優先度が上がり、アプリの見出しに付けたクラスの指定に勝ってしまう）
27. **スライドの部品の読み込み**: スライドのページ割りは、`mode="slides"` で最初に描いた直後に読み込む（ほかの `mode` では読まない）。読み込めないと、自動で 1 回読み直し、それでもだめならスライドの場所を代替表示にする。このとき `onError`（`kind: "render"`、`blockId` は文書の根のブロックの `id`）で知らせ、`onReady` はエラー 1 件として進む。次に読み直すのは、文書か `mode` を変えたときと、印刷ボタンで印刷したとき。読み込む前に Ctrl+P を押すと、スライドの代わりに「読み込まれていません」の文を印刷する
28. **グラフの部品の読み込み**: 組み込みのグラフを描く部品も後から読み込む（[組み込みのグラフの読み込み](#チャートのアダプター)）。読み込めないと、自動で 1 回読み直し、それでもだめなら組み込みのグラフを代替表示にし、`onError`（`kind: "render"`）と診断 `chart_adapter_error` で知らせる。次に読み直すのは、グラフが新しく画面に出たとき、`onReady` をもう一度待ち始めるとき（文書・`mode`・`chartAdapters`・`pagePreview`、フィルター・並べ替え・タブ・凡例・区画の開閉などの表示の状態、画面の幅の区分のどれかが変わったときと、Ctrl+P の印刷を閉じたとき）、印刷ボタンで印刷したとき。`onReady` より前に Ctrl+P を押すと、グラフの代わりに「読み込まれていません」の文を印刷することがある
29. **新しい版を配信した後の古いページ**: 開いたままのページが、配信元から消えた古いファイルを読もうとすると、読み直しても直らない（グラフやスライドが代替表示になる）。ページの再読み込みで直る。避けるには、古い版のファイルをしばらく配信元に残す

## 互換性の約束

1.x の間、次のものは追加だけにする。削除・改名・意味の変更は 2.0 で行う。全体は[変更の規則](../../apps/docs/src/content/docs/changes.md#約束するもの)。

- 約束する: 公開の export と型、props とその既定値、`messages` のキー、`--distill-*` の変数の名前、診断のコード、`@layer distill` という名前、ルート要素の `ds-root` クラスと `data-distill-ready`・`data-distill-errors`
- 約束しない: `ds:` のクラスと、ルート要素より内側の DOM の構造、`--ds-*`、上の 2 つ以外の `data-distill-*`、診断の `message` と画面の文言、色や余白の値、`@8sk-tty/distill-schema/internal`

## 関連

- スキーマと検証関数: [`@8sk-tty/distill-schema`](../schema/README.md)
- 設計書: [docs/design/distill-design.html](../../docs/design/distill-design.html)（ADR と食い違ったら ADR が優先）

## ライセンス

[MIT](../../LICENSE)
