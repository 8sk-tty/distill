# 0002. スキーマ v1：互換性の規則と型の最終形

- 状態: 承認
- 日付: 2026-12-08
- 改訂: 2026-12-10（D 節: v0.2 の追加）
- 改訂: 2026-12-10（D-8。承認（2026-12-14、ユーザーが一括で承認））
- 改訂: 2026-12-12（A-8・D-2・D-4・D-6・D-8。承認（2026-12-14、ユーザーが一括で承認））
- 改訂: 2026-12-12（フェーズ表記を docs/roadmap.md に合わせて訂正。型と規則は変えない）
- 改訂: 2026-12-12（B: `DistillErrorEvent` の `kind` を増えうる列挙値に加える。利用者の判断）
- 改訂: 2026-12-16（A-6: 受け付ける値を広げるだけの変更を許す。承認（2026-12-23、ユーザーが承認））

## 背景
文書はバッチ処理（LLM の構造化出力を含む）が作り、保存され、後から別の版の Renderer で開かれる。スキーマの形を後で変えると、保存済みの文書と利用者のバッチ処理の両方が壊れる。そこで v0.1 で形（データセットの分離、コンテナ、共通フィールド）を確定し、後のフェーズではブロックの種類と省略可能なフィールドだけを足す。あわせて、新しい版で書かれた文書を古い Renderer が読んでも、文書全体を失敗させない規則を決める。

出典: 設計書 0〜5章、7章、10章、11章、13章、設計レビュー（`docs/design/reviews/`）。設計書に値の列挙がなかった箇所は、この ADR で確定する（「本 ADR で確定」と書いた箇所）。

## 決定

### A. 互換性と検証の規則
1. **文書全体を失敗させる条件（致命的なエラー）**: 文書がオブジェクトでない、`version` が `"1"` でない、`root` が無いかオブジェクトでない、の3つだけ。それ以外の不正は、該当する最小単位（ブロック・データセット・フィールド・セル）だけを無効にして警告を出す。`meta` の不正なフィールドは無視して警告する（寛容な検証で `title` が無ければ空文字として扱う）
2. **ブロックの検証（2段階）**: 木全体に Zod の判別付き union をそのまま使わない。まず子の並び（`children` の各要素）を生のまま辿り、各要素を `{ id, type }` の外枠だけで検証する。次にブロックごとに種類別の検証をする。失敗したブロックだけを代替表示にする。オブジェクトでない要素や `id` の無い要素も代替表示にし、木の中の位置（例 `root.children[2]`）を識別子として警告に使う。`root` が未知のコンテナ種別なら、文書全体を1つの代替表示にする
3. **データセットの検証**: データセットも1つずつ検証する。不正なデータセットや未知の `type` のデータセットは使えないものとして扱い、それを参照するブロックだけを代替表示にする（参照しないブロックには影響させない）
4. **未知のもの**: 未知のブロック種別・未知の列挙値（判別キーを含む）は、その値を持つ最小単位を代替表示か無効にする。未知のキーは無視する。どれも警告を出す
5. **厳格モード**: Playground・CLI・公開する JSON Schema では、未知のキーもエラーにする。実行時の検証（Renderer、`parseDocument` の既定）だけを寛容にする
6. **v1 の中で許す変更**: 省略可能なフィールドの追加、新しいブロック種別の追加、既存の列挙値への値の追加（chartType、データセットの type など）だけ。値の追加は、規則 2〜4 により古い Renderer ではその単位だけが代替表示になるので許す。ただし公開する TypeScript の型も広がるので、予定済みの値（下の B に書いたもの）は v0.1 の型に予約しておく。型の README には「ブロック種別と列挙値は v1 の中で増えることがある。網羅的な分岐には既定の枝を置く」と書く。既存フィールドの型・意味・既定値は変えず、必須のフィールドも増やさない。それ以外の変更は v2 とし、v2 と一緒に `migrate()` を出す（2026-12-10 改訂。改訂前は「v1.0 で出す」）。既存フィールドで受け付ける値を広げるだけの変更（例: 複数行テキストの改行に CRLF を許す）も、v1 の中で許す。古い Renderer では、広げた値を持つフィールドだけが規則 4 のとおり無効になり、文書全体は失敗しない（2026-12-16 改訂）
7. **minRenderer**: 文書が必要とする `@8sk-tty/distill` の最低バージョン（semver）。判定は Renderer が行う（schema パッケージは Renderer の版を知らない。`safeParseDocument` には `rendererVersion` を引数で渡せる）。満たさない場合は「Distill 0.2 以上が必要」の帯を出し、分かる範囲で描画する。2パッケージの版は Changesets で揃える
8. **検証の分担**: 読み込み時に、id の重複、`dataset` の参照先の有無、chart の `x` / `series` と table の `columns` / `defaultSort` が列にあるか、を確かめる（chart は参照エラーで代替表示、table は未知・重複のキーを取り除いて警告し、残りで描画する。厳格モードではどちらもエラー）。描画時に、ref の `sourceKey` に対応する resolver があるか、resolver の返した行の値が列の型に合うか、を確かめる。どの失敗でも文書全体は失敗させない（id の重複は該当する両方のブロック、参照エラーはそのブロックだけを代替表示にする）
   - id の重複の root の例外（2026-12-12 追記。2026-12-11 の確認事項で、実装の挙動を書き足すもの）: root の id がほかのブロックと重複しても、root は代替表示にしない。`duplicate_id` の診断を出して子ごと残し、同じ id を持つ root 以外のブロックを代替表示にする（root を代替表示にすると文書全体が見えなくなるため）。root 以外のブロックは、コンテナでも子ごと代替表示にする（D-3 の「自身の意味の誤りで子ごと代替表示にしない」の例外）。重複の判定は意味の検証の前の木で行う。構造の誤りで代替表示になった要素はその id だけを数え（中のブロックは数えない）、重複で代替表示になるコンテナの子孫の id は数える。すでに代替表示の要素には `duplicate_id` を出さない
9. **x-\***: `x-` で始まるキーは、文書・ブロック・データセット・列に置けて、ライブラリは無視する（警告も出さない）。Zod では表現しきれないので、生成した JSON Schema に `patternProperties` を後から足す
10. **Zod と Ajv の一致**: 比べるのは構造の検証（型・必須・未知のキー・`x-*` の置き場所・null 許容）だけ。すべてのテスト用 JSON で、厳格モードの Zod と公開する JSON Schema（Ajv）の判定が一致することをテストする。JSON Schema で表せない検証（id の重複、列の参照、セルの型）は意味の検証として別にテストする。カスタムブロックの props は `z.toJSONSchema` で表せる範囲だけを出力し、refine などの表せない制約は実行時の Zod の検証だけで行う
11. **スキーマファイル**: 最新の `v1.json` と、版ごとに固定した `v1.0.0.json` などを公開する。`$schema` の URL は `https://8sk-tty.github.io/distill/schema/v1.json`
12. **前方互換のテスト**: 未知のブロック、未知のコンテナを root に持つ文書、`id` の無い子と正常な兄弟、未知の `type` のデータセットとそれを参照するブロック・参照しない兄弟、未知の chartType、中身のある `filters`（正しい形のもの）、既知ブロックの未知のキー、をそれぞれ含む JSON が、代替表示つきで描画できること。あわせて、形の不正な `filters` と `x-*` を持つ filter が、厳格モードでエラーになり、寛容な検証では無視されること

### B. 型の最終形
表記は TypeScript。v0.2 で足す型と規則は D に書く（2026-12-10 改訂）。`?` は省略可能。Zod で定義し、型は `z.infer` で出す。「v0.x で反映」は、型は v0.1 から受け付け、描画に使い始めるフェーズを示す。

#### 文書
```ts
type DistillDocument = {
  $schema?: string;
  version: "1";
  minRenderer?: string;                 // semver（例 "0.2.0"）
  meta: Meta;
  datasets?: Record<string, Dataset>;   // 省略時は {}
  root: ContainerBlock;                 // v0.1 は grid か switch
  filters?: Filter[];                   // 型は v0.1 で定義。描画への反映は v0.2。v0.1 は受け付けて無視し、警告
  // theme は v0.2 で省略可能フィールドとして追加（2026-12-10 改訂: D 参照）
  [k: `x-${string}`]: unknown;
};

type Meta = {
  title: string;
  subtitle?: string;
  generatedAt?: string;   // オフセット付き ISO 8601
  locale?: string;        // BCP 47。優先順位は locale prop ＞ meta.locale
  currency?: string;      // ISO 4217。優先順位は format.currency ＞ meta.currency
  timezone?: string;      // IANA 名。既定 "UTC"
  // period / author / tags / confidentiality は v0.2 で追加（2026-12-10 改訂: tags は入れない。D 参照）
};

// 本 ADR で確定（設計書 1章の例と 6章から）。v0.2 では省略可能フィールドだけを足す
type Filter = {
  id: string;
  type: "select" | "multi_select" | "date_range" | "search";
  label?: string;
  options?: string[];                                  // select / multi_select 用
  bindings: { dataset: string; field: string }[];
};
```

