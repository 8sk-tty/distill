# @8sk-tty/distill

集計済みデータと AI の考察テキストを 1 つの JSON で受け取り、ダッシュボードと A4 レポートを毎回同じ結果で描画する React ライブラリ。集計・LLM の呼び出し・サーバー側の PDF 生成はしない（[ADR 0001](../../docs/adr/0001-scope-of-responsibility.md)）。

- v0.2 の内容を書く。スライド（`mode="slides"`）は未対応で、`report` として描画して警告を出す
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

`@8sk-tty/distill-schema` は依存として入る。`tailwindcss` は不要（ビルド済みの CSS を同梱している）。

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
| `DistillRenderer` | 描画コンポーネント。`ref` は `DistillHandle`（`print()` / `getState()`） |
| `useDistillPrint(ref)` | 印刷ボタン用フック。`{ print, status }`（`status` は `"idle" \| "preparing" \| "printing"`） |
| `defineBlock({ name, props, component, async? })` | カスタムブロックの定義 |
| `VERSION` | このパッケージの版（`minRenderer` の判定に使う） |
| 型だけの再エクスポート | `@8sk-tty/distill-schema` の型 `DistillDocument`、`Cell`、`Column`、`Diagnostic`、`Format`、`Row`。関数や Zod スキーマ（`parseDocument` / `safeParseDocument` / `documentSchema` / `toJSONSchema` など）は再エクスポートしない。それらは `@8sk-tty/distill-schema` から import する |
| 型 | `DistillRendererProps`、`DistillHandle`、`DistillState`、`BlockDefinition`、`BlockComponentProps`、`Resolver`、`ResolverQuery`、`ResolverResult`、`Mode`、`Target`、`Tier`、`Theme`、`PrintStatus`、`UseDistillPrint` ほか |

### `DistillRenderer` の props

