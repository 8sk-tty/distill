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

/** A block kind: the fields every block has, then its own. `common` replaces a shared text. */
function block(
  type: string,
  text: string,
  own: (at: string) => Texts = () => ({}),
  common: Texts = {},
): Texts {
  return kind(type, text, (at) => ({
    ...fields(at, {
      id: "ブロックの id。文書内で一意にする。重複すると、同じ id のブロックはどれも代替表示になる（root だけは代替表示にせず、重複を知らせる）",
      type: "ブロックの種類",
      title: "見出し",
      description: "見出しに添える補足",
      dataset: "使うデータセット（`datasets` のキー）",
      layout: "幅と並び順の指定",
      visibility: "表示するモード。省略時はすべてのモードで表示する。`slides` は予約",
      print: "印刷の指定",
      ...common,
    }),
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
    filters:
      "データを絞り込むフィルタの定義。絞り込みは v0.2 の機能で、v0.1 の Renderer は受け付けて無視し、警告する",
    report: "帳票（印刷）の設定",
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

  ...fields("/properties/report", {
    cover: "印刷の先頭に、`meta` から作る表紙を付ける。既定 `false`",
    pageNumbers:
      "印刷の各ページにページ番号を出す。表紙には出さないが、総ページ数には含める。既定 `false`。ブラウザが対応していない場合と、画面に描画したまま Ctrl+P で印刷する場合は出ない",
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
    "行を resolver（利用者が渡す関数）からページ単位で取得するデータセット。chart ブロックからは参照できない。",
    (at) => ({
      ...fields(at, {
        type: "データセットの種類",
        sourceKey: "行を返す resolver の名前",
        columns: "列定義。行を JSON に持たないデータセットでも必須",
      }),
      ...column(`${at}/properties/columns/items`),
    }),
  ),
  ...kind(
    "url",
    "予約の種類で、まだ使えない。このデータセットを参照するブロックは代替表示になる。",
    (at) => fields(at, { type: "データセットの種類" }),
  ),

  ...fields(filter, {
    id: "フィルタの id。フィルタの間で一意にする（重複したフィルタはどれも使わない）。ブロックの id とは別に数える",
    type: "フィルタの種類。`select` は 1 つ選んで一致、`multi_select` は複数選んでどれかに一致、`date_range` は両端を含む期間、`search` は大文字と小文字を区別しない部分一致",
    label: "フィルタの表示名",
    options:
      "`select` と `multi_select` の選択肢。省略時と空の配列は、結びついた inline のデータセットの値から作る（ref だけに結びつける場合は省略できない）。number の列には数値を表す文字列を書く",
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
        comparisons: "前月比などの比較。表示するのは先頭の 1 件",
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
      const series = `${at}/properties/props/properties/series/items`;
      return {
        ...props(at, {
          chartType:
            "グラフの種類。`bar`・`line`・`area` のほかは後の版のための予約を含み、対応していない Renderer では代替表示にして警告する",
          x: "横軸にする列の `key`。データからは推測しない",
          series: "系列。縦軸の整形は先頭の系列で決まる",
          stacked: "系列を積み上げる。既定 `false`",
        }),
        ...fields(series, {
          field: "値の列の `key`",
          label: "系列の名前。省略時は列の `label`（無ければ `key`）",
          format: "系列の値の整形。省略時は列の `format`",
        }),
        ...format(`${series}/properties/format`),
      };
    },
    { dataset: "グラフにするデータセット（`datasets` のキー）。inline のデータセットだけを使える" },
  ),

  ...block(
    "table",
    "表のブロック。inline と ref のデータセットを使える。",
    (at) => {
      const table = `${at}/properties/props`;
      return {
        ...props(at, {
          columns:
            "表示する列の `key` を、表示する順に書く。省略時と空の配列は全列。列に無いキーと重複は、取り除いて警告する（厳格モードではエラー）",
          defaultSort: "最初の並び順。表示する列だけを指定できる",
          totalRow:
            "合計行。文書に書いた値をそのまま出す（ライブラリは合計しない）。データセットにフィルタがかかっている間は隠す。CSV には含めない",
          frozenColumns: "横にスクロールしても固定する、先頭の列の数。既定 0",
          mobile:
            "狭い幅での表示。`scroll` は表の中で横にスクロールし、`cards` は 1 行を 1 枚のカードにする。既定 `scroll`",
          csv: "`false` にすると、この表は CSV を書き出せない。既定 `true`。書き出しのボタンは、Renderer の `csvExport` が `true` のときだけ出る",
        }),
        ...fields(`${table}/properties/defaultSort/items`, {
          field: "並び替える列の `key`",
          dir: "`asc` は昇順、`desc` は降順",
        }),
        ...fields(`${table}/properties/totalRow`, {
          label: "合計行の見出し。表示している最初の列に出す。省略時は「合計」（英語では Total）",
          values:
            "列の `key` ごとの合計の値。列の `format` で整形する。列に無いキーは警告する（厳格モードではエラー）",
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
        }),
        ...fields(list("highlights"), { text: "良い点の文章" }),
        ...fields(list("concerns"), { text: "懸念点の文章" }),
      };
    },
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