#### データセットと列
```ts
type Dataset =
  | { type: "inline"; columns: Column[]; rows: Row[]; [k: `x-${string}`]: unknown }
  | { type: "ref"; sourceKey: string; columns: Column[]; [k: `x-${string}`]: unknown }    // 列定義は ref でも必須
  | { type: "url"; [k: string]: unknown };   // v0.5 の予約。v0.1 は使えないデータセットとして扱い、参照するブロックを代替表示（2026-12-12 訂正: 版はロードマップに合わせる）

type Column = {
  key: string;
  label?: string;                      // 省略時は key
  type: "string" | "number" | "boolean" | "date" | "datetime";
  format?: Format;
  align?: "left" | "center" | "right"; // 本 ADR で確定。省略時は number が right、他は left
  unit?: string;
  [k: `x-${string}`]: unknown;
};

type Row = Record<string, string | number | boolean | null>;   // 列の key を名前にする
```
- 値の表現: date は `YYYY-MM-DD`（タイムゾーン変換しない暦日）、datetime はオフセット付き ISO 8601（`meta.timezone` で表示）、number は JSON の数値、欠損は `null`
- 行の扱い（本 ADR で確定。inline と resolver の行で同じ）: 列のキーが無いセルは `null` と同じ欠損として扱う。列定義に無いキーは無視する（警告なし）。値が列の型に合わないセル（number 列の文字列、不正な日付など）は欠損として表示し、警告を出す。セルの型はスキーマの構造の検証では見ない（5万行規模の文書を読み込み時に全件検査しないため）。表示は列の型ごとの整形で行い、欠損は「—」
- transform（v0.3）は後から足す。url データセットは v0.1 で type を予約し、中身の型は v0.5 で定義する（2026-12-12 訂正: 版はロードマップに合わせる）（2026-12-10 改訂: D 参照）

#### 整形（format）
Intl に渡すオプションのうち、許可したキーと値の範囲だけを受け付ける。範囲外は警告して既定値で描く（描画を落とさない）。本 ADR で確定:
```ts
type Format = {
  style?: "decimal" | "percent" | "currency" | "unit";
  currency?: string;                    // ISO 4217
  unit?: string;                        // Intl の単純単位（例 "kilogram"）
  notation?: "standard" | "compact";
  signDisplay?: "auto" | "always" | "exceptZero" | "never";
  minimumFractionDigits?: number;       // 0〜20 の整数
  maximumFractionDigits?: number;       // 0〜20 の整数
  useGrouping?: boolean;
  dateStyle?: "full" | "long" | "medium" | "short";   // date / datetime 用
  timeStyle?: "full" | "long" | "medium" | "short";   // datetime 用
};
```
- 組み合わせの扱い: 個々の値が範囲内でも、Intl が受け付けない組み合わせ（最小桁数＞最大桁数など）や、`style: "currency"` で `format.currency` も `meta.currency` も無い場合は、その値を既定の整形（数値は `decimal`、日付は `medium`）で描いて警告する。`style: "unit"` で `unit` が無い場合も既定の整形にする。date 列に付いた `timeStyle` は無視して警告する。厳格モードでは、文書だけで判定できる組み合わせ（桁数の大小、currency・unit の有無、date 列の `timeStyle`）をエラーにする
- 優先順位: `series.format` ＞ 列の `format` ＞ 既定。チャートの y 軸は先頭の系列で決まった整形を、x 軸は `x` の列の整形を使う

#### ブロックの共通フィールド
```ts
type BlockBase = {
  id: string;                           // 文書内で一意、空文字不可
  type: string;                         // 判別キー
  title?: string;
  description?: string;
  dataset?: string;                     // datasets のキー
  layout?: Layout;
  visibility?: ("dashboard" | "report" | "slides")[];   // 省略時はすべて。"slides" は v0.1 で予約
  print?: PrintOptions;
  props?: unknown;                      // 種類ごとに定義
  // source / footnote は v0.3、when は v0.5 で追加（2026-12-12 訂正: 版はロードマップに合わせる）
  [k: `x-${string}`]: unknown;
};

type ContainerBlock = BlockBase & { children: Block[] };   // 入れ子はスキーマ上 v0.1 から許可（再帰）

type Layout = {
  colSpan?: number;                     // 1〜12 の整数。省略時は 12
  narrow?: LayoutOverride & { hidden?: boolean };   // v0.2 で反映
  medium?: LayoutOverride & { hidden?: boolean };   // v0.2 で反映
  dashboard?: LayoutOverride;
  report?: LayoutOverride;
  slides?: LayoutOverride & { template?: "cover" | "hero" | "two-column" | "kpi-chart" };  // v0.4 で反映（2026-12-12 訂正: 版はロードマップに合わせる）
  // rowSpan / minHeight は v0.3 で追加（2026-12-12 訂正: 版はロードマップに合わせる）
};
type LayoutOverride = { colSpan?: number; order?: number };   // order は v0.2 で反映

type PrintOptions = {
  maxRows?: number;        // table だけが使う。0 以上の整数、既定 500。v0.1 で反映
  breakBefore?: boolean;   // 全ブロック。v0.2 で反映
  keepTogether?: boolean;  // 全ブロック。v0.2 で反映
};
```
- layout の優先順位: narrow / medium ＞ モード別（dashboard / report）＞ 基本の colSpan
- 実際の幅は設計書 9章の対応表で決める。report の流し込みでは、半分幅のブロックを前から2つずつ組にし、余った1つは半分幅のまま左に寄せる
- モードごとの表示切替は `visibility` で行い、`hidden` は narrow / medium だけが持つ

#### v0.1 のコンテナ
```ts
type Grid = ContainerBlock & { type: "grid"; props?: { columns?: 12 } };
// v0.1 の描画は2階層まで（grid の中や switch の候補の中の grid）。3階層以上は v0.2（2026-12-10 改訂: 撤回。D-3 参照）

type Switch = ContainerBlock & {
  type: "switch";
  props: {
    control: "tabs" | "select" | "segmented";   // segmented は予約。受け取ったら tabs で描画し警告
    label?: string;
    printAs?: "all" | "current" | "hide";       // 既定は tabs かつ候補5個以下なら all、それ以外は current
    defaultValue?: string;                      // 候補の id。省略時は先頭
  };
};
// 候補名は子の title（無ければ id）。子の colSpan は無視する
```
stack・section（v0.2）、repeat（v0.6）は新しいブロック種別として足す。（2026-12-12 訂正: 版はロードマップに合わせる）

