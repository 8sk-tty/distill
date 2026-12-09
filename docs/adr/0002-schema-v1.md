# 0002. スキーマ v1：互換性の規則と型の最終形

- 状態: 承認
- 日付: 2026-12-08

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
6. **v1 の中で許す変更**: 省略可能なフィールドの追加、新しいブロック種別の追加、既存の列挙値への値の追加（chartType、データセットの type など）だけ。値の追加は、規則 2〜4 により古い Renderer ではその単位だけが代替表示になるので許す。ただし公開する TypeScript の型も広がるので、予定済みの値（下の B に書いたもの）は v0.1 の型に予約しておく。型の README には「ブロック種別と列挙値は v1 の中で増えることがある。網羅的な分岐には既定の枝を置く」と書く。既存フィールドの型・意味・既定値は変えず、必須のフィールドも増やさない。それ以外の変更は v2 とし、v1.0 で `migrate()` を出す
7. **minRenderer**: 文書が必要とする `@8sk-tty/distill` の最低バージョン（semver）。判定は Renderer が行う（schema パッケージは Renderer の版を知らない。`safeParseDocument` には `rendererVersion` を引数で渡せる）。満たさない場合は「Distill 0.2 以上が必要」の帯を出し、分かる範囲で描画する。2パッケージの版は Changesets で揃える
8. **検証の分担**: 読み込み時に、id の重複、`dataset` の参照先の有無、chart の `x` / `series` と table の `columns` / `defaultSort` が列にあるか、を確かめる（chart は参照エラーで代替表示、table は未知・重複のキーを取り除いて警告し、残りで描画する。厳格モードではどちらもエラー）。描画時に、ref の `sourceKey` に対応する resolver があるか、resolver の返した行の値が列の型に合うか、を確かめる。どの失敗でも文書全体は失敗させない（id の重複は該当する両方のブロック、参照エラーはそのブロックだけを代替表示にする）
9. **x-\***: `x-` で始まるキーは、文書・ブロック・データセット・列に置けて、ライブラリは無視する（警告も出さない）。Zod では表現しきれないので、生成した JSON Schema に `patternProperties` を後から足す
10. **Zod と Ajv の一致**: 比べるのは構造の検証（型・必須・未知のキー・`x-*` の置き場所・null 許容）だけ。すべてのテスト用 JSON で、厳格モードの Zod と公開する JSON Schema（Ajv）の判定が一致することをテストする。JSON Schema で表せない検証（id の重複、列の参照、セルの型）は意味の検証として別にテストする。カスタムブロックの props は `z.toJSONSchema` で表せる範囲だけを出力し、refine などの表せない制約は実行時の Zod の検証だけで行う
11. **スキーマファイル**: 最新の `v1.json` と、版ごとに固定した `v1.0.0.json` などを公開する。`$schema` の URL は `https://8sk-tty.github.io/distill/schema/v1.json`
12. **前方互換のテスト**: 未知のブロック、未知のコンテナを root に持つ文書、`id` の無い子と正常な兄弟、未知の `type` のデータセットとそれを参照するブロック・参照しない兄弟、未知の chartType、中身のある `filters`（正しい形のもの）、既知ブロックの未知のキー、をそれぞれ含む JSON が、代替表示つきで描画できること。あわせて、形の不正な `filters` と `x-*` を持つ filter が、厳格モードでエラーになり、寛容な検証では無視されること

### B. 型の最終形
表記は TypeScript。`?` は省略可能。Zod で定義し、型は `z.infer` で出す。「v0.x で反映」は、型は v0.1 から受け付け、描画に使い始めるフェーズを示す。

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
  // theme は v0.2 で省略可能フィールドとして追加
  [k: `x-${string}`]: unknown;
};

type Meta = {
  title: string;
  subtitle?: string;
  generatedAt?: string;   // オフセット付き ISO 8601
  locale?: string;        // BCP 47。優先順位は locale prop ＞ meta.locale
  currency?: string;      // ISO 4217。優先順位は format.currency ＞ meta.currency
  timezone?: string;      // IANA 名。既定 "UTC"
  // period / author / tags / confidentiality は v0.2 で追加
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
  | { type: "url"; [k: string]: unknown };   // v0.3 の予約。v0.1 は使えないデータセットとして扱い、参照するブロックを代替表示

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
- transform（v0.2）は後から足す。url データセットは v0.1 で type を予約し、中身の型は v0.3 で定義する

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
  // source / footnote は v0.2、when は v0.3 で追加
  [k: `x-${string}`]: unknown;
};

type ContainerBlock = BlockBase & { children: Block[] };   // 入れ子はスキーマ上 v0.1 から許可（再帰）