| prop | 型 | 必須 | 内容 |
|---|---|---|---|
| `document` | `unknown` | 必須 | 文書（パース済みの JSON） |
| `mode` | `"dashboard" \| "report" \| "slides"` | 省略可 | 既定は `dashboard` |
| `target` | `"screen" \| "print"` | 省略可 | `"print"` は印刷用の木をそのまま描く（自動 PDF 用）。既定は `screen` |
| `theme` | `"default" \| "shadcn"` | 省略可 | `"shadcn"` のときだけ shadcn の CSS 変数を読む |
| `resolvers` | `Record<string, Resolver>` | 省略可 | `ref` データセットの取得関数（`sourceKey` で引く） |
| `blocks` | `BlockDefinition[]` | 省略可 | カスタムブロック |
| `locale` | `string` | 省略可 | `meta.locale` より優先 |
| `state` / `defaultState` / `onStateChange` | `DistillState` ほか | 省略可 | switch の選択、表の並び順、フィルタの値（`filters`）。`state` を渡すと switch の選択と表の並び順は制御される。フィルタは `state.filters` を渡したときだけ制御される |
| `csvExport` | `boolean` | 省略可 | `true` で表に CSV の書き出しボタンを出す。既定は `false`（[CSV の書き出し](#csv-の書き出し)） |
| `onReady` / `onError` | 関数 | 省略可 | 描画完了（`{ errors }`）と診断・エラーの通知。`DistillErrorEvent.kind` の値は後の版で増えうるので、`kind` で分岐する `switch` には既定の枝を置く |
| `readyTimeout` | `number` | 省略可 | ブロックが完了しないときにエラー扱いにするまでのミリ秒。既定 10000 |
| `scrollElement` | `HTMLElement \| null` | 省略可 | 狭い画面の仮想化テーブルが使う、ホスト側のスクロール要素。`null` は「まだ付いていない」（最大 1 秒待つ）。渡さなければブロック内でスクロールする |
| `className` | `string` | 省略可 | ルート要素にだけ付く |

描画の完了は、ルート要素の `data-distill-ready="true"` と `onReady` で分かる（自動 PDF はこれを待つ）。

## CSS

```ts
import "@8sk-tty/distill/styles.css";
```

- すべての規則が `@layer distill` の中にある。クラスは `ds:` 接頭辞、変数は `--distill-*`（内部は `--ds-*`）。リセット CSS は出さない（[ADR 0003](../../docs/adr/0003-css-distribution.md)）
- 利用者側の Tailwind v4 では、レイヤーの順序を宣言しておくと上書きの優先度が読める:

  ```css
  @layer theme, base, components, distill, utilities;
  ```

  宣言しなくても動く。宣言すると、`distill` のスタイルがホストの `utilities` より弱く、`base` / `components` より強くなる
- ダークモードは `.dark` と `[data-theme]` の両方に対応する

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
| `report` | 省略可 | 印刷の表紙とページ番号: `cover`、`pageNumbers`（どちらも既定 `false`）。[表紙とページ番号](#表紙とページ番号) |
| `minRenderer` | 省略可 | 必要な `@8sk-tty/distill` の最低バージョン（semver）。v0.2 の機能を使う文書には `"0.2.0"` を書くことを勧める（[`minRenderer`](#minrenderer)） |
| `$schema` | 省略可 | JSON Schema の場所 |
| `x-*` | 省略可 | 文書・ブロック・データセット・列に置ける拡張キー。無視される |

### ブロック

共通フィールド: `id`（必須、文書内で一意）、`type`（必須）、`title`、`description`、`dataset`、`layout`、`visibility`（`"dashboard" | "report" | "slides"` の配列）、`print`（`maxRows`、`breakBefore`、`keepTogether`）。

| `type` | 役割 | `props` |
|---|---|---|
| `grid` | 12 列のグリッド（コンテナ） | `columns`（`12` のみ、省略可）。`children` が必須 |
| `stack` | 縦または横に並べる（コンテナ） | `direction`（`vertical` / `horizontal`、既定 `vertical`）、`gap`（`none` / `sm` / `md` / `lg`、既定 `md`）、`align`（`start` / `center` / `end` / `stretch`、既定 `stretch`）。`children` が必須。子の `colSpan` は無視する |
| `section` | 見出し付きのまとまり（コンテナ） | `numbered`（既定 `true`）。見出しは `title`。子は `grid` と同じ 12 列で並ぶ。`children` が必須 |
| `page_break` | 印刷の改ページ | `props` は無い |
| `switch` | 切り替え（コンテナ） | `control`（必須: `tabs` / `select` / `segmented`。`segmented` は警告つきで `tabs` として描く）、`label`、`printAs`（`all` / `current` / `hide`）、`defaultValue`。`children` が必須 |
| `kpi_grid` | KPI タイル | `items`（必須）: `label`、`value`（数値または `null`）、`format`、`sentiment`、`comparisons` |
| `chart` | チャート | `chartType`、`x`、`series`（1 件以上: `field`、`label`、`format`）、`stacked`。`dataset` が必須 |
| `table` | 表 | `columns`（表示する列のキー）、`defaultSort`（`field`、`dir`）、`totalRow`、`frozenColumns`、`mobile`、`csv`（[表の機能](#表の機能)）。`dataset` が必須 |
| `insight` | AI の考察 | `summary`（必須）、`highlights`、`concerns`（各 `{ text }` の配列、省略または `null`） |
| `markdown` | Markdown | `content`（必須）。生の HTML は無効 |
| `custom` | 利用者定義 | `name`（必須）と、`defineBlock` で決めた `props` |

- `layout`: `colSpan`（1〜12）、モード別の上書き（`layout.dashboard` / `layout.report` の `colSpan` と `order`）、画面幅別の上書き（`layout.narrow` / `layout.medium` の `colSpan`・`order`・`hidden`）が反映される。`layout.slides` は受け付けるが反映しない
- `chartType` の値: `bar` / `line` / `area` / `pie` / `donut` / `scatter` / `heatmap` / `funnel` / `waterfall`。v0.1 で描けるのは `bar` / `line` / `area` だけで、残りは予約値（代替表示と警告）
- `insight` を LLM に書かせるときは `@8sk-tty/distill-schema` の `insightSchema`（全キー必須、無いものは `null`）を厳格な構造化出力に使う。`{ id, type: "insight", props }` で包んで文書に入れる

**ブロック種別と列挙値は v1 の中で増えることがある。網羅的な分岐には既定の枝を置く。**

### データセット

| `type` | フィールド |
|---|---|
| `inline` | `columns`（必須）、`rows`（必須: キー → 文字列・数値・真偽値・`null`） |
| `ref` | `sourceKey`（必須）、`columns`（必須）。行は `resolvers[sourceKey]` が返す |
| `url` | 予約（v0.3）。v0.1 ではこれを参照するブロックが代替表示になる |

列（`columns[]`）: `key`（必須）、`type`（必須: `string` / `number` / `boolean` / `date` / `datetime`）、`label`、`format`、`align`（`left` / `center` / `right`）、`unit`。`date` は `YYYY-MM-DD`（暦日のまま表示。タイムゾーンでずらさない）、`datetime` は ISO 8601（オフセット付き）。`null` は欠損で、どの型でも使える。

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
- `sort` は表示中の列だけに整えられて渡る
- `filters` は、取りにいくデータセットに結びついた、値のある有効なフィルタだけ（無ければ省略）。形は[フィルタ](#フィルタ)
- `purpose` は `"screen"`（画面）・`"print"`（印刷）・`"export"`（CSV の書き出し）。**`"export"` は v0.2 で足された値**で、`never` の検査をする網羅的な `switch` は v0.2 でコンパイルできなくなる。既定の枝を置いて、知らない値は断る。断ったときは resolver の失敗と同じ代替表示になる
- `signal` は並び替えやスクロールで不要になった取得の中断に使う

### 整形（`format`）

列・KPI・チャートの系列・比較に置ける。Intl の一部だけを許す: `style`（`decimal` / `percent` / `currency` / `unit`）、`currency`、`unit`、`notation`（`standard` / `compact`）、`signDisplay`、`minimumFractionDigits`、`maximumFractionDigits`（0〜20）、`useGrouping`、`dateStyle`、`timeStyle`（`full` / `long` / `medium` / `short`）。`style: "currency"` は `format.currency` か `meta.currency` が要る。`style: "unit"` は `format.unit` が要る。

### テーマ

`theme="default"` は `--distill-*` の CSS 変数 → 既定値の順に読む。`theme="shadcn"` は `--distill-*` → shadcn の変数（`--background`・`--primary`・`--chart-1` など。v4 の完全な色値が前提）→ 既定値の順。文書の中にテーマのフィールドはない。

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
- `options` を省くと、結びついた inline のデータセットの値から作る。`ref` だけに結びついた `select` / `multi_select` は選択肢が要る
- inline のデータセットは Renderer が絞り込む。`ref` は resolver に `filters` を渡す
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
- フィルタは認可の境界ではない。何を見せてよいかは resolver が決める（[ADR 0001](../../docs/adr/0001-scope-of-responsibility.md)）

## CSV の書き出し

`<DistillRenderer csvExport />` のときだけ、表の上に書き出しのボタンが出る（既定は出ない）。文書の表の `props.csv: false` はその表だけ止める。文書だけで書き出しを有効にすることはできない。ボタンは画面だけで、印刷には出ない。

- **inline のデータセット**: 文書にある全行を書き出す（上限なし）
- **`ref` のデータセット**: resolver を `purpose: "export"` で呼び、全ページを 0 ページ目から 1 つずつ順に取る（並行しない）。上限は 10,000 行（印刷の `print.maxRows` とは別）。上限で切ったときは画面に知らせる。resolver が失敗したとき、中断したとき（`signal` の abort、表が画面から消えたとき）はファイルを作らない。resolver の失敗の原因は `kind: "resolver"` で `onError` に届く。行を集めた後にファイルの組み立てや保存（ダウンロードの開始）が失敗したとき（例: sandbox 付きの iframe がダウンロードを止める）、行をそもそも頼めなかったとき（例: データセットに出せる行が無い）も、表は残り、画面には「失敗した」と出て、原因は `kind: "export"` で `onError` に届く（`blockId` は表のブロック。`kind: "render"` はブロックの描画の失敗だけ）。inline の表も同じ: ファイルの組み立てや保存が失敗したら、表は残り、画面には「失敗した」と出て（`onError` を渡していなくても出る。並べ替え・絞り込み・データが変わると消え、続けて失敗したらもう一度読み上げられる）、原因は `kind: "export"` で届く
- **中身**: 表示している列を、今の並び順とフィルタで書き出す。値は整形しない（日付は ISO、数値はそのまま、欠損と列の型に合わない値は空）。合計行は含めない。UTF-8（BOM 付き）、CRLF、RFC 4180 のクォート。ファイル名はブロックの `title`（無ければ `id`）＋ `.csv`
- **数式の無効化**: 見出しとセルのどちらも、`=` `+` `-` `@`（全角・小字形を含む）、`−`（U+2212）、タブ・CR・LF のどれかで始まる文字列には、先頭に `'` を足す（数値には足さない）

### resolver を書く人へ

- **認可の判断は開発者のもの**: `purpose` を見ない resolver は、書き出しに画面と同じデータを返す。`csvExport` を有効にすることは、その表のデータを全ページ書き出させてよいという判断になる。書き出しを記録・禁止したい resolver は `purpose === "export"` を見る
- **ページの取り方**: `pageSize` は Renderer が決め、約束しない（どの `pageSize` にも応える）。`pageSize` より多い行を返したページは先頭の `pageSize` 行に切る。集めた行が `min(total, 10,000)` に達したら止める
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

## stack と section

- `stack`: 子を縦（既定）または横に並べる。横は子を等分の幅で 1 行に並べ（折り返さない）、狭い画面では縦に並ぶ。子の `colSpan` は無視する
- `section`: `title` を見出しにしたまとまり。`numbered`（既定 `true`）のとき、section だけを数えて `1`、`1.1`、`1.1.1` と番号を振る。LLM に書かせる `title` には番号を書かせない（番号が重なる）。見出しは h2 から始まり、入れ子ごとに 1 段下がって h6 で止まる。`title` の無い section と `numbered: false` の section は番号を持たず、数えない
- 何も描画しないブロック（そのモードの `visibility` で除かれたもの、描画する子が無いコンテナなど）は、枠も番号も取らない
- `root` には置けない（`grid` か `switch` だけ）。入れ子の深さは 32 まで
- `page_break`: dashboard の画面では何も描画しない。report の画面では破線を出し、印刷ではその位置で改ページする（dashboard モードの印刷でも）。横並びの `stack` の下では、画面でも何も描画しない（印刷では行の前の 1 つの改ページになる。下の「印刷の規則」を参照）。縦並びの `stack` や `grid` の子が `page_break` だけ（入れ子の中も含めて）のときも、その入れ物は画面で何も描画せず、report の破線も出さない。印刷での改ページは残る

## 表紙とページ番号

文書の `report` で、印刷にだけ効く。どちらも既定は `false`（v0.1 の文書は今までどおり印刷される）。

- `report.cover: true`: 印刷の先頭に表紙を付ける。`meta.title` を見出しにして、`period`・`author`・`generatedAt`・`confidentiality` のうち書いてあるものを並べる（`subtitle` は出ない）。表紙の後は必ず改ページする
- `report.pageNumbers: true`: 印刷の各ページの右下に `n / N` を出す。総ページ数は表紙を含めて数え、表紙には番号を出さない。`meta.confidentiality` があれば左下にも出る
- 表紙とページ番号は、印刷ボタンと `target="print"` の経路だけに出る。Ctrl+P では出ない（[印刷](#印刷)）。ページの余白に文字を出せないブラウザでは、ページ番号は出ない（[既知の制約](#既知の制約)）

## `minRenderer`

v0.2 の機能（`stack`・`section`・`page_break`・`report`・フィルタ・表の追加フィールドなど）を使う文書には、`"minRenderer": "0.2.0"` を書くことを勧める（必須ではない）。書いておくと、`minRenderer` を判定する古い Renderer が開いたときに「Distill 0.2 以上が必要」の案内が出る（描けるものは描く）。書かないと、0.1 の Renderer では `section` が中身ごと 1 つの代替表示になり、`page_break` は未知のブロックとして見える。CLI（[`@8sk-tty/distill-cli`](../cli/README.md)）は、v0.2 の機能を使っていて `minRenderer` が無い文書に警告を出す。

v0.3 の機能（`callout`・`image`・`divider`、チャートの `pie` / 複合 / 二軸 / 参照線 / 注釈、テーブルの `groupBy` / 条件付き書式 / 行の展開、折りたたみの `section`、`transform`、`ref` の `paging: "cursor"`、insight の `format` / `refs`、文書の `theme` など）を使う文書には、`"minRenderer": "0.3.0"` を書くことを勧める。0.2 の Renderer が開くと「Distill 0.3 以上が必要」の案内が出る（判定する Renderer の場合）。書かないと、0.2 の Renderer では新しいブロック種別が代替表示になる。CLI は、v0.3 の機能を使っているかどうかをまだ見ない（`minRenderer` の助言は v0.2 の機能だけが対象）。

## 印刷

3 通りで印刷できる。A4 のレイアウトの規則（改ページ・見出し・分割）は 3 経路で同じ。違うのは、描画するモードと、表紙・ページ番号・余白の文字が出るかどうか。

| 経路 | 描画するモード | 表紙・ページ番号・余白の文字 |
|---|---|---|
| 印刷ボタン | 常に report | 出る |
| `target="print"` | `DistillRenderer` の `mode` | 出る |
| Ctrl+P | `DistillRenderer` の `mode` | 出ない |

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

2. **`target="print"`**: 印刷用の木をそのまま画面に出す。サーバー側で Playwright などの `page.pdf()` に渡す用途（`data-distill-ready="true"` を待ってから PDF にする）
3. **Ctrl+P（ブラウザ標準の印刷）**: ホストの画面は隠さず、Distill の部分だけが `beforeprint` で印刷向けに描き直され、`afterprint` で元に戻る。ホストのページも一緒に印刷されて総ページ数が合わなくなるため、表紙とページ番号は出さない

印刷の規則:

- フィルタがかかっているときは、印刷の先頭に、かかっているフィルタの一覧が出る。印刷ボタンと `target="print"` では、`ref` のデータセットを `purpose: "print"` で、画面と同じフィルタをかけて取り直す。Ctrl+P では resolver を呼び直さない。印刷されるのは、画面に読み込み済みの `ref` の行（先頭から切れ目なく続く分、`print.maxRows` まで）だけで、スクロールしていない分は含まれない
- トップレベルの section は、2 つ目以降のうち全幅の列にあるものが前で改ページする（`print.breakBefore` で変えられる）。入れ子の section は改ページせず流し込む
- 見出しをページの末尾に取り残さない。半分幅 2 つの組がページの境目にかかったら、組ごと次のページへ送る。続けて並んだ改ページは 1 つにまとめる
- **横並びの `stack` の下の改ページ**: 横並びの `stack` の下にある `page_break`（`print.breakBefore: true` も同じ。深さは問わない）は、その位置では改ページせず、最も外側の横並びの `stack` の前の 1 つの改ページになる。行の中にも後にも改ページは入らない。行の末尾に `page_break` を置くと、その行が次のページへ移るだけで、行の後ろのブロックは移らない
- **検証した規模**:
  - 1 つのトップレベル section に、入れ物（`grid` / `section`）・`page_break`・空の section を除いたブロック 16（markdown 6・チャート 5・表 3・KPI 1・insight 1。入れ子の section の中の 4 つを含む）を置き、印刷で 3 ページ以上になるサンプル（`samples/clean/section-print-many.json`。1 ページより高い表と、半分幅 2 つの組、入れ子の section、空の section を含む）を、`target="print"`、`useDistillPrint` の印刷ボタン、Ctrl+P（`page.pdf()`。ホスト側に A4・余白 12mm の `@page` を宣言）の 3 経路で確かめている（`e2e/tests/pages.spec.ts`）。確かめたのは次の点: 3 ページ以上で空白のページがないこと、見出しの下に、次のブロックの題だけでなく本文の行が同じページにあること（ページの末尾に取り残されないこと）、48 行の表が 2 ページ以上にまたがって全行が 1 回ずつ出て、行のあるページごとに最初の行の直前に見出し行が出ること、22 段落の markdown が 2 ページ以上にまたがって 1 回ずつ出ること、半分幅 2 つが同じページの同じ行に並ぶこと、空の section の題が出ないこと、ページごとの文字が 3 経路で同じこと（チャートの中身を除く）。さらに `target="print"` の経路で、先頭に 0〜24 行の文字を足して組と見出しがページの境目に来る位置を動かし、どの位置でも組が分かれず見出しが取り残されないことを確かめている。入れ子の section の見出しは、このサンプルでは直前のブロックの末尾と同じページの途中に置かれる（3 経路で確認）。ただし、見出しと入れ子の先頭が直前のブロックの下に収まらなければ、見出しは次のページへ移る（上の位置を動かす確認でこれが起きる）
  - 1 つの文書に section 7 つ・ブロック 30（入れ物と `page_break` を含み、チャート 4・表 3 もある）を置くサンプル（`samples/clean/section-print-long.json`）は、空白のページが出ないこと、見出しがページの末尾に残らないことを `target="print"` の経路だけで確かめている。ほかの 2 経路での確認は取っていない
  - これより大きい文書の確認は別に取っていない。Ctrl+P の確認は、ホストが A4・余白 12mm の `@page` を持つ場合のものだけ。用紙や余白が違えば、ページの切れ目の位置は変わる

## 既知の制約

1. **`afterprint` が届かないブラウザでの Ctrl+P**（iOS Safari / Android は未確認）: ダイアログを閉じても、再読み込みするまで印刷用の表示が画面に残る
2. **React の描画中・コミット中（`useLayoutEffect` やクラスのライフサイクルなど）に `window.print()` を呼ぶ**: 印刷用の木ではなく画面の木が印刷される。イベントハンドラの中か、コミットの後に呼ぶ
3. **印刷ボタンの準備中（実測で約 0.3 秒）に Ctrl+P を押す**: 中途半端な状態のページが印刷される
4. **手動の印刷確認の状況**: [docs/print-check.md](../../docs/print-check.md)（Chrome は確認済み。Safari / Firefox / iOS は未確認）
5. **ページ番号と余白の文字**: ページの余白のボックス（`@bottom-right` など）に対応しないブラウザでは出ない
6. **複数選択のフィルタ**: 開いた一覧の中でタッチ・ペンの `pointerup` が失われると（ブラウザが `pointerup` を届けない場合）、その後に一覧の外をマウスで押しても一覧が開いたままになることがある。Esc か、もう一度選択のボタンを押して閉じる
7. **CSV の書き出し**: 書き出し中に並び順やフィルタを変えると、終わりの通知（書き出した・上限で切った・失敗した）は出ない。書き出しは続き、成功すれば、始めたときの並び順とフィルタでファイルが保存される。通知を出したいときは、書き出しが終わるまで並び順とフィルタを変えない
8. **RTL のチャート**（`dir="rtl"`）: チャートの内部（軸・系列の並び・ツールチップ）は左から右のまま描く。Recharts が `dir="rtl"` で反転しないことを Chromium で確かめたため、チャートの描画領域に `dir="ltr"` を付けている。タイトル・凡例・注釈の一覧・テーブルは RTL に従う。二軸の第 2 軸は、RTL でも右に出る
9. **`transform` と `totalRow` / `subtotals`**: `transform`（`filter` → `sort` → `limit` → `pick`）は表の行だけを変え、`totalRow` と `subtotals` の値は JSON のまま（再計算しない）。行を減らした表に合計を出すなら、文書の側で合わせる。M2 のフィルタ（`filters` と画面の絞り込み）を先に当て、そのあとに `transform` を当てる。`limit` はフィルタ後の上位 N 件で、CSV の書き出しは `transform` 後の行と `pick` した列を出す。画面・印刷・スナップショットで結果は同じ
10. **`imageOrigins`**: `src` は、`data:image/(png|jpeg|webp|gif);base64,…` か `https://…` だけ書ける。SVG の data URI・http・相対パスは検証で弾かれ、そのブロックが代替表示になる（`block_invalid`）。https の URL は、origin が `imageOrigins` のどれかと一致するときだけ表示し、一致しないときは alt を枠の中に出して `image_src_blocked` を出す（data URI は `imageOrigins` と関係なく表示する）。`imageOrigins` の要素は `https://host` の形（パス・クエリ・ユーザー情報なし）で書く
11. **カーソル型ページング**（`paging: "cursor"`）: 先頭から順に読み、`total` が無ければ件数は出さない。印刷（印刷ボタン・`target="print"`）は `nextCursor` が null になるか `print.maxRows` に達するまで読み、Ctrl+P は読み込み済みの行だけを印刷する。`nextCursor` が文字列でない・4,096 文字を超える場合は `cursor_invalid`、前と同じ値が返ったら `cursor_repeated` で止まる
12. **編集（`editable`）と IME**: 考察・コールアウトの編集フォームは、変換中の Esc と Ctrl+Enter を無視する。実際の日本語入力などでは確かめておらず、合成イベントのテストだけ。入力方式によっては、確定のキーが保存として扱われないか確認してほしい
13. **チャートの範囲外の注釈・参照線**: 軸の `min` / `max` を指定したとき、範囲の外にある注釈・参照線は診断なしで描かない。どの x の値・系列にも合わない注釈は `chart_annotation_unmatched`
14. **軸の片側だけの指定**: 軸の `min` と `max` の片方だけを指定すると、指定した側の端は指定した値のまま、もう片側はきりのよい値になる。目盛りは指定した値の内側のきりのよい値に付くので、指定した側の端の値は、きりのよい値でない限り目盛りの数字として出ない。端の数字が要るときは、きりのよい値を指定する
15. **編集の画面は `slides` でも出る**: 編集（`editable` と `onBlockEdit`）の画面は、M4 で `presenting`（発表中）が入るまで、`mode="slides"`（今は report と同じ描画）でも出る。スライドで出したくないときは、`editable` を渡さない
16. **編集フォームの印刷用コピーの番号**: 編集フォームの印刷用コピーは、画面の木を基に章に番号を振る。閉じた折りたたみ（`collapsible` の section）の中の参照先にも番号が付く（印刷では折りたたみは常に開く）

## 関連

- スキーマと検証関数: [`@8sk-tty/distill-schema`](../schema/README.md)
- 設計書: [docs/design/distill-design.html](../../docs/design/distill-design.html)（ADR と食い違ったら ADR が優先）