#### v0.1 のブロック
```ts
type KpiGrid = BlockBase & { type: "kpi_grid"; props: { items: KpiItem[] } };
type KpiItem = {
  label: string;
  value: number | null;
  format?: Format;
  sentiment?: "positive" | "negative" | "neutral";   // 本 ADR で確定。省略時は neutral
  comparisons?: Comparison[];                         // v0.1 は先頭の1件だけ表示
  // sparkline / target は v0.3 で追加（2026-12-12 訂正: 版はロードマップに合わせる）
};
type Comparison = {
  label?: string;
  value: number;
  kind: "relative" | "absolute";
  format?: Format;                                    // 無いとき: relative は符号付き % 小数1桁、absolute は項目の format（符号付き）
  sentiment?: "positive" | "negative" | "neutral";    // 無ければ項目の sentiment
};

type Chart = BlockBase & {
  type: "chart";
  dataset: string;                          // v0.1 は inline だけ（ref は読み込み時の検証で拒否）
  props: {
    chartType: "bar" | "line" | "area"
      | "pie" | "donut"                                  // v0.3 で反映（予約）（2026-12-12 訂正: 版はロードマップに合わせる）
      | "scatter" | "heatmap" | "funnel" | "waterfall";  // v0.4 で反映（予約）（2026-12-12 訂正: 版はロードマップに合わせる）
    // 予約の値は、反映前の Renderer では代替表示にして警告する
    x: string;                              // 列の key。データから推測しない
    series: { field: string; label?: string; format?: Format }[];   // 1件以上
    stacked?: boolean;                      // 本 ADR で確定。既定 false
    // 複合グラフ・二軸・参照線・注釈は v0.3 で追加（2026-12-12 訂正: 版はロードマップに合わせる）
  };
};

type Table = BlockBase & {
  type: "table";
  dataset: string;
  props?: {
    columns?: string[];                     // 本 ADR で確定。表示する列の key と順番。省略時・空配列は全列
    defaultSort?: { field: string; dir: "asc" | "desc" }[];   // 本 ADR で確定。表示する列だけを指せる
    // 列固定・合計行・mobile は v0.2、グループ化・条件付き書式は v0.3 で追加（2026-12-12 訂正: 版はロードマップに合わせる）
  };
};

// table の規則: columns・defaultSort・state.sort[table の id] は、描画や resolver の呼び出しの前に同じ規則で整える
// （未知・重複のキー、表示しない列を指す並び替えを取り除いて警告）。
// 並び順は整えた state.sort ＞ defaultSort。画面と印刷用ツリーは同じ並び順を読む

type Insight = BlockBase & { type: "insight"; props: InsightProps };
type InsightProps = {
  summary: string;
  highlights?: { text: string }[] | null;   // 文書側は省略も null も受け付ける
  concerns?: { text: string }[] | null;
  // refs は v0.3、claims は v0.6 で追加（2026-12-12 訂正: 版はロードマップに合わせる）
};

type Markdown = BlockBase & { type: "markdown"; props: { content: string } };   // content の名前は本 ADR で確定
// 生 HTML は無効。画像は不可。リンクは http / https / mailto のみ

type Custom = BlockBase & { type: "custom"; name: string; props?: unknown };
// props は defineBlock で登録した Zod スキーマで検証する。未登録の name は代替表示
```
page_break（v0.2）、callout・image・divider（v0.3）は新しいブロック種別として足す。（2026-12-12 訂正: 版はロードマップに合わせる）（2026-12-10 改訂: D 参照）

- KPI の比較（2026-12-09 修正）: `kind: "relative"` の `value` は比率で書く（0.124 = 12.4%）。`format` が無いときは項目の format ではなく、符号付きの % 小数1桁（`{ style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" }`）で描く。項目の format（通貨や件数）で比率を描くと意味が変わるため。`kind: "absolute"` は項目の format で描き、項目の format が `signDisplay` を指定していなければ `signDisplay: "exceptZero"` を足して符号を付ける（これも修正前の「項目の format」からの変更）

#### insight 用スキーマ（`insightSchema`）
LLM の厳格な構造化出力モードで通る形で出力する。形は v0.1 で次のとおり固定し、`InsightProps` から自動では作らない（文書側に後から足す refs / claims を、生成側の必須キーにしないため）。
```ts
// 全項目必須、値が無いときは null、ルートと各 { text } で追加プロパティ禁止（additionalProperties: false）
type InsightGeneration = {
  summary: string;
  highlights: { text: string }[] | null;
  concerns: { text: string }[] | null;
};
```
- 生成側の形を変えるときは、別の名前（例 `insightSchemaV2`）で新しく出し、既存の `insightSchema` は変えない
- テスト: OpenAI と Claude の構造化出力の制約（全項目 required、additionalProperties: false、対応するキーワードだけを使う）を満たすこと。生成結果を `{ id, type: "insight", props }` に包んで文書の検証に通すこと

#### Renderer 側の公開型（v0.1 で固定）
スキーマではないが、文書と一緒に利用者のコードが依存するので、ここで固定する。後のフェーズでは省略可能なフィールドだけを足す（2026-12-10 改訂: あわせて、`ResolverQuery.purpose`・`ResolvedCondition` の `op`・filter の `type`・Renderer の `colorScheme` prop（M3 で足す。ADR 0004 R2 の `"auto"`）の列挙値も増えることがある。これらの分岐には既定の枝を置く。D-1 参照）。（2026-12-12 改訂: `onError` に届く `DistillErrorEvent` の `kind` も増えることがある。v0.2 で CSV 書き出しの失敗を `"export"` として足した。ホストの `kind` の分岐には既定の枝を置く）。
```ts
interface BlockComponentProps<P> {
  block: { id: string; type: string; title?: string; description?: string; dataset?: string; props: P };
  data?: DatasetState;            // kind, status, columns, total。行は inline と print が rows、ref が getRow(i)（2026-12-08 改訂）
  mode: "dashboard" | "report" | "slides";
  target: "screen" | "print";
  tier: "narrow" | "medium" | "wide" | "print";
  format: Formatters;             // Intl のラッパー
  reportSettled(status: "success" | "empty" | "error"): void;
}

interface DistillState {
  switch: Record<string, string>; // switch の id → 選択中の候補 id
  sort: Record<string, { field: string; dir: "asc" | "desc" }[]>;
  filters?: FilterState;          // v0.2
}

type Resolver = (q: {
  sourceKey: string; page: number; pageSize: number;
  sort?: { field: string; dir: "asc" | "desc" }[];
  purpose: "screen" | "print"; signal: AbortSignal;
  // filters は v0.2 で省略可能フィールドとして追加
}) => Promise<{ rows: Row[]; total: number }>;
```
- ページ番号方式の要求と応答（`total` 必須）は変えない。v0.3 のカーソル方式（`cursor` / `nextCursor`）は、ページ番号方式とは別の分岐（またはデータセット側で選ぶ別の取得方式）として足し、既存の型の意味を変えない（2026-12-12 訂正: 版はロードマップに合わせる）（2026-12-10 改訂: D 参照）

### C. フェーズごとの扱いのまとめ
| 区分 | 対象 |
|---|---|
| v0.1 で型を定義し、v0.1 で反映 | 上記 B のうち「v0.x で反映」の注記が無いもの |
| v0.1 で型を定義し、後で反映 | layout.narrow / medium / slides、order、print.breakBefore / keepTogether、visibility の "slides"、control の "segmented" |
| v0.1 で型を定義し、受け付けて無視（警告）。v0.2 で反映 | filters |
| 後のフェーズで省略可能フィールドとして追加 | meta の period / author / tags / confidentiality、theme、source / footnote、when、layout の rowSpan / minHeight、KPI の sparkline / target、chart の拡張、table の拡張、insight の refs / claims、transform（2026-12-10 改訂: D 参照） |
| 後のフェーズで新しいブロック種別として追加 | stack、section、page_break（v0.2）、callout、image、divider（v0.3）、repeat（v0.6）（2026-12-12 訂正: 版はロードマップに合わせる）（2026-12-10 改訂: D 参照） |
| v0.1 で列挙値を予約し、後で反映 | chartType（pie / donut は v0.3、scatter / heatmap / funnel / waterfall は v0.4）、データセットの type（url、v0.5）（2026-12-12 訂正: 版はロードマップに合わせる） |

未対応の機能の扱い（2026-12-08 追記）：v1 として正しいが、その版の Renderer がまだ描けないもの（予約した chartType の値、`url` データセット、v0.2 より前の `filters`、`control: "segmented"`、`mode: "slides"`）は、schema パッケージでは診断を出さない。代替表示や警告は Renderer が出す。schema パッケージは v1 の形の検証に徹し、Renderer の版ごとの対応状況を持たない。

列挙値の追加について：古い Renderer は新しい値を知らないので、その値を持つブロックやデータセットだけを代替表示か無効にする（規則 A-2〜A-4）。これを v1 の中で許す変更に含める（規則 A-6）。予定済みの値は上の表のとおり v0.1 で予約し、予定外の値を足す場合も同じ扱いにする。

### D. v0.2 の追加（2026-12-10 改訂）
v0.2 で足す型と規則。スキーマの変更はどれも規則 A-6 の範囲（省略可能なフィールドの追加、新しいブロック種別の追加、列挙値の追加）に収める。Renderer 側の型の変更は、B の「Renderer 側の公開型」の 2026-12-10 改訂の範囲（省略可能なフィールドの追加と、名前を挙げた列挙値の追加）に収める。ここに書いた既定値は公開した時点で v1 の中では変えられないので、既定値は D-2 の表にまとめる。真偽値のフィールド（`cover` / `pageNumbers` / `csv` / `numbered`、Renderer の `csvExport`）に後から選択肢を足すときは、型を変えずに隣に別のフィールドを足す（例 `pageNumberPosition`）。D の機能を使う文書は `minRenderer: "0.2.0"` を書くことを勧める（0.1 の Renderer では section が中身ごと 1 つの代替表示になり、`page_break` も「未知のブロック」として見える）。CLI と Playground は、D の機能を使っていて `minRenderer` が無い文書に警告を出す。

