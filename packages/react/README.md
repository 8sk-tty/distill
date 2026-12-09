# @8sk-tty/distill

集計済みデータと AI の考察テキストを 1 つの JSON で受け取り、ダッシュボードと A4 レポートを毎回同じ結果で描画する React ライブラリ。集計・LLM の呼び出し・サーバー側の PDF 生成はしない（[ADR 0001](../../docs/adr/0001-scope-of-responsibility.md)）。

- バージョンは v0.1。スライド（`mode="slides"`）は未対応で、`report` として描画して警告を出す
- ESM 専用。`"use client"` はこのパッケージの出力にだけ付く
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
| `state` / `defaultState` / `onStateChange` | `DistillState` ほか | 省略可 | switch の選択と表の並び順。`state` を渡すと制御された状態になる |
| `onReady` / `onError` | 関数 | 省略可 | 描画完了（`{ errors }`）と診断・エラーの通知 |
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
| `meta` | 必須 | `title`（必須）、`subtitle`、`generatedAt`（ISO 8601、オフセット付き）、`locale`、`currency`（ISO 4217 の大文字 3 文字）、`timezone` |
| `root` | 必須 | `grid` または `switch` のブロック |
| `datasets` | 省略可 | データセット名 → データセット |
| `filters` | 省略可 | v0.1 では受け付けるが適用しない（警告）。v0.2 で反映 |
| `minRenderer` | 省略可 | 必要な `@8sk-tty/distill` の最低バージョン（semver） |
| `$schema` | 省略可 | JSON Schema の場所 |
| `x-*` | 省略可 | 文書・ブロック・データセット・列に置ける拡張キー。無視される |

### ブロック

共通フィールド: `id`（必須、文書内で一意）、`type`（必須）、`title`、`description`、`dataset`、`layout`、`visibility`（`"dashboard" | "report" | "slides"` の配列）、`print`（`maxRows`、`breakBefore`、`keepTogether`）。

| `type` | 役割 | `props` |
|---|---|---|
| `grid` | 12 列のグリッド（コンテナ） | `columns`（`12` のみ、省略可）。`children` が必須 |
| `switch` | 切り替え（コンテナ） | `control`（必須: `tabs` / `select` / `segmented`。v0.1 の `segmented` は警告つきで `tabs` として描く）、`label`、`printAs`（`all` / `current` / `hide`）、`defaultValue`。`children` が必須 |
| `kpi_grid` | KPI タイル | `items`（必須）: `label`、`value`（数値または `null`）、`format`、`sentiment`、`comparisons` |
| `chart` | チャート | `chartType`、`x`、`series`（1 件以上: `field`、`label`、`format`）、`stacked`。`dataset` が必須 |
| `table` | 表 | `columns`（表示する列のキー）、`defaultSort`（`field`、`dir`）。`dataset` が必須 |
| `insight` | AI の考察 | `summary`（必須）、`highlights`、`concerns`（各 `{ text }` の配列、省略または `null`） |
| `markdown` | Markdown | `content`（必須）。生の HTML は無効 |
| `custom` | 利用者定義 | `name`（必須）と、`defineBlock` で決めた `props` |

- `layout`: `colSpan`（1〜12）と、モード別の上書き `layout.dashboard.colSpan` / `layout.report.colSpan` が v0.1 で反映される。`layout.narrow` / `layout.medium` / `layout.slides` と `order` は受け付けるが反映しない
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
  orders: async ({ page, pageSize, sort, purpose, signal }) => ({
    rows, // この 1 ページ分の行
    total, // 全体の行数（必須）
  }),
};
```

`page` は 0 始まり。`purpose` は `"screen"` または `"print"`。`sort` は表示中の列だけに整えられて渡る。`signal` は並び替えやスクロールで不要になった取得の中断に使う。

### 整形（`format`）

列・KPI・チャートの系列・比較に置ける。Intl の一部だけを許す: `style`（`decimal` / `percent` / `currency` / `unit`）、`currency`、`unit`、`notation`（`standard` / `compact`）、`signDisplay`、`minimumFractionDigits`、`maximumFractionDigits`（0〜20）、`useGrouping`、`dateStyle`、`timeStyle`（`full` / `long` / `medium` / `short`）。`style: "currency"` は `format.currency` か `meta.currency` が要る。`style: "unit"` は `format.unit` が要る。

### テーマ

`theme="default"` は `--distill-*` の CSS 変数 → 既定値の順に読む。`theme="shadcn"` は `--distill-*` → shadcn の変数（`--background`・`--primary`・`--chart-1` など。v4 の完全な色値が前提）→ 既定値の順。文書の中にテーマのフィールドはない。

### 印刷のオプション（`print`）

表ブロックの `print.maxRows`（印刷する最大行数。超えた分は「他 N 件」の注記）だけが v0.1 で効く（表以外のブロックでは無視される）。`breakBefore` / `keepTogether` は型だけ定義済みで、反映は後の版。

## 印刷

3 通りで印刷できる。どれも A4 の同じ木を描く。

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
3. **Ctrl+P（ブラウザ標準の印刷）**: ホストの画面は隠さず、Distill の部分だけが `beforeprint` で印刷向けに描き直され、`afterprint` で元に戻る

## 既知の制約

1. **Ctrl+P（ブラウザ標準の印刷。印刷ボタンではない）**: チャートがページの幅から約 15px はみ出すことがある（v0.2 で直す。印刷ボタンには影響しない）
2. **`afterprint` が届かないブラウザでの Ctrl+P**（iOS Safari / Android は未確認）: ダイアログを閉じても、再読み込みするまで印刷用の表示が画面に残る
3. **React の描画中・コミット中（`useLayoutEffect` やクラスのライフサイクルなど）に `window.print()` を呼ぶ**: 印刷用の木ではなく画面の木が印刷される。イベントハンドラの中か、コミットの後に呼ぶ
4. **印刷ボタンの準備中（実測で約 0.3 秒）に Ctrl+P を押す**: 中途半端な状態のページが印刷される
5. **手動の印刷確認の状況**: [docs/print-check.md](../../docs/print-check.md)（Chrome は確認済み。Safari / Firefox / iOS は未確認）

## 関連

- スキーマと検証関数: [`@8sk-tty/distill-schema`](../schema/README.md)
- 設計書: [docs/design/distill-design.html](../../docs/design/distill-design.html)（ADR と食い違ったら ADR が優先）
