// Japanese descriptions for docs/reference/, keyed by JSON pointer into the output of toJSONSchema().
// Read only by generate-reference.ts and its test, so that descriptions stay out of src/.
// Source of the facts: ADR 0002 (B and D) and GLOSSARY.md. Constraints (types, required, ranges)
// are not repeated here: the generator takes them from the schema.
import { toJSONSchema } from "../src/index.ts";

type Texts = Record<string, string>;

/** Pointers of every object whose `type` is a constant: the blocks and the datasets. */
const kinds = new Map<string, string[]>();

function findKinds(node: unknown, at: string): void {
  if (typeof node !== "object" || node === null) return;
  const type = (node as { properties?: { type?: { const?: unknown } } }).properties?.type?.const;
  if (typeof type === "string") kinds.set(type, [...(kinds.get(type) ?? []), at]);
  for (const [key, value] of Object.entries(node)) findKinds(value, `${at}/${key}`);
}
findKinds(toJSONSchema(), "");

/** The fields of the object at `at`. */
function fields(at: string, texts: Texts): Texts {
  return Object.fromEntries(
    Object.entries(texts).map(([name, text]) => [`${at}/properties/${name}`, text]),
  );
}

/**
 * A block or dataset kind and its fields. It is found by its `type`, not by its position in a
 * union, so reordering the schema cannot move a description to another kind.
 */
function kind(type: string, text: string, own: (at: string) => Texts): Texts {
  return Object.assign({}, ...(kinds.get(type) ?? []).map((at) => ({ [at]: text, ...own(at) })));
}

const format = (at: string): Texts =>
  fields(at, {
    style:
      "数値の表し方。省略時は `decimal`。`currency` には `format.currency` か `meta.currency`、`unit` には `format.unit` が必要で、無ければ既定の整形にして警告する",
    currency: "通貨（ISO 4217、例 `JPY`）。省略時は `meta.currency`",
    unit: '`style: "unit"` の単位。Intl の単純単位の名前（例 `kilogram`）',
    notation: "表記。`compact` は短縮表記",
    signDisplay: "符号の出し方（Intl の `signDisplay`）。`exceptZero` は 0 以外に符号を付ける",
    minimumFractionDigits:
      "小数点以下の最小の桁数。最大の桁数より大きいと、既定の整形にして警告する",
    maximumFractionDigits: "小数点以下の最大の桁数",
    useGrouping: "桁区切りを使うか",
    dateStyle: "日付の長さ（date と datetime の値）。省略時は `medium`",
    timeStyle: "時刻の長さ（datetime の値）。date の列に書くと無視して警告する",
  });

const column = (at: string): Texts => ({
  ...fields(at, {
    key: "列の名前。`rows` のキーにする。chart・table・filter はこの名前で列を指す",
    label: "列の表示名。省略時は `key`",
    type: "値の型。date は `YYYY-MM-DD`（タイムゾーン変換しない暦日）、datetime はオフセット付き ISO 8601（`meta.timezone` で表示）、number は JSON の数値で書く",
    format: "この列の値の整形。chart の `series[].format` があれば、グラフではそちらを優先する",
    align: "文字の寄せ。省略時は number の列が `right`、ほかは `left`",
    sortable:
      "`false` なら、この列の並べ替えの操作を出さない（既定は `true`）。`defaultSort`、`groupBy`、アプリの `state.sort` は効く",
    unit: '値の単位を表す文字列。整形で単位を付けるには `format` の `style: "unit"` と `unit` を使う',
  }),
  ...format(`${at}/properties/format`),
});

const layout = (at: string): Texts => {
  const override = (name: string) =>
    fields(`${at}/properties/${name}`, {
      colSpan: "この条件での幅（12 列のうちの列数）",
      order: "この条件での並び順。省略時は文書に書いた順",
    });
  return {
    ...fields(at, {
      colSpan: "幅（12 列のうちの列数）。省略時は 12",
      rowSpan:
        "高さ（行の数、1〜6）。省略時は 1。範囲外の値は取り除いて警告する（厳格モードではエラー）",
      minHeight:
        "ブロックの最小の高さ（px、0〜1200）。省略時は中身の高さ。範囲外の値は取り除いて警告する（厳格モードではエラー）",
      narrow: "枠の幅が狭いとき（640px 未満）の上書き",
      medium: "枠の幅が中くらいのとき（640px 以上 1024px 未満）の上書き",
      dashboard: "dashboard モードでの上書き",
      report: "report モードでの上書き",
      slides: "slides モードでの上書き（予約。まだ使わない）",
    }),
    ...override("narrow"),
    ...override("medium"),
    ...override("dashboard"),
    ...override("report"),
    ...override("slides"),
    ...fields(`${at}/properties/narrow`, { hidden: "`true` で、狭いときは表示しない" }),
    ...fields(`${at}/properties/medium`, { hidden: "`true` で、中くらいの幅では表示しない" }),
    ...fields(`${at}/properties/slides`, { template: "スライドのひな形（予約）" }),
  };
};