「2026-12-12 改訂」の印を付けた D の規則は、0.2 の公開前に変える。0.2 は未公開で、これらの規則に依存する保存済みの文書・Renderer はまだ無い（既定値が固定されるのは公開した時点。D-2）。スキーマの形は変えない（A-6 の範囲）。印の「W1」〜「W3」は M2 の第 2 段階の計画の項目（2026-12-12 に利用者が承認）、「指摘 n」はレイアウト実装のコードレビューの指摘の番号、「決定 n」はその実装中に決めた事項の番号で、どれもリポジトリに含めない作業記録にある。

文字数はすべてコードポイントで数える（Zod は `[...s].length` の refine で実装し、JSON Schema の `maxLength` と一致させる。サロゲートペアの文字を含むテスト用 JSON で一致を確かめる）。

#### D-1. 型
```ts
// 文書（省略可能なフィールドの追加）
type DistillDocument = { /* B のとおり */ report?: ReportOptions };
type ReportOptions = {
  cover?: boolean;         // 既定 false。true で印刷の先頭に表紙（meta から作る）
  pageNumbers?: boolean;   // 既定 false。true で印刷の各ページにページ番号（D-4 の「ページ番号」）
};
// ReportOptions は x-* を置ける場所に含めない（規則 A-9 のまま）。未知のキーは規則 A-4・A-5 のとおり

type Meta = {
  /* B のとおり */
  period?: { from: string; to: string };   // どちらも YYYY-MM-DD で両端を含む。from ≦ to
  author?: string;                         // 1〜100 文字
  confidentiality?: string;                // 1〜100 文字。表紙に出す（例「社外秘」）
  // tags は入れない（用途が決まっていない）
};
// author と confidentiality は制御文字（C0・C1）、改行（U+2028・U+2029 を含む）、双方向の制御文字（U+061C・U+200E・U+200F・U+202A〜U+202E・U+2066〜U+2069）を含まない（JSON Schema の pattern で表し、Zod の正規表現にも u フラグを付けて Ajv と一致させる）
// 日付が暦に無い（例 2026-02-30）か from ＞ to のときは period を無視し、意味の検証として period_invalid を出す（寛容な検証では警告、厳格モードではエラー）

type Filter = {
  /* B のとおり */
  defaultValue?: FilterValue;              // 形は type ごと
};
type FilterValue =
  | string                            // select・search
  | string[]                          // multi_select
  | { from?: string; to?: string };   // date_range（YYYY-MM-DD、片側だけも可。未知のキーは不可）
// FilterValue は schema パッケージで定義し、react パッケージは再び export する。この union に合わない値（例 5）は構造の誤りで、Zod と Ajv の一致の比較に含める

// コンテナ（新しいブロック種別）
type Stack = ContainerBlock & {
  type: "stack";
  props?: {
    direction?: "vertical" | "horizontal";          // 既定 vertical
    gap?: "none" | "sm" | "md" | "lg";              // 既定 md
    align?: "start" | "center" | "end" | "stretch"; // 既定 stretch
  };
};
// 子の colSpan は無視する。horizontal は子を等分の幅で 1 行に並べ（折り返さない）、narrow では縦に並べる。report の流し込みでも等分の幅

type Section = ContainerBlock & {
  type: "section";
  props?: { numbered?: boolean };   // 既定 true
};
// 見出しは title。子は grid と同じ 12 列グリッドで並べる（report の流し込みの組み方も grid と同じ）

// ブロック（新しいブロック種別）
type PageBreak = BlockBase & { type: "page_break" };
// props のフィールドは無い。props を書いた場合は未知のキーと同じ扱い（寛容な検証では無視して警告、厳格モードではエラー）

// table の props（省略可能なフィールドの追加）
type TableProps = {
  /* B のとおり */
  totalRow?: { label?: string; values: Record<string, string | number | null> };   // label の既定は「合計」（en は "Total"）
  frozenColumns?: number;           // 0 以上の整数、既定 0
  mobile?: "scroll" | "cards";      // 既定 "scroll"
  csv?: boolean;                    // 既定 true。Renderer が書き出しを有効にしたときだけ意味を持ち、false でこの表だけ止める（D-6）
};
```

Renderer 側の公開型（省略可能なフィールドと列挙値の追加）:
```ts
type FilterState = Record<string, FilterValue>;   // filter の id → 値

interface DistillState { /* B のとおり */ filters?: FilterState }

type ResolvedCondition =
  | { field: string; op: "eq"; value: string | number }
  | { field: string; op: "in"; value: (string | number)[] }
  | { field: string; op: "range"; value: { gte?: string; lt?: string } }   // 下端を含み上端を含まない
  | { field: string; op: "contains"; value: string };   // 大文字小文字を区別しない
type ResolvedFilter = {
  id: string;
  type: Filter["type"];
  conditions: ResolvedCondition[];   // 1 つの filter の中の conditions は OR、filters どうしは AND
};

interface ResolverQuery {
  /* B のとおり */
  purpose: "screen" | "print" | "export";   // "export" を追加（D-6）
  filters?: ResolvedFilter[];   // 取りにいくデータセットに結びついた、値のある有効な filter だけ。無ければ省略
}

// DistillRenderer の props（追加）
csvExport?: boolean;   // 既定 false。true で表の CSV の書き出しを出す（D-6）
```
- `op` と filter の `type` と `purpose` は v1 の中で値が増えることがある（filter の `type` は規則 A-6、`op` と `purpose` は B の 2026-12-10 改訂）。resolver 側の分岐には既定の枝を置き、知らない値は断る（安全な側に倒す）。断ったときは、通常の resolver の失敗と同じ代替表示になる。新しい filter の type を使う文書には `minRenderer` を勧める。網羅的な switch（`never` の検査）は 0.2 で型が広がってコンパイルできなくなるので、0.2.0 の changeset に書く
- `value` の形: string 列は文字列、number 列は数値。`range` は date 列でも datetime 列でも `{ gte?, lt? }` の 1 つの形にする。date 列は YYYY-MM-DD で、`lt` は選んだ終わりの日の翌日。datetime 列は `meta.timezone` での日の境界を、オフセット付き ISO 8601 の時刻にしたもの
- `field` は文書が書いた列のキーで、Renderer は結びつけの検査を通ったものだけを送る。それでも resolver は `field`（既存の `sort[].field` も）を `sourceKey` ごとの許可リストで実際の列に対応づけ、SQL などに直接埋め込まない。値はパラメータで渡し、`contains` を LIKE で実装するときは `%` `_` とエスケープ文字をエスケープする。フィルタは認可の境界ではない（何を見せてよいかは resolver が決める、ADR 0001）。README に書く
- 診断のコードの置き場所: `filter_duplicate_id` / `filter_binding_invalid` / `filter_default_invalid` / `period_invalid` は schema パッケージの `DiagnosticCode`、`filter_state_unknown` / `filter_state_invalid` は Renderer の診断のコード。filter の id はブロックの id とは別の名前空間。`filter_state_*` は、検査で値を捨てた状態の変化ごとに `diagnostics` イベントで送る（同じ id の同じ警告は 1 回にまとめる）

#### D-2. 既定値の一覧
| 対象 | 既定値 |
|---|---|
| `report.cover` / `report.pageNumbers` | false / false（v0.1 の文書は今までどおり印刷される） |
| `stack.props` | direction vertical、gap md、align stretch |
| `section.props.numbered` | true（LLM が見出しに「1.」などを書くと番号が重なる。生成側の説明に「見出しに番号を書かない」と書く） |
| `table.props.totalRow.label` | 「合計」（locale に合わせる） |
| `table.props.frozenColumns` | 0 |
| `table.props.mobile` | "scroll" |
| `table.props.csv` | true（ただし Renderer の `csvExport` の既定が false なので、何もしなければ書き出しは出ない。画面だけで、印刷には出さない） |
| `print.breakBefore` | 一部のトップレベルの section は true、それ以外は false（表の下の「`print.breakBefore` の既定」） |
| `print.keepTogether` | false |

`print.breakBefore` の既定（2026-12-12 改訂、W3 (c)、決定 9・12）:
- トップレベルの section（D-4）を、印刷で描画されるものだけ印刷の順に数える（半分幅のものも数える）。代替表示になった section は数えず、既定の改ページもしない
- 2 つ目以降のうち、宣言した幅（report の上書き、無ければ基本の `colSpan`）が全幅（7 以上か指定なし）で、かつ全幅の列にあるものは true。それ以外は false
- 半分幅の `colSpan` を持つ switch の候補や縦並びの stack の子は、印刷で全幅になっても既定では改ページしない。半分幅の列の中の section も同じ
- 既定が false の section も、`print.breakBefore: true` を書けば改ページする