type Layout = {
  colSpan?: number;                     // 1〜12 の整数。省略時は 12
  narrow?: LayoutOverride & { hidden?: boolean };   // v0.2 で反映
  medium?: LayoutOverride & { hidden?: boolean };   // v0.2 で反映
  dashboard?: LayoutOverride;
  report?: LayoutOverride;
  slides?: LayoutOverride & { template?: "cover" | "hero" | "two-column" | "kpi-chart" };  // v0.3 で反映
  // rowSpan / minHeight は v0.2 で追加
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
// v0.1 の描画は2階層まで（grid の中や switch の候補の中の grid）。3階層以上は v0.2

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
stack・section（v0.2）、repeat（v1.0）は新しいブロック種別として足す。

#### v0.1 のブロック
```ts
type KpiGrid = BlockBase & { type: "kpi_grid"; props: { items: KpiItem[] } };
type KpiItem = {
  label: string;
  value: number | null;
  format?: Format;
  sentiment?: "positive" | "negative" | "neutral";   // 本 ADR で確定。省略時は neutral
  comparisons?: Comparison[];                         // v0.1 は先頭の1件だけ表示
  // sparkline / target は v0.2 で追加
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
      | "pie" | "donut"                                  // v0.2 で反映（予約）
      | "scatter" | "heatmap" | "funnel" | "waterfall";  // v0.3 で反映（予約）
    // 予約の値は、反映前の Renderer では代替表示にして警告する
    x: string;                              // 列の key。データから推測しない
    series: { field: string; label?: string; format?: Format }[];   // 1件以上
    stacked?: boolean;                      // 本 ADR で確定。既定 false
    // 複合グラフ・二軸・参照線・注釈は v0.2 で追加
  };
};

type Table = BlockBase & {
  type: "table";
  dataset: string;
  props?: {
    columns?: string[];                     // 本 ADR で確定。表示する列の key と順番。省略時・空配列は全列
    defaultSort?: { field: string; dir: "asc" | "desc" }[];   // 本 ADR で確定。表示する列だけを指せる
    // 列固定・合計行・グループ化・条件付き書式・mobile は v0.2 で追加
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
  // refs は v0.2、claims は v1.0 で追加
};

type Markdown = BlockBase & { type: "markdown"; props: { content: string } };   // content の名前は本 ADR で確定
// 生 HTML は無効。画像は不可。リンクは http / https / mailto のみ

type Custom = BlockBase & { type: "custom"; name: string; props?: unknown };
// props は defineBlock で登録した Zod スキーマで検証する。未登録の name は代替表示
```
callout・image・page_break・divider（v0.2）は新しいブロック種別として足す。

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
スキーマではないが、文書と一緒に利用者のコードが依存するので、ここで固定する。後のフェーズでは省略可能なフィールドだけを足す。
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
- ページ番号方式の要求と応答（`total` 必須）は変えない。v0.2 のカーソル方式（`cursor` / `nextCursor`）は、ページ番号方式とは別の分岐（またはデータセット側で選ぶ別の取得方式）として足し、既存の型の意味を変えない

### C. フェーズごとの扱いのまとめ
| 区分 | 対象 |
|---|---|
| v0.1 で型を定義し、v0.1 で反映 | 上記 B のうち「v0.x で反映」の注記が無いもの |
| v0.1 で型を定義し、後で反映 | layout.narrow / medium / slides、order、print.breakBefore / keepTogether、visibility の "slides"、control の "segmented" |
| v0.1 で型を定義し、受け付けて無視（警告）。v0.2 で反映 | filters |
| 後のフェーズで省略可能フィールドとして追加 | meta の period / author / tags / confidentiality、theme、source / footnote、when、layout の rowSpan / minHeight、KPI の sparkline / target、chart の拡張、table の拡張、insight の refs / claims、transform |
| 後のフェーズで新しいブロック種別として追加 | stack、section、callout、image、page_break、divider（v0.2）、repeat（v1.0） |
| v0.1 で列挙値を予約し、後で反映 | chartType（pie / donut は v0.2、scatter / heatmap / funnel / waterfall は v0.3）、データセットの type（url、v0.3） |

未対応の機能の扱い（2026-12-08 追記）：v1 として正しいが、その版の Renderer がまだ描けないもの（予約した chartType の値、`url` データセット、v0.2 より前の `filters`、`control: "segmented"`、`mode: "slides"`）は、schema パッケージでは診断を出さない。代替表示や警告は Renderer が出す。schema パッケージは v1 の形の検証に徹し、Renderer の版ごとの対応状況を持たない。

列挙値の追加について：古い Renderer は新しい値を知らないので、その値を持つブロックやデータセットだけを代替表示か無効にする（規則 A-2〜A-4）。これを v1 の中で許す変更に含める（規則 A-6）。予定済みの値は上の表のとおり v0.1 で予約し、予定外の値を足す場合も同じ扱いにする。

## 理由・検討した代替案
- 木全体に Zod の判別付き union を使う: 不採用。1ブロックの不正で文書全体が失敗する
- 未知のキーを実行時もエラーにする: 不採用。新しい版で書いた文書を古い Renderer で開けなくなる。書き間違いは厳格モード（Playground・CLI・エディタ補完）で見つける
- Valibot: 不採用。バンドルは最小だが JSON Schema の出力が別パッケージになる
- TypeBox: 不採用。JSON Schema を先に設計する場合に向くが、LLM SDK との相性と利用者の Zod スキーマ（defineBlock）を受け取る点で Zod 4 が合う
- minRenderer を schema パッケージで判定する: 不採用。schema パッケージは Renderer の版を知らない
- 後のフェーズのフィールドをその都度足す（layout や print も含めて）: layout・print・visibility は型の形そのものが変わると互換性を壊すので、最終形を v0.1 で定義する。それ以外は省略可能フィールドの追加で済むので後から足す

## 影響
- `packages/schema` はこの型を正本として実装し、テスト用 JSON（`test/fixtures/{valid,invalid}`）をすべてのブロックとフィールドについて先に書く
- 型を変えたくなったら、この ADR を置き換える新しい ADR を出す。v1 の中で許されない変更は v2 とする
- zod は両パッケージの peerDependencies（^4）にする。利用者の Zod スキーマを受け取るため、2重に入れない
- 未確認: `$schema` の URL のホスト（GitHub Pages）は、非公開リポジトリのままでは公開できない。公開形態が決まるまでは、エディタ補完はパッケージ同梱のファイルを相対パスで指す運用になる