const print = (at: string): Texts =>
  fields(at, {
    maxRows: "印刷する行数の上限。table だけが使う。既定 500",
    breakBefore:
      "このブロックの前で改ページする。省略時は、トップレベルの section のうち印刷で 2 つ目以降に描画され、幅が 12 列のものが `true`、ほかは `false`",
    keepTogether:
      "ブロックをページの境目で分けない。1 ページより高いブロックは分ける。既定 `false`",
  });

const transform = (at: string): Texts => ({
  ...fields(at, {
    filter: "行の絞り込み。すべての条件に合う行だけを使う（10 件まで）",
    sort: "並び替え（5 件まで）。先に書いたものが優先",
    limit: "使う行数の上限（1〜10000）。並び替えのあとに切る",
    pick: "使う列の `key`。省略時は全列",
  }),
  ...fields(`${at}/properties/filter/items`, {
    field: "条件にする列の `key`",
    op: "比べ方。`in` は値の配列のどれかに一致、`contains` は大文字と小文字を区別しない部分一致",
    value:
      "比べる値。`in` では 1〜100 件の配列で書く。列の型に合わない条件は、その条件だけ取り除いて `transform_invalid` を出す（厳格モードではエラー）",
  }),
  ...fields(`${at}/properties/sort/items`, {
    field: "並び替える列の `key`",
    dir: "`asc` は昇順、`desc` は降順",
  }),
});

/** A block kind: the fields every block has, then its own. `common` replaces a shared text. */
function block(
  type: string,
  text: string,
  own: (at: string) => Texts = () => ({}),
  common: Texts = {},
): Texts {
  return kind(type, text, (at) => ({
    // `repeat.props.template` accepts anything as `when` (it is not used), so it has no items.
    ...(at.includes("/properties/template/")
      ? {}
      : fields(`${at}/properties/when/items`, {
          filter: "見るフィルタの `id`",
          op: "条件。`set` は空でない値がある、`unset` は値が無いか空、`eq` はその値と等しい（`multi_select` はその値を含む）、`in` は配列のどれか（`multi_select` は選んだ値のどれかが配列に含まれる）。`date_range` と `search` には `set` と `unset` だけを使える。知らない値は `when` 全体を無視して `unknown_value` を出す",
          value: "`eq` は文字列、`in` は 1〜50 個の文字列の配列。`set` と `unset` には書かない",
        })),
    ...fields(at, {
      when: 'このブロックを表示する条件（1〜8 個で、すべて満たすときに表示）。フィルタが無い、`op` と `value` の形が合わないなどの場合は、`when` 全体を無視してブロックを表示し、`when_invalid` を出す（厳格モードではエラー）。見せ方の切り替えで、認可ではない（隠れたブロックの中身も JSON に入っている）。v0.4 以前の Renderer は無視して表示するので、使う文書には `minRenderer: "0.5.0"` を勧める',
      id: "ブロックの id。文書内で一意にする。重複すると、同じ id のブロックはどれも代替表示になる（root だけは代替表示にせず、重複を知らせる）",
      type: "ブロックの種類",
      title: "見出し",
      description: "見出しに添える補足",
      dataset: "使うデータセット（`datasets` のキー）",
      layout: "幅と並び順の指定",
      visibility: "表示するモード。省略時はすべてのモードで表示する。`slides` は予約",
      print: "印刷の指定",
      source:
        "データの出どころ（例「基幹システム 2026-01 締め」）。ブロックの下に 1 行で出す。制御文字・改行・双方向の制御文字は使えない。不正な値は取り除いて警告する（厳格モードではエラー）",
      footnote:
        "ブロックの下に出す注記。改行（LF または CRLF）は使えるが、単独の CR とほかの制御文字、双方向の制御文字は使えない。不正な値は取り除いて警告する（厳格モードではエラー）",
      emptyMessage:
        "データが無いときの表示の文言を置き換える（例「今月の対象はありません」）。1〜200 文字の 1 行で、制御文字・改行・双方向の制御文字は使えない。データセットを使わないブロックでは使わない。不正な値は取り除いて警告し、既定の文言を使う（厳格モードではエラー）",
      transform:
        "inline のデータセットから、このブロックが使う行を選ぶ指定（絞り込み・並び替え・件数・列）。集計はしない（ADR 0001）。chart と table が使う。ref・url のデータセットと、`repeat` 自身（`template` に書く）では無視して `transform_invalid` を出し、列に無いキーは、その条件だけ取り除いて `column_not_found` を出す（厳格モードではどちらもエラー）",
      ...common,
    }),
    ...transform(`${at}/properties/transform`),
    ...layout(`${at}/properties/layout`),
    ...print(`${at}/properties/print`),
    ...own(at),
  }));
}

const props = (at: string, texts: Texts): Texts => ({
  ...fields(at, { props: "このブロックの設定" }),
  ...fields(`${at}/properties/props`, texts),
});

const meta = "/properties/meta";
const filter = "/properties/filters/items";

