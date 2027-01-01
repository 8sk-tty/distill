# @8sk-tty/distill-schema

Distill の文書（スキーマ v1）の型と検証、JSON Schema。React に依存しないので、バッチ処理やサーバー側で文書を作るときの検証に使える。描画は [`@8sk-tty/distill`](../react/README.md)。

- ESM 専用。Node.js は 22 以上。依存は `zod`（peer, `^4.0.0`）だけ

## インストール

```sh
pnpm add @8sk-tty/distill-schema zod
```

## 検証

```ts
import { parseDocument, safeParseDocument } from "@8sk-tty/distill-schema";

// 例外を投げない。致命的なエラーのときだけ success: false
const result = safeParseDocument(json);
if (result.success) {
  result.document; // ParsedDocument（不正なブロックは status: "invalid" の節になる）
  result.diagnostics; // 警告（path と code つき）
} else {
  result.diagnostics;
}

// 読めない文書なら DistillParseError を投げる
const parsed = parseDocument(json);
```

- **既定は寛容な検証**。文書全体が失敗するのは、文書がオブジェクトでない・`version` が `"1"` でない・`root` が無い、の 3 つだけ。それ以外は、不正なブロック・データセット・フィールドだけを無効にして診断を返す（[ADR 0002](../../docs/adr/0002-schema-v1.md) A）
- **厳格モード**（`{ strict: true }`）: 未知のキーや前方互換のための許容もエラーにする。Playground・CLI・公開する JSON Schema と同じ基準
- `{ rendererVersion: "0.2.0" }` を渡すと、文書の `minRenderer` と比べた結果が `rendererSatisfied` に入る（満たさないときは `renderer_too_old`）。`minRenderer` は、v0.2 の機能を使う文書に `"0.2.0"` を書くことを勧める（必須ではない。[互換性](#互換性)）。v0.3 の機能（`callout`・`image`・`divider`、チャート・テーブルの追加フィールド、`transform` など）を使う文書には `"0.3.0"` を書くことを勧める
- カスタムブロックは `{ blocks: [defineSchemaBlock({ name, props })] }` で渡す。登録されていない名前の `custom` ブロックは、`blocks` を渡しても省略しても代替表示になり、`unknown_custom_block` が出る。違いは switch の `defaultValue` の検査だけ。`blocks` を省略すると、登録されていないカスタムブロックを指していても通る（描画するアプリが登録するものとして扱う。CLI と同じ）。`blocks: []` を含め `blocks` を渡すと、登録されていないカスタムブロックを指す `defaultValue` は `switch_default_not_found` になる
- LLM に `insight` ブロックを書かせるときは `insightSchema`（全キー必須、無いものは `null`）と `insightJsonSchema()` を使う

## JSON Schema

公開する JSON Schema（draft 2020-12、厳格）は、パッケージの中の `v1.json` として入っている。

```json
{
  "$schema": "./node_modules/@8sk-tty/distill-schema/v1.json",
  "version": "1",
  "meta": { "title": "月次レポート" },
  "root": { "id": "root", "type": "grid", "children": [] }
}
```

- `import schema from "@8sk-tty/distill-schema/v1.json" with { type: "json" }` でも読める。コードから作るなら `toJSONSchema()`
- `v1.0.0.json` は v1.0.0 の時点で固定した版。1.x で項目が増えるのは `v1.json` だけ。`$schema` のパスは `./node_modules/@8sk-tty/distill-schema/v1.0.0.json`
- import では `@8sk-tty/distill-schema/schema/v1.json` と `@8sk-tty/distill-schema/schema/v1.0.0.json` も使える。この 2 つは `exports` の別名で、ファイルの場所ではない（`$schema` の相対パスには書けない）
- `$id` は `https://8sk-tty.github.io/distill/schema/v1.json`（まだ公開していない。`v1.0.0.json` の `$id` も同じ）
- リポジトリの `schema/v1.json` と同じ内容。スキーマを変えたら `pnpm --filter @8sk-tty/distill-schema generate:json-schema` で作り直す

## v0.2 で増えた診断

次のコードは寛容な検証では警告、厳格モードではエラーになる（前方互換のための許容と同じ扱い）。どれも該当する部分だけを捨てて、文書全体は失敗しない。

| コード | 出るとき | 捨てるもの |
| --- | --- | --- |
| `period_invalid` | `meta.period` が暦に無い日付、または `from` が `to` より後 | `meta.period` |
| `filter_duplicate_id` | `filters` の `id` が重複している | 重複したフィルタすべて |
| `filter_binding_invalid` | `bindings` の `dataset` が無い・使えない、列が無い、列の型がフィルタに合わない、number 列に結びつけた `options` が数値でない、`options` を省いた select 系が inline のデータセットに結びついていない | その結びつき（1 つも残らなければフィルタごと） |
| `filter_default_invalid` | `defaultValue` が型に合わない、`options` に無い、`search` で 200 文字を超える、暦に無い日付、`from` が `to` より後 | `defaultValue` |

- 描画側が `state.filters` を検査して出す `filter_state_unknown`・`filter_state_invalid` は、スキーマの検証ではなく Renderer の診断（[`@8sk-tty/distill` の README](../react/README.md#フィルタ)）
- 0.1.0 の厳格モードを通っていた文書でも、`filters` に重複した `id` や不備のある `bindings`・`defaultValue` があれば、新しく厳格モードで落ちる（寛容な検証では警告で、そのフィルタか値だけが無効になる）
- ブロックの入れ子は 32 段まで。超えた部分は `block_invalid`。`root` は `grid` か `switch` だけ（`root_not_container`）

## 互換性

**ブロック種別と列挙値は v1 の中で増えることがある。網羅的な分岐には既定の枝を置く。**

v1 の中で許す変更は、省略可能なフィールドの追加、新しいブロック種別の追加、既存の列挙値への値の追加、既存のフィールドで受け付ける値を広げる変更だけ。古い Renderer は知らない種別・値を持つ最小の単位だけを代替表示にする。

`@8sk-tty/distill-schema/internal` は `@8sk-tty/distill` と CLI のための入口で、互換性の約束の対象外。約束の全体は[変更の規則](../../apps/docs/src/content/docs/changes.md#約束するもの)。

v0.2 の機能（`stack`・`section`・`page_break`・`report`・フィルタ・表の追加フィールドなど）を使う文書には、`"minRenderer": "0.2.0"` を書くことを勧める。書いておくと、0.1 の Renderer が開いたときに「Distill 0.2 以上が必要」と案内できる。書かなくても検証は通る。

v0.3 の機能（`callout`・`image`・`divider`、チャート・テーブルの追加フィールド、折りたたみの `section`、`transform`、`paging: "cursor"`、insight の `format` / `refs`、文書の `theme` など）を使う文書には、`"minRenderer": "0.3.0"` を書くことを勧める。0.2 の Renderer では、新しいブロック種別が代替表示になる。

v0.4 の機能（チャートの `scatter` / `heatmap` / `funnel` / `waterfall`、テーブルの `sparklines`、`report.toc`、section の `notes`、`layout.slides.template` など）を使う文書には、`"minRenderer": "0.4.0"` を書くことを勧める。v0.4 で増えた診断は、`chart_props_invalid`（heatmap に `y` の指定が無い・列の型が合わないチャートを、まるごと代替表示にする。表に無い列の指定はこれまでどおり `column_not_found`）と `sparkline_invalid`（描けないスパークラインを 1 つずつ捨てる）。種類に合わないチャートの指定は `chart_option_ignored`。どれも厳格モードではエラーになる。

v0.5 の機能（チャートの `crossFilter`、ブロックの `when`、`url` のデータセット）を使う文書には、`"minRenderer": "0.5.0"` を書くことを勧める。0.4 の Renderer は `crossFilter` と `when` を未知のキーとして無視する（`when` のブロックは常に出る）。`when` は表示の切り替えで、認可ではない。

- **v0.5 で増えた診断**: `cross_filter_invalid`（無いフィルタや `select` / `multi_select` 以外を指す `crossFilter`）と `when_invalid`（評価できない条件）。寛容な検証では警告、厳格モードではエラー
- **厳格モードが狭くなる変更**: v0.4 まで予約だった `url` のデータセットの形（`url`（`http(s)`、2048 文字まで）・`format`（`json` / `csv`）・`columns`）を決めた。形が違う・未知のキーがある・フィルタの結びつきが列に合わない url の文書は、0.4 の厳格モードを通っていても落ちることがある。寛容な検証ではそのデータセットだけを使えなくする（[ADR 0002](../../docs/adr/0002-schema-v1.md) D-8）
- `getInitialQueries(document, { mode, state? })` は、最初の画面で `ref` に出す問い合わせを返す（React に依存しない。サーバーで使う。[`@8sk-tty/distill` の README](../react/README.md#データ-initialdata-と-url)）

v0.6 の機能（`repeat` ブロック、insight の `claims`）を使う文書には、`"minRenderer": "0.6.0"` を書くことを勧める。0.5 の Renderer は `repeat` を代替表示にし、`claims` は無視する。

- **v0.6 で増えた診断**: `repeat_invalid`（描けない `repeat`。まるごと代替表示）、`filter_id_reserved`（`repeat:` で始まるフィルタの id）、`claim_mismatch`・`claim_row_not_found`・`claim_invalid`・`claim_unverifiable`（考察の数値の照合）。どれも寛容な検証では警告。厳格モードでは `claim_unverifiable` 以外がエラー
- **厳格モードが狭くなる変更**: `repeat:` で始まるフィルタの id は、`ref` の複製の問い合わせに使うため予約した。厳格モードではエラー。寛容な検証ではフィルタを残して警告し、文書内の `repeat` の id と衝突する `repeat:{id}` だけを外す
- `getInitialQueries` は、`ref` の `repeat` については複製ごとに 1 件の問い合わせを返す
- `checkClaims(parsed.document, { データセット名: rows })` は、サーバーやバッチが持つ行で insight の `claims` を照合して診断を返す（`url` と `paging: "none"` の `ref` のデータセット向け。`inline` は `safeParseDocument` が照合する）。`reviewStatus: "edited"` の insight は照合しない。詳しくは [`@8sk-tty/distill` の README](../react/README.md#考察の数値の照合claims)

v0.7 の機能（配色プリセット `colorblind` / `grayscale`、チャートの `dataLabels` / `legend` / `grid`）を使う文書には、`"minRenderer": "0.7.0"` を書くことを勧める。0.6 の Renderer は、知らないプリセット名を捨てて既定の配色で描き、`dataLabels` / `legend` / `grid` は無視する。

v0.8 の機能（ブロックの `emptyMessage`）を使う文書には、`"minRenderer": "0.8.0"` を書くことを勧める。0.7 の Renderer は `emptyMessage` を無視して既定の文言を出す。

v0.9 で文書の書き方は増えていない（`minRenderer` を上げる必要は無い）。

- **厳格モードが狭くなる変更**: v0.9 から文書の大きさに上限がある。超えると寛容な検証では警告（超えた分を切るか代替表示）、厳格モードではエラー。0.8 の厳格モードを通っていた大きな文書は落ちることがある
- 上限は `safeParseDocument(document, { limits })` と `getInitialQueries(document, { limits })` で変えられる（型は `DistillLimits`、既定は `DEFAULT_LIMITS`）。CLI は既定の上限で検証する。一覧と診断のコードは [`@8sk-tty/distill` の README](../react/README.md#大きさの上限limits)
- **推奨の大きさ**（rc.8）: 上限より小さい目安。文書の合計で、グラフ 30・グラフの点 5,000・画面に出す表のセル 20,000・ブロック 500・JSON の中のデータのセル 1,000,000。超えると `…_over_recommended` の警告が `safeParseDocument` の `diagnostics` に入る（`parseDocument` は文書だけを返すので見えない）。厳格モードでも警告で、`limits` では変えられない
- バッチの合格条件は「`severity` が `"error"` の診断が無いこと」にする。「診断が 0 件」を条件にすると、推奨の大きさを超えた文書でも止まる

rc.2 の機能（`ref` の `paging: "none"`、列の `sortable`）を使う文書には、`"minRenderer": "1.0.0-rc.2"` を書くことを勧める（`1.0.0` もこの指定を満たす）。

- `paging: "none"` の `ref` は全行を持つデータセットとして扱う。チャート・`repeat` で使え、insight の `claims` は、ほかのブロックが行を取ってきたときに、描かれている insight だけを Renderer が照合する（照合のための取得はしない）。`options` を省いたフィルタをこのデータセットだけに結びつけると `filter_binding_invalid`
- `getInitialQueries` は、`paging` が `cursor` と `none` の `ref` には問い合わせを返さない
- `sortable: false` は画面の並べ替えの操作を止めるだけで、`defaultSort`・`groupBy`・`state.sort` は効く

v0.7 の補足:

- **プリセット名**: 文書の `theme.palette` に `"default"`・`"colorblind"`・`"grayscale"` を書ける
- **v0.7 で増えた診断の出方**: `legend` / `grid` の知らない文字列は `unknown_value`、型の違う値（`dataLabels` の文字列など）は `field_dropped`。どちらもその指定だけを捨てる。0.6 まではこの 3 つは未知のキーだったので、同じ名前を書いていた文書は結果が変わることがある

## 関連

- 文書のフィールドの一覧: [`@8sk-tty/distill` の README](../react/README.md#文書のフィールド)

## ライセンス

[MIT](../../LICENSE)