`print.breakBefore` は B にある既存のフィールドで、既定値を書いていなかった。0.1 の Renderer はこのフィールドを使っておらず、section も新しい種別なので、この既定値を決めても v0.1 の文書の印刷結果は変わらない（規則 A-6 の範囲）。

#### D-3. root と入れ子
- root は今までどおり `grid` か `switch` だけ。`stack` と `section` は root に置けない。理由: 0.1 の Renderer が 0.2 の文書を開いたとき、未知の種別になるのが木の一部だけで済み、文書全体が代替表示にならない（ただし section の中身は 0.1 では見えない。上の `minRenderer` の勧めを参照）
- `stack` / `section` を root に置いた文書: 厳格モードではエラー（`root_not_container`）。寛容な検証でも同じコードで、規則 A-2 のとおり文書全体を 1 つの代替表示にする。メッセージは「root は grid か switch」とする（root に置ける種別と、コンテナの種別は別の集合として持つ）
- `stack` と `section` はコンテナとして grid と同じ扱いにする。自身の不正なフィールドだけを取り除いて子は描画し、自身の意味の誤りで子ごと代替表示にしない
- 入れ子の深さの上限は 32（`MAX_NESTING_DEPTH`、0.1 から実装済み）。それより深いブロックは `block_invalid` で代替表示にする。v0.2 の Renderer は深さ 6 まで試験する（B の「3階層以上は v0.2」は撤回）

#### D-4. section の規則
- **トップレベル**: 祖先に section も横並びの stack（書かれた `direction` で判断し、tier では変えない）も無い section。grid・縦並びの stack・switch の候補の中は含む
- **番号**: section だけを数えて 1、1.1、1.1.1 …と振る。モードと、画面か印刷かごとに、読み込んだ木から決める。tier（画面幅）や switch の選択では変えない
  - 数える順は、そのモードが表示する順にする: report モードは `layout.report.order`、dashboard モードは `layout.dashboard.order` で番号を振り直す。`narrow` / `medium` の `order` と `hidden` では番号を変えない。印刷は例外で、dashboard モードで描画した文書でも、どの経路でも、そのモードの `order` ではなく `layout.report.order` の順で振る（2026-12-12 改訂、W3 (d)、決定 5・8）
  - 何も描画しないブロック（下）は、それが section なら数えず、中の section も数えない（`visibility` で除かれた section、空の section、実際に使う `printAs` が `"hide"` の switch の中の section など）。narrow の `hidden` では番号を詰めない（2026-12-12 改訂、W3 (a)）
  - `numbered: false` の section と `title` の無い section は番号を持たず、数えない。その子の section は、番号を持つ最も近い祖先の下で数える
  - switch の候補どうしは同じ位置から番号を振り、switch の次の兄弟は、候補の中で一番多く数えた分の次から振る。`printAs: "all"` で印刷すると同じ番号が並ぶが、そのまま出す
  - 代替表示になった section は、生の `title` が空でない文字列で、生の `props.numbered` が false でなければ数える。空の section の規則は当てはめない。ただし祖先が何も描画しない場合は数えない
- **見出しの階層**: 見出しを出す section の深さで決める。h2 から始め、1 段ごとに 1 つ下げ、h6 で止める。section の中のブロックの見出しは、その section の見出しの 1 つ下
- **何も描画しない**: 次のどれかに当たるブロック。入れ子は内側から順に判定する。代替表示になったブロックは、どれにも当たらない。これとは別に、画面では、その tier の `hidden` で除かれるもの（それで中身が無くなったコンテナを含む）も、その tier では要素・枠・候補を取らない（番号には使わない）（2026-12-12 改訂、W3 (a)、指摘 2・3・4）
  - そのモードの `visibility` で除かれる
  - grid・stack（縦並びも横並びも）・section で、`page_break` でも何も描画しないものでもない子が 1 つも無い（子が無い場合を含む）
  - switch で、出せる候補（`page_break` でも何も描画しないものでもない子）が 1 つも無い
  - report モードの画面とすべての印刷で、実際に使う `printAs`（指定、無ければ既定）が `"hide"` の switch
  - dashboard モードの画面の `page_break`
- **`printAs` の既定の候補数**: B の `printAs` の既定で数える候補は、`page_break` と何も描画しない子を除いたもの。tier の `hidden` では数を変えない（2026-12-12 改訂、W3 (a)）
- **空の section**: 何も描画しない section は、見出しも番号も出さず、数えない（モードと、画面か印刷かで決まり、画面幅には依存しない）。tier の `hidden` で子がすべて隠れた場合は、その tier で見出しを隠すが番号は詰めない。中の `page_break` は次の項に従う
- **何も描画しないものの扱い**: 要素を作らず、横並びの枠もグリッドのセルも取らず、report の画面にも破線を出さない。何も描画しないブロックに書いた `print.breakBefore` は効かない（中の `page_break` は次の項のとおり）（2026-12-12 改訂、W3 (a)、指摘 4）
  - 印刷では、何も描画しない grid・stack・section・switch が `page_break` を含むとき、その位置で改ページを 1 つ求める。直接の子でも、入れ子の grid・stack・section や、実際に使う `printAs` が `"all"` の switch の候補の中にあっても同じ。`visibility` で除かれたブロックの中のもの、実際に使う `printAs` が `"current"` か `"hide"` の switch の中のもの、switch の候補そのものである `page_break` は数えない（2026-12-12 改訂、W3 (a)、指摘 2・4）
    - このコンテナが grid・縦並びの stack・section の直接の子のとき、「その位置」は書いた位置で決め、コンテナ自身の `order` は無視する。何も描画しないものを除いた兄弟を印刷する順に並べ、このコンテナより前に書かれたその兄弟が n 個なら、並べた順の n 個目の後（0 個なら先頭の前）になる。このコンテナは `order` の枠を取らないので、描画するブロックの並びを動かさない（2026-12-12 改訂）
  - 何も描画しない switch の候補は出さない（見出しだけを残さない）。実際に使う `printAs` が `"all"` の印刷では、その候補を見出しごと落とすが、中の `page_break` はその位置で改ページを求める。実際に使う `printAs` が `"current"` の印刷では、選ばれていない候補は何の効果も持たない（2026-12-12 改訂、W3 (a)、指摘 3）
- **印刷**:
  1. 前で改ページするのは D-2 の `print.breakBefore` の既定に当たる section と、`print.breakBefore: true` を書いたブロック（何も描画しないブロックを除く）。先頭の section は、その前に section 以外のブロックがあっても改ページしない。表紙（`report.cover`）の後は必ず改ページする。横並びの stack の下にある改ページは、最も外側の横並びの stack の前に繰り上げる（下の「横並びの stack の下の改ページ」。2026-12-12 改訂、W3 (b)、指摘 1）
  2. 入れ子の section は改ページせず流し込む（`print.breakBefore: true` を書けば改ページする）
  3. 見出しをページの末尾に取り残さない（次の要素と一緒に次のページへ送る）
  4. `keepTogether` のブロックが 1 ページより高いときは、切り取らずにページで分割する
  5. 半分幅 2 つの組がページの境目にかかったら、組ごと次のページへ送る（1 ページより高いときは 4 に従う）
  6. 続けて並んだ改ページ（`page_break` と暗黙の改ページを含む）は 1 つにまとめる。最初のブロックの内容より前と、最後のブロックの内容より後の改ページは何もしない（繰り上げる改ページは、繰り上げた先の位置で判断する。規則 1 の表紙の後の改ページは、これとは別に必ず行う）（2026-12-12 改訂）
  7. 印刷ボタン・`target="print"`・Ctrl+P の 3 つの経路で、レイアウトの規則を同じにする。ただし描画するモードは経路で違い、印刷されるブロックが変わることがある（下の「経路ごとのモード」）（2026-12-12 改訂。改訂前は「印刷ボタン・`target="print"`・Ctrl+P の 3 つの経路で同じ結果にする」）
     - 追補（2026-12-10、C5 の検証結果）: ページ番号と余白の文字だけは例外とし、印刷ボタンと `target="print"` で出す。画面に描画したまま Ctrl+P で印刷する経路では出さない。この経路ではホストの画面も一緒に印刷され（ADR 0003）、`counter(page)` / `counter(pages)` は文書全体を数えるため、ホストのページを含んだ誤った番号になる。表紙（`report.cover`）も同じ理由で、印刷ボタンと `target="print"` でだけ出し、Ctrl+P の経路では出さない（ホストの画面の途中に表紙のページが挟まり、表紙を含めて数える総ページ数とも合わなくなるため。2026-12-12 改訂）。レイアウト（改ページ・見出し・分割）の規則は 3 経路で同じにする（2026-12-12 改訂。改訂前は「レイアウト（改ページ・見出し・分割）は 3 経路で同じにする」）
     - 経路ごとのモード（2026-12-12 改訂）: 印刷ボタンは常に report モードで描画し、`target="print"` と Ctrl+P は Renderer のモードで描画する。`visibility` はその経路のモードで判定するので、`mode="dashboard"` の Renderer で `visibility` を使う文書は、印刷ボタンとほかの 2 経路とで印刷されるブロックが違うことがあり、そこから決まる結果（section の番号、`printAs` の既定の候補数、既定の改ページの数など）も違うことがある。レイアウトの規則のほかの部分は 3 経路で同じ