export const descriptions: Readonly<Texts> = {
  ...fields("", {
    $schema: "この文書の JSON Schema の URL（`https://8sk-tty.github.io/distill/schema/v1.json`）",
    version: 'スキーマのバージョン。`"1"` でない文書は、全体がエラーになる',
    minRenderer:
      "文書が必要とする `@8sk-tty/distill` の最低バージョン（semver、例 `0.2.0`）。満たさない Renderer は知らせたうえで、分かる範囲を描画する。v0.2 で増えた機能を使う文書には `0.2.0` を書くことを勧める",
    meta: "文書のタイトルなどの情報",
    datasets:
      "データセットの定義。キーは、ブロックの `dataset` やフィルタの `bindings` から参照する名前。省略時は空",
    filters: "データを絞り込むフィルタの定義。v0.1 の Renderer は受け付けて無視し、警告する",
    report: "帳票（印刷）の設定",
    theme:
      "文書の色の指定。不正なフィールドは取り除いて警告する（厳格モードではエラー）。ライブラリの CSS は、ここで受け付けた値だけを使う",
    root: "ブロックの木の根。`grid` か `switch` を置く（`stack` と `section` は置けない）",
  }),

  ...fields(meta, {
    title: "文書のタイトル。寛容な検証では、無い場合は空文字として扱う",
    subtitle: "副題",
    generatedAt: "文書を生成した日時。オフセット付き ISO 8601（例 `2026-01-31T09:00:00+09:00`）",
    locale:
      "表示のロケール（BCP 47、例 `ja-JP`）。Renderer の `locale` prop があればそちらを優先する",
    currency: "既定の通貨（ISO 4217、例 `JPY`）。`format.currency` があればそちらを優先する",
    timezone: "datetime の値を表示するタイムゾーン（IANA 名、例 `Asia/Tokyo`）。既定 `UTC`",
    period:
      "レポートの対象期間。両端を含む。暦に無い日付や、`from` が `to` より後の期間は無視して `period_invalid` を出す（厳格モードではエラー）",
    author: "作成者。1 行で書く（制御文字・改行・双方向の制御文字は使えない）",
    confidentiality:
      "機密区分（例「社外秘」）。表紙に出す。1 行で書く（制御文字・改行・双方向の制御文字は使えない）",
  }),
  ...fields(`${meta}/properties/period`, {
    from: "期間の初日（`YYYY-MM-DD`）",
    to: "期間の末日（`YYYY-MM-DD`）",
  }),

  ...fields("/properties/theme", {
    palette:
      "系列の色。プリセットの名前（`default`、色覚配慮の `colorblind`、白黒印刷向けの `grayscale`）か、`#rgb` / `#rrggbb` の色を 1〜12 個。知らないプリセットは `unknown_value` を出す。色は 16 進だけで、CSS の関数や名前は使えない",
    colorScheme: "配色。`light`・`dark`・`auto`（利用者の設定に従う）。省略時は Renderer の設定",
  }),

  ...fields("/properties/report", {
    cover: "印刷の先頭に、`meta` から作る表紙を付ける。既定 `false`",
    pageNumbers:
      "印刷の各ページにページ番号を出す。表紙には出さないが、総ページ数には含める。既定 `false`。ブラウザが対応していない場合と、画面に描画したまま Ctrl+P で印刷する場合は出ない",
    toc: "章の見出しの一覧（目次）を出す。既定 `false`（スキーマに既定値は無く、Renderer が決める）",
    tocDepth:
      "目次に載せる章の深さ（1〜3）。`1` は最上位の章だけ。既定 2（スキーマに既定値は無く、Renderer が決める）",
  }),

  ...kind("inline", "行を JSON に直接書くデータセット。", (at) => ({
    ...fields(at, {
      type: "データセットの種類",
      columns: "列定義",
      rows: "行。各行は列の `key` を名前にしたオブジェクトで、欠損は `null`。無いキーは欠損として扱い、列定義に無いキーは無視する。列の型に合わない値は欠損（「—」）として表示して警告する",
    }),
    ...column(`${at}/properties/columns/items`),
  })),
  ...kind(
    "ref",
    "行を resolver（利用者が渡す関数）から取得するデータセット。`paging` が `none` なら全行を一度に受け取り、chart ブロックからも参照できる。`page` と `cursor` はページ単位で取得し、chart ブロックからは参照できない。",
    (at) => ({
      ...fields(at, {
        type: "データセットの種類",
        sourceKey: "行を返す resolver の名前",
        columns: "列定義。行を JSON に持たないデータセットでも必須",
        paging:
          "行の受け取り方。`page` はページ番号、`cursor` はカーソル、`none` は全行を 1 回で返す。省略時は `page`。どの関数の prop（`resolvers` / `cursorResolvers` / `rowsResolvers`）で受けるかを決める",
      }),
      ...column(`${at}/properties/columns/items`),
    }),
  ),
  ...kind(
    "url",
    "行を URL から取得するデータセット。ライブラリは取得せず、利用者が渡す `urlHandler` が、許可リスト（`allowedUrls`）を通った URL だけを取得する。chart と table のどちらからも参照できる。",
    (at) => ({
      ...fields(at, {
        type: "データセットの種類",
        url: "取得先の絶対 URL（`http://` か `https://`、スキームは小文字、空白と制御文字は使えない、2048 文字まで）",
        format: "`urlHandler` に渡す目印。省略時は `json`。CSV の解析はホストの関数が行う",
        columns: "列定義。行を JSON に持たないデータセットでも必須",
      }),
      ...column(`${at}/properties/columns/items`),
    }),
  ),

  ...fields(filter, {
    id: "フィルタの id。フィルタの間で一意にする（重複したフィルタはどれも使わない）。ブロックの id とは別に数える",
    type: "フィルタの種類。`select` は 1 つ選んで一致、`multi_select` は複数選んでどれかに一致、`date_range` は両端を含む期間、`search` は大文字と小文字を区別しない部分一致",
    label: "フィルタの表示名",
    options:
      "`select` と `multi_select` の選択肢。省略時と空の配列は、結びついた inline のデータセットの値から作る（ref と url だけに結びつける場合は省略できない）。number の列には数値を表す文字列を書く",
    defaultValue:
      "最初の値。`select` と `search` は文字列、`multi_select` は文字列の配列、`date_range` は `{ from, to }`。`type` に合わない値、`options` に無い値（`options` を書いた場合）、暦に無い日付、`from` が `to` より後の期間があると、`defaultValue` 全体を取り除いて `filter_default_invalid` を出す（厳格モードではエラー）",
    bindings:
      "絞り込むデータセットと列。そのデータセットを参照する chart・table・custom ブロックが絞り込まれる（KPI と insight は絞り込まない）",
  }),
  ...fields(`${filter}/properties/defaultValue/anyOf/2`, {
    from: "期間の初日（`YYYY-MM-DD`）。省略できる",
    to: "期間の末日（`YYYY-MM-DD`）。省略できる",
  }),
  ...fields(`${filter}/properties/bindings/items`, {
    dataset: "データセット（`datasets` のキー）",
    field:
      "列の `key`。select と multi_select は string か number の列、date_range は date か datetime の列、search は string の列",
  }),

  ...block("grid", "子のブロックを 12 列のグリッドに並べるコンテナ。root に置ける。", (at) => ({
    ...props(at, { columns: "列の数。12 だけ" }),
    ...fields(at, { children: "子のブロック" }),
  })),

  ...block(
    "switch",
    "子のブロック（候補）を 1 つだけ表示するコンテナ。候補の名前は子の `title`（無ければ `id`）で、子の `colSpan` は無視する。root に置ける。",
    (at) => ({
      ...props(at, {
        control: "切り替えの見た目。`segmented` は予約で、タブとして描画して警告する",
        label: "切り替えの操作の名前。省略時は `title`（無ければ `id`）",
        printAs:
          "印刷と report モードの画面での出し方。`all` はすべての候補、`current` は表示中の候補、`hide` は出さない。省略時は、`control` が `tabs` か `segmented` で候補が 5 個以下なら `all`、ほかは `current`",
        defaultValue: "最初に表示する候補の `id`。省略時は、代替表示にならない先頭の候補",
      }),
      ...fields(at, { children: "候補のブロック" }),
    }),
  ),

  ...block("kpi_grid", "KPI のカードを並べるブロック。", (at) => {
    const item = `${at}/properties/props/properties/items/items`;
    const comparison = `${item}/properties/comparisons/items`;
    return {
      ...props(at, { items: "KPI の一覧" }),
      ...fields(item, {
        label: "指標の名前",
        value: "指標の値。欠損は `null`",
        format: "値の整形",
        sentiment: "値の良し悪し。色を決める（増減の向きではない）。省略時は `neutral`",
        comparisons:
          "前月比などの比較。表示するのは先頭の 3 件まで（超えた分は `kpi_comparisons_truncated`）",
        target: "目標。達成率はバッチ処理で計算して `achievement` に書く（ライブラリは計算しない）",
        sparkline: "カードに添える小さな推移の線。値はバッチ処理で用意する",
      }),
      ...fields(`${item}/properties/target`, {
        value: "目標の値",
        label: "目標の名前（例「月次目標」）。省略時は「目標」",
        format: "目標の値の整形。省略時は項目の `format`",
        achievement: "達成率。比率で書く（0.92 は 92%）。省略時は達成率を出さない",
      }),
      ...format(`${item}/properties/target/properties/format`),
      ...fields(`${item}/properties/sparkline`, {
        values: "推移の値を古い順に 2〜366 個。欠損は `null`（線を途切れさせる）",
      }),
      ...format(`${item}/properties/format`),
      ...fields(comparison, {
        label: "比較の名前（例「前月比」）",
        value: "比較の値。`relative` では比率で書く（0.124 は 12.4%）",
        kind: "比較の種類。`relative` は比率、`absolute` は差の値",
        format:
          "比較の値の整形。省略時、`relative` は符号付きの % 小数 1 桁、`absolute` は項目の `format` に符号を付けた形",
        sentiment: "比較の良し悪し。省略時は項目の `sentiment`",
      }),
      ...format(`${comparison}/properties/format`),
    };
  }),

  ...block(
    "chart",
    "グラフのブロック。`x` や `series` が指す列がデータセットに無いと、代替表示になる。",
    (at) => {
      const chartProps = `${at}/properties/props`;
      const series = `${chartProps}/properties/series/items`;
      return {
        ...props(at, {
          chartType:
            "グラフの種類。`bar`・`line`・`area` のほかは後の版のための予約を含み、対応していない Renderer では代替表示にして警告する",
          x: "横軸にする列の `key`。データからは推測しない",
          series:
            "系列。縦軸の整形は先頭の系列で決まる。`pie` と `donut` は先頭の 1 系列だけを使い、あとの系列は無視して `chart_option_ignored` を出す",
          stacked: "系列を積み上げる。既定 `false`",
          crossFilter:
            "棒・点・扇形を選ぶと、その行の値をフィルタに書き込む指定（クロスフィルタ）。フィルタが無い、`select` か `multi_select` でない、どのデータセットにも結びついていない、`field` が列に無い場合は、この指定だけ取り除いて `cross_filter_invalid` を出す（厳格モードではエラー）。v0.4 以前の Renderer は無視する",
          axes: "2 つの軸の設定。`secondary` を使うには、系列の `axis` に `secondary` を書く",
          referenceLines:
            "基準線（10 本まで）。`pie` と `donut` では無視して `chart_option_ignored` を出す",
          annotations:
            "グラフ上の注釈（20 件まで）。`pie` と `donut` では無視して `chart_option_ignored` を出す",
          percentField:
            "`pie` と `donut` の割合の列の `key`。割合はバッチ処理で計算して書く（ライブラリは計算しない）",
          centerValue:
            "`donut` だけが使う、中央に出す値。`pie` では無視して `chart_option_ignored` を出す",
          dataLabels:
            "値をマークの近くに書く。既定 `false`。型が違う場合は、この指定だけ取り除いて `field_dropped` を出す（厳格モードではエラー）",
          legend:
            "凡例の位置。`auto`（既定）・`top`・`bottom`・`none`（出さない）。知らない値は、この指定だけ取り除いて `unknown_value` を出す（厳格モードではエラー）",
          grid: "目盛り線。`horizontal`（値の軸に平行な線。既定）・`both`（分類の軸の線も引く）・`none`。`scatter` は、省略すると両方向の線を引く。`pie`・`donut`・`funnel`・`heatmap` では無視する。知らない値は、この指定だけ取り除いて `unknown_value` を出す（厳格モードではエラー）",
          alt: "グラフが見えない読み手のための説明文（1〜1000 文字）",
          y: "`heatmap` の行の列の `key`（string か date）。`x` が列になる。`heatmap` では必須で、無いと `chart_props_invalid`。ほかの種類では無視して `chart_option_ignored` を出す",
          size: "`scatter` の点の大きさの列の `key`（number）。ほかの種類では無視して `chart_option_ignored` を出す",
          pointLabel:
            "`scatter` のツールチップに出す点の名前の列の `key`（string）。列が無ければこの指定だけ取り除いて `column_not_found` を出す。ほかの種類では無視して `chart_option_ignored` を出す",
          conversion:
            "`funnel` の段どうしの転換率の列の `key`（number）。バッチ処理で計算して書く（ライブラリは計算しない）。列が無ければこの指定だけ取り除いて `column_not_found` を出す。ほかの種類では無視して `chart_option_ignored` を出す",
          cumulative:
            "`waterfall` の棒の上に出す累計の列の `key`（number）。バッチ処理で計算して書く。列が無ければこの指定だけ取り除いて `column_not_found` を出す。ほかの種類では無視して `chart_option_ignored` を出す",
          totalFlag:
            "`waterfall` で、その行を 0 から値までの「合計の棒」にする列の `key`（boolean）。列が無ければこの指定だけ取り除いて `column_not_found` を出す。ほかの種類では無視して `chart_option_ignored` を出す",
        }),
        ...fields(`${chartProps}/properties/crossFilter`, {
          filter: "書き込むフィルタの `id`。`select` か `multi_select`",
          field: "書き込む値を取る列の `key`。省略時は `x`",
        }),
        ...fields(`${chartProps}/properties/centerValue`, {
          value: "中央の値。欠損は `null`",
          label: "中央の値の名前",
          format: "中央の値の整形",
        }),
        ...format(`${chartProps}/properties/centerValue/properties/format`),
        ...Object.assign(
          {},
          ...["primary", "secondary"].map((name) => ({
            ...fields(`${chartProps}/properties/axes`, {
              [name]:
                name === "primary"
                  ? "左（縦）の軸"
                  : "右の軸。系列の `axis` が `secondary` のとき使う",
            }),
            ...fields(`${chartProps}/properties/axes/properties/${name}`, {
              label: "軸の名前（1〜50 文字）",
              format: "軸の目盛りの整形。省略時は、その軸を使う先頭の系列の `format`",
              min: "軸の最小値。省略時は自動",
              max: "軸の最大値。省略時は自動",
            }),
            ...format(`${chartProps}/properties/axes/properties/${name}/properties/format`),
          })),
        ),
        ...fields(`${chartProps}/properties/referenceLines/items`, {
          axis: "どの軸の値か。`x` は横軸、省略時は `primary`",
          value: "線を引く位置。縦軸は数値、横軸は `x` の列の値",
          label: "線の名前（1〜50 文字）",
          tone: "線の色の意味。省略時は `neutral`",
        }),
        ...fields(`${chartProps}/properties/annotations/items`, {
          x: "注釈を付ける横軸の値",
          series:
            "注釈を付ける系列の `field`。省略時は系列に結び付けず、`x` の位置の帯の上端に付ける",
          text: "注釈の文章（1〜100 文字）",
        }),
        ...fields(series, {
          type: "組み合わせグラフでの、この系列の種類。省略時は `chartType`。`chartType` が `bar`・`line`・`area` のときだけ使い、ほかでは無視して `chart_option_ignored` を出す",
          axis: "この系列を読む軸。省略時は `primary`。`pie` と `donut` では無視して `chart_option_ignored` を出す",
          field: "値の列の `key`",
          label: "系列の名前。省略時は列の `label`（無ければ `key`）",
          format: "系列の値の整形。省略時は列の `format`",
        }),
        ...format(`${series}/properties/format`),
      };
    },
    {
      dataset:
        "グラフにするデータセット（`datasets` のキー）。inline か url のデータセットを使える（ref は使えない）",
    },
  ),

  ...block(
    "table",
    "表のブロック。inline と ref のデータセットを使える。",
    (at) => {
      const table = `${at}/properties/props`;
      return {
        ...props(at, {
          columns:
            "表示する列の `key` を、表示する順に書く。省略時と空の配列は全列（`transform.pick` が空でなければ、その列）。列に無いキー、`transform.pick` に無いキー、重複は、取り除いて `table_reference_removed` を出す（厳格モードではエラー）",
          defaultSort: "最初の並び順。表示する列だけを指定できる",
          totalRow:
            "合計行。文書に書いた値をそのまま出す（ライブラリは合計しない）。データセットにフィルタがかかっている間は隠す。CSV には含めない",
          frozenColumns: "横にスクロールしても固定する、先頭の列の数。既定 0",
          mobile:
            "狭い幅での表示。`scroll` は表の中で横にスクロールし、`cards` は 1 行を 1 枚のカードにする。既定 `scroll`",
          csv: "`false` にすると、この表は CSV を書き出せない。既定 `true`。書き出しのボタンは、Renderer の `csvExport` が `true` のときだけ出る",
          groupBy:
            "行を列の値でまとめて見出しを付ける。並びは `field` の列で並べ替えたあと、`defaultSort` を各グループの中に使う",
          conditionalFormats:
            "セルや行を値に応じて色付けする（20 件まで）。先に書いたものが優先。列が無い規則は `column_not_found`、列の型に合わない条件・`tone` の無い `tone` 形式・`max` の無い、`min` が `max` 以上の、`target` が `row` の `bar` 形式は `conditional_format_invalid` を出して、その規則だけ取り除く（厳格モードではエラー）",
          rowDetail:
            "行を開くと出す詳細。`columns` の列を縦に並べる。ref のデータセットでは使えない",
          sparklines:
            "行の数値から作る、セル内の小さなグラフの列（10 個まで）。`key` が表示だけの列になり、`props.columns` に書くと並べられる（並べ替えには使えない）。描けないもの（列が 2〜60 個でない、列が無い・number でない、`key` がデータセットの列か別の sparkline と重なる）は `sparkline_invalid` を出して、その 1 つだけ取り除く",
        }),
        ...fields(`${table}/properties/sparklines/items`, {
          key: "この列の `key`。データセットの列の `key` や、ほかの sparkline の `key` と重ねられない",
          label: "列の見出し。省略時は `key`（1〜50 文字）",
          columns:
            "左から右へ読む number の列の `key`（2〜60 個）。`transform.pick` で見えなくなった列は読めない",
          kind: "グラフの形。`line` は折れ線、`bar` は棒。省略時は Renderer が決める（`line`）",
        }),
        ...fields(`${table}/properties/groupBy`, {
          field: "まとめる列の `key`",
          dir: "グループの並び順。`asc` は昇順、`desc` は降順。省略時は `asc`",
          subtotals:
            "グループごとの小計（1000 件まで）。バッチ処理で計算して書く（ライブラリは合計しない）",
        }),
        ...fields(`${table}/properties/groupBy/properties/subtotals/items`, {
          group: "小計を付けるグループの値。`field` の列の値と同じ値で書く",
          values:
            "列の `key` ごとの小計の値。列の `format` で整形する。データセットに無い列は `column_not_found` を出して、その値だけ取り除く（`totalRow` の `values` と同じ）",
        }),
        ...fields(`${table}/properties/conditionalFormats/items`, {
          column: "条件を見る列の `key`",
          when: "条件。`op` が `between` のときは `value` に [下限, 上限] の 2 つの数値を書く（両端を含む）。`gt` `gte` `lt` `lte` は数値の列だけで使える",
          style: "色付けの方法。`tone` は色、`bar` はセルにデータバーを出す。省略時は `tone`",
          tone: "`style` が `tone` のときの色の意味。省略時は `emphasis`",
          target:
            "色を付ける範囲。`cell` はその列のセル、`row` は行全体。省略時は `cell`。`bar` は `cell` だけ（`row` と書くと規則が取り除かれる）",
          max: "`style` が `bar` のときの、バーが満杯になる値。`bar` では必須",
          min: "`style` が `bar` のときの、バーが空になる値。省略時は 0",
        }),
        ...fields(`${table}/properties/conditionalFormats/items/properties/when/anyOf/0`, {
          op: "比べ方。`eq` 等しい、`ne` 等しくない、`gt` より大きい、`gte` 以上、`lt` より小さい、`lte` 以下",
          value:
            "比べる値（文字列か数値）。date・datetime の列は時刻の瞬間で比べる（日付だけの値は UTC の 0 時として）",
        }),
        ...fields(`${table}/properties/conditionalFormats/items/properties/when/anyOf/1`, {
          op: "`between`（下限以上、上限以下）",
          value: "[下限, 上限]。2 つの数値",
        }),
        ...fields(`${table}/properties/rowDetail`, {
          columns:
            "詳細に出す列の `key`（1〜20 件）。列に無いキーは取り除いて `column_not_found` を出す（厳格モードではエラー）。すべて無ければ `rowDetail` ごと取り除く",
          print:
            "印刷での扱い。`hide` は出さない、`expanded` はすべての行を開いて出す。省略時は `hide`",
        }),
        ...fields(`${table}/properties/defaultSort/items`, {
          field: "並び替える列の `key`",
          dir: "`asc` は昇順、`desc` は降順",
        }),
        ...fields(`${table}/properties/totalRow`, {
          label: "合計行の見出し。表示している最初の列に出す。省略時は「合計」（英語では Total）",
          values:
            "列の `key` ごとの合計の値。列の `format` で整形する。列に無いキーは取り除いて `column_not_found` を出す（厳格モードではエラー）",
        }),
      };
    },
    { dataset: "表にするデータセット（`datasets` のキー）" },
  ),

  ...block(
    "insight",
    "考察（まとめ・良い点・懸念点）のブロック。LLM に `props` を生成させるときは `insightSchema` を使う。",
    (at) => {
      const list = (name: string) => `${at}/properties/props/properties/${name}/anyOf/0/items`;
      return {
        ...props(at, {
          summary: "まとめの文章",
          highlights: "良い点の一覧。省略か `null` でもよい",
          concerns: "懸念点の一覧。省略か `null` でもよい",
          format:
            "文章の形式。`text` は文字のまま、`markdown` は markdown として表示する（生の HTML は無効）。省略時は `text`",
          refs: "この考察の根拠にしたブロック（10 件まで）。文書に無い `blockId` は、取り除いて `insight_ref_not_found` を出す（厳格モードではエラー）",
          reviewStatus:
            "文章の出どころ。`ai` は AI が書いたまま、`reviewed` は人が確認した、`edited` は人が直した。省略時は `ai`",
          original:
            "人が直す前の AI の文章。`reviewStatus` が `edited` のときの記録で、画面には出さない。文字数の合計が 20,000 を超えると、取り除いて警告する（厳格モードではエラー）",
          claims:
            "文章に書いた数値を、データと照らし合わせる一覧（50 件まで）。結果は診断だけで、表示は変えない。1 件でも形が誤っていると `claims` ごと取り除いて警告する（厳格モードではエラー）。`reviewStatus` が `edited` の考察は照らし合わせない。`insightSchema` には含まない",
        }),
        ...fields(`${at}/properties/props/properties/claims/items`, {
          text: "文章のどの数値かのメモ（1〜200 文字）。照合には使わない",
          dataset:
            '照らし合わせるデータセット（`datasets` のキー）。`inline` は読み込み時に比べる。`url` と `paging: "none"` の `ref` は、ほかのブロックが行を取ってきたときに比べる。`page` と `cursor` の `ref` は比べられず `claim_unverifiable` になる',
          where:
            "行を選ぶ条件（列の `key` と値、1〜10 個）。すべて一致する行が、ちょうど 1 行でなければ `claim_row_not_found`",
          field: "比べる number の列の `key`",
          value: "文章に書いた数値",
          tolerance: "許容する差の絶対値。既定 0。浮動小数点の誤差の分は一致とみなす",
        }),
        ...fields(`${at}/properties/props/properties/refs/items`, {
          blockId: "根拠にしたブロックの `id`",
          label: "リンクの表示名（1〜100 文字）。省略時はそのブロックの `title`",
        }),
        ...fields(`${at}/properties/props/properties/original`, {
          summary: "直す前のまとめ",
          highlights: "直す前の良い点",
          concerns: "直す前の懸念点",
          format: "直す前の文章の形式",
        }),
        ...fields(
          `${at}/properties/props/properties/original/properties/highlights/anyOf/0/items`,
          {
            text: "直す前の良い点の文章",
          },
        ),
        ...fields(`${at}/properties/props/properties/original/properties/concerns/anyOf/0/items`, {
          text: "直す前の懸念点の文章",
        }),
        ...fields(list("highlights"), { text: "良い点の文章" }),
        ...fields(list("concerns"), { text: "懸念点の文章" }),
      };
    },
  ),

  ...block(
    "repeat",
    "同じグラフや表を、ある列の値ごとに並べるブロック。`props.template` に繰り返すブロックを 1 つ書く。子のブロックは持たない。",
    (at) =>
      props(at, {
        by: "値ごとに分ける列の `key`（string・number・boolean・date の列）",
        template:
          "繰り返すブロック（`chart`・`table`・`custom`）。`dataset`（repeat のものを使う）・`title`・`when`・`visibility`・`layout`（`minHeight` を除く）・`print.breakBefore`・`print.keepTogether` は書いても使わない（repeat に書く）。`transform` と `print.maxRows` は repeat ではなくここに書く。`ref` のデータセットでは `table` だけ",
        values:
          "繰り返す値（1〜100 件）。書いた順に並べる。列の型に合う値を書く（date 列は日付の形の文字列）。`ref` のデータセットでは必須（boolean は使えない）。省略時は行に出てくる順（`null` は除く）",
        max: "並べる数の上限。既定 24",
        columns: "1 行に並べる数。既定 3",
      }),
    { dataset: "繰り返しのもとになるデータセット（`datasets` のキー）" },
  ),

  ...block("markdown", "markdown の文章を表示するブロック。", (at) =>
    props(at, {
      content:
        "markdown の本文。生の HTML は無効で、画像は使えない。リンクは http・https・mailto だけ",
    }),
  ),

  ...block(
    "stack",
    "子のブロックを縦か横に並べるコンテナ。子の `colSpan` は無視する。root には置けない。",
    (at) => ({
      ...props(at, {
        direction:
          "並べる向き。`horizontal` は子を同じ幅で 1 行に並べ（折り返さない）、狭い幅では縦に並べる。既定 `vertical`",
        gap: "子の間隔。既定 `md`",
        align: "子の揃え方。既定 `stretch`",
      }),
      ...fields(at, { children: "子のブロック" }),
    }),
  ),

  ...block(
    "section",
    "見出しを持つ章のコンテナ。子は grid と同じ 12 列のグリッドに並べる。root には置けない。",
    (at) => ({
      ...props(at, {
        numbered: "見出しに番号（1、1.1 …）を付ける。既定 `true`",
        collapsible: "章を開け閉めできるようにする（画面だけ。印刷では常に開く）。既定 `false`",
        defaultOpen: "`collapsible` のときの最初の状態。既定 `true`（開く）",
        accordionGroup:
          "同じ名前の章は、同時に 1 つだけ開く。開いた章の内側へ 1 段ずつ入れ子になった同じ名前の章は、一緒に開ける（同じ章の中の兄弟どうしは 1 つだけ。1〜50 文字）。`collapsible` のときだけ働く",
        notes:
          "スライドにしたときの発表者ノート（1〜2000 文字のプレーンテキスト）。段落は改行（LF）で区切る。HTML としても Markdown としても描画しない。制御文字は LF だけ使える（CR・CRLF・タブ・双方向制御は不可）",
      }),
      ...fields(at, { children: "章の中のブロック" }),
    }),
    {
      title: "章の見出し。番号は自動で付くので書かない。`title` の無い section には番号が付かない",
    },
  ),

  ...block(
    "page_break",
    "改ページのブロック。dashboard では何も出さず、report の画面では破線を出し、印刷ではそこで改ページする。grid・縦並びの stack・section の直接の子のときだけ働く。",
  ),

  ...block("callout", "注意書きや補足を目立たせるブロック。文章は `body` に書く。", (at) => {
    const original = `${at}/properties/props/properties/original`;
    return {
      ...props(at, {
        tone: "意味に合わせた色。`info`・`warning`・`success`。既定 `info`",
        body: "本文（1〜10000 文字）。`format` が `markdown` のときは markdown（生の HTML は無効）",
        format: "本文の形式。`text` か `markdown`。省略時は `text`",
        reviewStatus:
          "文章の出どころ。`ai` は AI が書いたまま、`reviewed` は人が確認した、`edited` は人が直した。省略時は `ai`",
        original:
          "人が直す前の AI の文章。画面には出さない。20,000 文字を超えると、取り除いて警告する（厳格モードではエラー）",
      }),
      ...fields(original, { body: "直す前の本文", format: "直す前の本文の形式" }),
    };
  }),

  ...block(
    "image",
    "画像のブロック。`src` は `data:image/(png|jpeg|webp|gif);base64,…` か `https://…` だけ。SVG・http・相対パスは使えない。",
    (at) =>
      props(at, {
        src: "画像の場所。base64 の data URI か https の URL（3000000 文字まで）",
        alt: "画像の説明文（0〜500 文字）。飾りの画像は空の文字列にする",
        caption: "画像の下に出す説明（1〜500 文字）",
        width: "表示する幅（px、1〜10000）。省略時は画像の幅",
        height: "表示する高さ（px、1〜10000）。省略時は画像の高さ",
      }),
  ),

  ...block("divider", "区切り線のブロック。`label` を書くと、線の中に文字を出す。", (at) =>
    props(at, { label: "線の中に出す文字（1〜100 文字）" }),
  ),

  ...block(
    "custom",
    "アプリが `defineBlock` で登録する独自のブロック。登録していない `name` は代替表示になる。",
    (at) =>
      fields(at, {
        name: "登録したブロックの名前",
        props: "ブロックに渡す値。形は、登録した Zod スキーマで検証する",
      }),
  ),
};