- **ページ番号**（`report.pageNumbers: true`）: 総ページ数は表紙を含めて数え、表紙には番号を出さない。番号の書式と位置、`confidentiality` を余白にも出すかは Renderer の見た目として決める（文書の意味には含めない）。余白に文字を出す場合は、名前付きページで Distill の印刷だけに効かせ、文字は CSS の文字列のエスケープ（安全な印字可能文字以外を `\HH ` の形にする）を 1 か所の関数で通す。余白のボックスに対応しないブラウザではページ番号を出さない（既知の制約として README に書く）
- **スライド**（描画は v0.4。意味はここで決める）: トップレベルの section 1 つを 1 枚とする。section の外のブロックは、続けて並んだものをまとめて 1 枚にする。入りきらない分は、ブロックの境目で続きの 1 枚（「続き 2/3」）に自動で送る。1 つのブロックだけで入りきらない場合は警告し、自動で縮小しない。表は行で分ける
- **`page_break`**: dashboard の画面では何も描画せず、グリッドのセルも取らない。report の画面では破線を出す（出す位置は下の「report の画面の破線」）。印刷では、dashboard の印刷（`target="print"` を含む）でも、どの経路でもその位置で改ページする。半分幅の組はここで切れる（2026-12-12 改訂、W3 (e)、決定 13）。ここまでは grid・縦並びの stack・section の直接の子の場合で（何も描画しないコンテナの中では、上の「何も描画しないものの扱い」に、横並びの stack の下では、下の「横並びの stack の下の改ページ」に従う）、ほかの位置では次のとおり
  - 横並びの stack（書かれた `direction` で判断）の直接の子: 画面では何も描画しない（枠も破線も取らない）。印刷では、下の「横並びの stack の下の改ページ」のとおり繰り上げる（2026-12-12 改訂、W3 (b)、指摘 1）
  - switch の候補そのもの: 何もしない。一方、候補の中の `page_break` は、その候補が印刷の対象（実際に使う `printAs` が `"all"` ならすべての候補、`"current"` なら選ばれた 1 つ）なら改ページを求める。この非対称は意図したもの（2026-12-12 改訂、W3 (a)）
  - **横並びの stack の下の改ページ**: 横並びの stack（書かれた `direction` で判断）の下で、この節のほかの規則によって改ページを求めるもの（`page_break`、`print.breakBefore: true`、何も描画しないコンテナの中の `page_break`。直接の子を含め、深さは問わない）は、その位置ではなく、最も外側の横並びの stack の前の 1 つの改ページに繰り上げる。行の中や行の後では改ページしない。ほかの規則で効かないもの（switch の候補そのもの、実際に使う `printAs` が `"current"` の switch の選ばれていない候補の中、`"hide"` の switch の中、`visibility` で除かれたブロックの中、何も描画しないブロックに書いた `print.breakBefore`）は繰り上げない（2026-12-12 改訂、W3 (b)、指摘 1）
- **report の画面の破線**: 描画される grid・縦並びの stack・section の直接の子の `page_break` だけに、書いた位置に出す。横並びの stack の直接の子、switch の候補そのもの、何も描画しないコンテナの中のもの、`print.breakBefore` には出さない。画面は印刷の改ページ位置を示さない（横並びの stack の下にある縦並びの stack では、破線は列の中に出るが、印刷は行の前で改ページする）（2026-12-12 改訂、W3 (a)(b)）

#### D-5. フィルタ
- **一致の規則**: filters どうしは AND。select は等しい値、multi_select はどれかに一致。date_range は両端を含み、片側だけも可（date 列は暦日、datetime 列は `meta.timezone` の日の境界で比べる）。search は大文字小文字を区別しない部分一致（`toLowerCase()` で比べ、locale に依存させない。Unicode の正規化はしない）で、結びついた string 列のどれかに一致（OR）。空の値（`""`・`[]`・`{}`、空白だけの search）は絞り込まない
- **結びつけられる列の型**: select / multi_select は string か number（number 列では選択肢を JSON の数値の文法で数値にして比べる。数値にならない選択肢は不正な結びつけ）。date_range は date か datetime。search は string。`url` のデータセットへの結びつけは、schema パッケージでは検査せずに残し（C の「未対応の機能の扱い」）、Renderer が警告して外す
- **絞り込みの対象**: dataset を参照するブロック（chart・table・custom）が絞り込んだ行を受け取る。KPI と insight は絞り込まない。inline のデータセットは Renderer が絞り込み（ADR 0001 で許した「filter」に当たる）、ref のデータセットは resolver に `filters` を渡す。選択肢を省いたときは、結びついた inline のデータセットの値を、最初に現れた順に重複なしで並べて選択肢にする（数値は `String(n)` で文字にする。null と列の型に合わない値は除く。選ぶだけで集計ではない）
- **印刷**: 印刷（`purpose: "print"` を含む）も、検査後の同じフィルタで絞り込む。フィルタがかかっているときは、印刷の先頭にかかっているフィルタの一覧を出す（合計行を隠したことが紙でも分かるように）
- **合計行**: 文書に書いた値をそのまま出す（ライブラリは合計しない、ADR 0001）。そのデータセットに有効で空でない filter が 1 つでも結びついている間は、値が合わなくなるので合計行を隠す。CSV には含めない。`label` は表示している最初の列に出し、`values` にその列のキーがあっても使わない。値には列の整形（format）を当て、列の型に合わない値は欠損として出す。印刷で `maxRows` により行を打ち切っても合計行は出す（文書に書いた全体の合計なので）
- **状態の決め方**:
  - 制御しない場合（`state` を渡さない）: 最初に描画するときだけ、filter の id ごとに `defaultState.filters` ＞ `filter.defaultValue` で決め、あとは Renderer が持つ
  - 制御する場合（`state` を渡す）: `state.filters` があればそれが正本で、そこに無い id は値なし（`defaultValue` も使わない）。`state.filters` が無い場合（0.1 のコードなど）は、フィルタだけ制御しない場合と同じに Renderer が持ち、`onStateChange` で知らせる
  - 空の値は「解除した」という正しい状態で、選択肢の検査をしない。`getState` / `onStateChange` は、値のある filter と、解除したが優先順位の低い元（`defaultState.filters` か `defaultValue`）に値がある filter（空の値で返す）を含めて返す
  - 返すのは下の検査の後の値で、検査で値を捨てたことでは `onStateChange` を呼ばない。Renderer が作る `FilterState`（検査後の写しを含む）は、キーを `Object.defineProperty` で定義する（`__proto__` という id でも値を失わない。`parse.ts` のデータセットと同じ）
- **resolver に渡す前の検査**: `state.filters` は URL などから来る信用できない値として扱い、Renderer が次を確かめる。合わない値は捨て（その filter は絞り込まない）、警告を出す。検査は例外を投げず、プレーンでないオブジェクトも受け付けたうえで、プレーンな値に写してから調べる。id の照合は `Object.hasOwn` で行う（`__proto__` などを素通りさせない）
  - 文書に無い id → `filter_state_unknown`
  - 値の形が type に合わない、select / multi_select の値が選択肢に無い、日付が YYYY-MM-DD の正しい日付でない、from ＞ to、search が 200 文字を超えるか制御文字・対になっていないサロゲートを含む → `filter_state_invalid`
  - multi_select は、選択肢に無い要素だけを除き、重複を除いてから、選択肢の数までに限る（残りが無ければ値なし）。`options: []` は選択肢が無いものとして扱う。選択肢の重複（数値にして同じになるもの、例 `"1"` と `"1.0"` を含む）は最初のものだけを使う
  - これは形の検査だけで、resolver 側の安全な扱い（D-1 の `field` と値の扱い）の代わりにはならない
- **読み込み時の検査**（規則 A-8 に追加。schema パッケージが行う）
  - `filter_duplicate_id`: filter の id の重複。重複したものはどちらも使わない
  - `filter_binding_invalid`: 結びつけ先のデータセットや列が無い、列の型が合わない、または選択肢が無く inline のデータセットからも作れない（ref だけに結びついた select / multi_select）。その結びつけを外し、残りが無ければその filter を使わない
  - `filter_default_invalid`: `defaultValue` の形が type に合わない、または選択肢を書いたのにその中に無い。`defaultValue` だけを取り除き、filter は使う。FilterValue の union に合わない値（構造の誤り）でも filter 全体を `filter_invalid` で落とさず、filter 用の修復で `defaultValue` を取り除いて `filter_default_invalid` を出す。union には合うが type に合わない（例 select に配列）、選択肢に無い、は意味の検証
  - どれも寛容な検証では警告、厳格モードではエラー。`totalRow.values` のキーが列に無いときは、既存の `column_not_found` で同じ扱いにする。`totalRow.values` と filter の id の照合も `Object.hasOwn` で行う
  - 厳格モードの新しいエラーで、0.1.0 の厳格モードを通っていた文書が通らなくなる場合がある。どれも v0.1 では無視されていた中身の誤りなので、意図した変更とする。0.2.0 の changeset に、CI で厳格モードを使う利用者向けの破壊的な変更として書く
- `filters_ignored` は 0.2 から出さないが、コードとしては型に残す（診断のコードは足すだけで、消さない）

#### D-6. CSV の書き出し
- 有効にするのは開発者。Renderer の `csvExport`（既定 false）が true のときだけ、表に書き出しのボタンを出す。文書の `table.props.csv: false` はその表だけ止める。文書（バッチや LLM が書いたもの）だけで書き出しを有効にはできない
- ref のデータセットは、`purpose: "export"` で全ページを取りにいく（上限 10,000 行。印刷の `maxRows` とは別）。`"export"` は列挙値の追加（B の「Renderer 側の公開型」の 2026-12-10 改訂）で、`"print"` の意味は変えない。`purpose` を見ていない resolver は書き出しを画面と同じに返すので、`csvExport` を有効にすることが開発者の認可の判断になる。書き出しを記録・禁止したい resolver は `purpose === "export"` を見る（ADR 0001 の認可）
- 取り方（2026-12-12 改訂、W1。改訂前は「空のページが返るか、行の数が `min(total, 10000)` に達したら止める。最後でないページの行が要求した `pageSize` より少ないときは失敗としてファイルを作らない。」）:
  - ページを 0 から順に 1 つずつ取る（並行しない）。`pageSize` は Renderer が決め、v0.1 と同じく約束しない（resolver はどの `pageSize` にも応える）
  - `pageSize` より多い行が返ったページは、まず先頭の `pageSize` 行に切る。下の判定と収集には切った後の行を使う
  - 集めた行の数が、`total`（最後に返ったページの値）と上限（10,000）の小さい方 `min(total, 上限)` に達したら止める。集めた行は常に `min(total, 上限)` までに切る
  - どのページでも（最後のページを含む）、返った行が `min(pageSize, そのページの total − それまでに集めた行数, 上限 − それまでに集めた行数)` より少ないときは、失敗としてファイルを作らない（止まる前に空のページが返った場合も失敗になる）
  - 書き出し中に `total` が減った場合も、新しい `total` で同じ規則を当てる
  - 中断（`signal` の abort、アンマウント）してもファイルを作らない
  - inline のデータセットは上限を当てず、文書にある全行を書き出す（すでに画面に読み込んだデータなので、画面にある行が CSV で欠けないようにする）
    - 追補（2026-12-25、M9。承認済み）: 「全行」は、大きさの上限（`limits`。既定は 100,000 行・2,000,000 セル）で切った後の行を指す。url のデータセットも同じ。切った行は画面にも CSV にも出ず、画面には知らせを出す。CSV の中には注記を入れない
  - ページ番号方式なので、書き出し中にデータが変わると行が重なったり抜けたりする（README に書く）
- ファイル名: ブロックの `title`（無ければ id）から、パスの区切り・制御文字・`<>:"/\|?*` を除き 100 文字までに切ったもの ＋ `.csv`。ref の上限 10,000 行は既定値で、後の版で広げることはある（狭めない）
- 書き出す中身: 表示している列、今の並び順とフィルタ。値は整形しない（ISO の日付、数値そのまま、欠損と列の型に合わない値は空）。UTF-8（BOM 付き）、CRLF、RFC 4180 のクォート。見出しとセルのどちらも、次のどれかの文字で始まる文字列には先頭に `'` を足す（数式として実行させない）: ASCII の `=` `+` `-` `@`、全角の `＝`（U+FF1D）`＋`（U+FF0B）`－`（U+FF0D）`＠`（U+FF20）、小字形の `﹦`（U+FE66）`﹢`（U+FE62）`﹣`（U+FE63）`﹫`（U+FE6B）、マイナス記号 `−`（U+2212）、タブ（U+0009）・CR（U+000D）・LF（U+000A）（2026-12-12 改訂、W2）
  - 追補（2026-12-28、rc.3。PR のマージで承認）: 空白と見えない文字（制御文字、幅の無い空白と結合子）は、記号の前にあっても読み飛ばして判定する。どの列の値でも、途中の `;`・タブ・CR・LF の後に記号が続くところにも `'` を 1 つ足す（区切りが続くときは最後の区切りの直後。`;` やタブで列を分けるソフトは、そこから新しいセルを始めるため）。`-` で始まる行を含む複数行の文章にも `'` が入る
- 上限で打ち切ったときは画面に知らせる。resolver が途中で失敗したときはファイルを作らない

#### D-7. 版の表記の扱い
- この ADR の「v0.x で反映」「v0.x で追加」は 2026-12-08 時点の予定。いつ出すかは `docs/roadmap.md` に従い、この ADR では型の形と互換性の規則だけを決める。D と食い違う B・C の記述には「2026-12-10 改訂」の印を付けた
- `migrate()` は v1.0 では出さない。v2 を出すときに一緒に出す（2026-12-10、ロードマップで確定）

#### D-8. 追補（2026-12-10、v1 の詳細設計 m4・m5 の確認。承認（2026-12-14、ユーザーが一括で承認））
v1 の詳細設計（`docs/design/v1/`）のうち、この ADR の規則に触れるものをここで決める。m4.md・m5.md はこの節を参照し、独自に上書きしない。

- **url データセットの形**（0.5 で反映。B の予約 `{ type: "url"; [k: string]: unknown }` の中身を決める）
  ```ts
  { type: "url"; url: string; format?: "json" | "csv"; columns: Column[]; [k: `x-${string}`]: unknown }
  ```
  - `url` は絶対 URL（`https:` か `http:`）で 2048 文字まで。`format` の既定は `"json"`。`columns` は inline・ref と同じ。
  - `url` か `columns` が無い、または形が違う url データセットは、既存の `dataset_invalid`（構造）で扱う。寛容な検証では警告してそのデータセットだけを使えなくし、参照するブロックは代替表示。厳格モードではエラー。
  - 未知のキー（`x-` 以外）は、inline・ref と同じ未知のキーの扱いにする（寛容な検証では警告して取り除き、厳格モードではエラー）。
  - 予約していた緩い形を狭める変更なので、0.4 までの厳格モードを通っていた url データセットが 0.5 で通らなくなる場合がある。0.4 までの Renderer は url を描画できなかったので、描画できていた文書は変わらない。0.5.0 の changeset に、CI で厳格モードを使う利用者向けの破壊的な変更として書く（D-5 の 0.2.0 と同じ扱い）。
- **url に結びついた filter**（D-5 の改訂）
  - D-5 の「`url` のデータセットへの結びつけは、schema パッケージでは検査せずに残し、Renderer が警告して外す」を 0.5 から改める。url のデータセットは、届いた行を Renderer が inline と同じに絞り込む（ADR 0001 で許した「filter」）。`filters_ignored` と同じく、使わなくなったコードは型に残す。
  - 読み込み時の検査は inline・ref と同じ。結びつけ先の列が url の `columns` に無い、列の型が合わない → `filter_binding_invalid`。
  - 選択肢を省いた select / multi_select が url のデータセットにだけ結びついているときは、ref だけに結びついたときと同じに `filter_binding_invalid` とする。url の行は読み込みの後に届くので、読み込み時に選択肢を作れないため。inline にも結びついていれば、D-5 のとおり inline の値から作る。
  - url の結びつけを schema が検査し始めるので、0.4 までの厳格モードを通っていた文書が通らなくなる場合がある。上と同じ 0.5.0 の changeset に書く。
- **url のデータセットとグラフ**: chart は inline に加えて url のデータセットを参照できる（0.5 から）。ref のデータセットは v1 でも chart では使えない（B の「ref は読み込み時の検証で拒否」を変えない）。そのため、ref のデータセットにかかわるクロスフィルタと repeat は表だけに当てはまる（m5.md・m6.md）。
- **slides の `page_break`**（D-4 の追加）: slides では、grid・縦並びの stack・section の直接の子のとき、その位置で次の 1 枚に送る（スライドの境目）。section の中なら、次の 1 枚はその section の「続き」になる。続けて並んだ `page_break` は 1 つにまとめ、まとまりの先頭と末尾のものは何もしない。switch の候補では何もしない。何も描画しないコンテナの中のものと、横並びの stack の下の扱いは M4 で決める（2026-12-12 訂正: 版はロードマップに合わせる）（2026-12-12 改訂、W3 (a)(b)）。
- **section の番号とフィルタの状態**（D-4 の改訂）: D-4 の「番号はモードと、画面か印刷かごとに、読み込んだ木から決める」に、M5 の `when`（filter の状態でブロックを出し分ける条件）を加える。
  - `when` で隠れた section は数えず、中身がすべて `when` で隠れた section は空の section と同じに扱う。番号は D-5 の検査後の filter の状態で決まり、filter を変えると変わる。
  - 印刷は、印刷を始めた時点の検査後の状態で決める（`target="print"` で最初から印刷するときは最初の状態）。
  - tier と switch の選択では番号を変えない規則はそのまま。印刷の順の例外は、D-4 の「番号」に従う（2026-12-12 改訂、W3 (d)）。

#### D-9. 追補（2026-12-25、`1.0.0-rc.2`。承認 2026-12-25、#64。設計は `docs/design/v1/m10-rc2.md`）
- **全行を返す ref**: ref の `paging` に `"none"` を足す（列挙値の追加、A-6）。Renderer の `rowsResolvers` の関数が全行を返し、届いた後は url のデータセットと同じに扱う。chart でも使える。D-8 の「ref のデータセットは v1 でも chart では使えない」と B の「ref は読み込み時の検証で拒否」は、`paging` が `"page"`・`"cursor"`・省略の ref だけの規則に改める。一部の行だけで描くグラフは誤りになるため、こちらは変えない。D-8 の「クロスフィルタと repeat は表だけに当てはまる」も同じ範囲に改め、`"none"` では url と同じにする。
- **カーソル方式の行数**: 1 回に返す行数の決まり（続きがあれば 100 行ちょうど、100 行を超えない）をなくす。`pageSize` は目安。空の応答は続けて 99 回まで、1 つの応答は 10,000 行まで受け付ける。画面・印刷・CSV で同じ。ページ番号方式（D-6、`total` 必須）は変えない。
- **列の `sortable`**: 省略可能な `sortable?: boolean`（既定 true）を列に足す。`false` は並べ替えの操作だけを止め、文書の `defaultSort`・`groupBy` には影響しない。

## 理由・検討した代替案
- 木全体に Zod の判別付き union を使う: 不採用。1ブロックの不正で文書全体が失敗する
- 未知のキーを実行時もエラーにする: 不採用。新しい版で書いた文書を古い Renderer で開けなくなる。書き間違いは厳格モード（Playground・CLI・エディタ補完）で見つける
- Valibot: 不採用。バンドルは最小だが JSON Schema の出力が別パッケージになる
- TypeBox: 不採用。JSON Schema を先に設計する場合に向くが、LLM SDK との相性と利用者の Zod スキーマ（defineBlock）を受け取る点で Zod 4 が合う
- minRenderer を schema パッケージで判定する: 不採用。schema パッケージは Renderer の版を知らない
- 後のフェーズのフィールドをその都度足す（layout や print も含めて）: layout・print・visibility は型の形そのものが変わると互換性を壊すので、最終形を v0.1 で定義する。それ以外は省略可能フィールドの追加で済むので後から足す
- （2026-12-10）stack / section を root に置けるようにする: 不採用。0.1 の Renderer では文書全体が代替表示になる（D-3）
- （2026-12-10）合計行をライブラリで合計する: 不採用。集計になり（ADR 0001）、ref のデータセットでは全行が手元に無い。文書に値を書かせ、フィルタ中は隠す
- （2026-12-10）resolver にフィルタの状態をそのまま渡す: 不採用。resolver の作者が結びつけ（どの列か）を調べ直す必要がある。列ごとの条件（`ResolvedFilter`）にして渡す
- （2026-12-10）書き出しにも既存の `purpose: "print"` を使う: 不採用。resolver が印刷と書き出しを区別できず、書き出しだけを止める・記録することができない（ADR 0001 の認可）。Renderer 側の型の列挙値の追加は B の 2026-12-10 改訂で許す（D-6）。型を広げる費用（網羅的な switch がコンパイルできなくなる、`purpose` を見ない resolver は書き出しを画面と同じに返す）は changeset と README に書く
- （2026-12-10）CSV の書き出しを文書の既定で有効にする: 不採用。v0.1 の文書の画面が変わり、まとめて取り出せるかをバッチや LLM が決めることになる。開発者が Renderer で有効にする（D-6）
- （2026-12-10）入れ子の深さに上限を置かない: 不採用。0.1 から上限 32 を実装済みで、後から上限を置くと正しかった文書が壊れる（D-3）
- （2026-12-10）表紙とページ番号を既定で出す: 不採用。v0.1 の文書の印刷結果が変わる
- （2026-12-25）ページ番号方式の `total` を省略可能にする: 不採用。既存の型の意味が変わる。総数の無い API はカーソル方式で読める（D-9）
- （2026-12-25）既存の `resolvers` で全行も返す: 不採用。返った行が全行かどうかを文書から判断できず、グラフを許すかを読み込み時に決められない（D-9）
- （2026-12-12）横並びの stack の下の改ページを何もしないものにする: 不採用。書き手が指定した改ページが黙って消える。行全体の前に繰り上げれば行を割らずに反映でき、直接の子の `print.breakBefore` と同じ扱いになる（D-4、W3 (b)）

## 影響
- `packages/schema` はこの型を正本として実装し、テスト用 JSON（`test/fixtures/{valid,invalid}`）をすべてのブロックとフィールドについて先に書く
- 型を変えたくなったら、この ADR を置き換える新しい ADR を出す。v1 の中で許されない変更は v2 とする
- zod は両パッケージの peerDependencies（^4）にする。利用者の Zod スキーマを受け取るため、2重に入れない
- `$schema` の URL のホスト（GitHub Pages）: 社内向けのプライベートライブラリとして扱うため置かない（2026-12-10 の利用者の判断）。エディタ補完はパッケージ同梱のファイルを指す（`docs/design/v1/m10.md` の S26）。URL の値は変えず、公開するときにその URL に置く
- （2026-12-10）D の型・既定値・診断のコード（`filter_duplicate_id` / `filter_binding_invalid` / `filter_default_invalid` / `period_invalid` / `filter_state_unknown` / `filter_state_invalid`）は v0.2 の公開で v1 の中では変えられなくなる。`schema/v1.json` を作り直し、すべての新しいフィールドに正しい・不正なテスト用 JSON を先に書く。`insightSchema` は変えない。Renderer 側の型（`FilterValue` / `FilterState` / `ResolvedFilter` / `ResolvedCondition` / `purpose: "export"` / `csvExport`）も同じく変えられなくなる
- （2026-12-10）実装の作業で直すもの: `packages/react/src/types.ts` 冒頭の「省略可能なフィールドだけを足す」の注記（B の改訂に合わせる）、型の README の「resolver の分岐には既定の枝を置く」の注記、0.2.0 の changeset（厳格モードの新しいエラーと、網羅的な switch がコンパイルできなくなること）
- （2026-12-10）設計書の食い違う箇所（5章の `filters?: FilterState` など）は M2 の文書の作業で直す
- （2026-12-12）`DistillErrorEvent` の `kind` に `"export"`（CSV の作成・保存の失敗）を足した。`"render"` のままにすると、`render` を「壊れたブロック」と数えるホストが、正常に表示されている表を壊れたと誤認する。0.1.0 は未公開のため、既存の利用者への影響は無い
- （2026-12-12）「v0.x で反映」「v0.x で追加」などの版の表記を、docs/roadmap.md の版（M2 = v0.2、M3 = v0.3 …）に合わせて訂正した。直したのは版の表記だけで、型・規則・意味は変えていない。版の正本はロードマップ
