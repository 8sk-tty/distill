<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# Distill スキーマ v1 リファレンス

Distill の文書（JSON）に書けるブロックとフィールドの一覧。

| ページ | 内容 |
| --- | --- |
| [文書](document.md) | 最上位のフィールド、`meta`、`report` |
| [データセット](datasets.md) | `datasets` と列定義 |
| [整形](format.md) | 数値と日付の `format` |
| [フィルタ](filters.md) | `filters` |
| [ブロックの共通フィールド](blocks.md) | どのブロックにも書けるフィールド、`layout`、`print` |

## ブロック

| 種類 | 内容 |
| --- | --- |
| [`grid`](blocks/grid.md) | 子のブロックを 12 列のグリッドに並べるコンテナ。root に置ける。 |
| [`switch`](blocks/switch.md) | 子のブロック（候補）を 1 つだけ表示するコンテナ。候補の名前は子の `title`（無ければ `id`）で、子の `colSpan` は無視する。root に置ける。 |
| [`kpi_grid`](blocks/kpi_grid.md) | KPI のカードを並べるブロック。 |
| [`chart`](blocks/chart.md) | グラフのブロック。`x` や `series` が指す列がデータセットに無いと、代替表示になる。 |
| [`table`](blocks/table.md) | 表のブロック。inline と ref のデータセットを使える。 |
| [`insight`](blocks/insight.md) | 考察（まとめ・良い点・懸念点）のブロック。LLM に `props` を生成させるときは `insightSchema` を使う。 |
| [`markdown`](blocks/markdown.md) | markdown の文章を表示するブロック。 |
| [`stack`](blocks/stack.md) | 子のブロックを縦か横に並べるコンテナ。子の `colSpan` は無視する。root には置けない。（v0.2 から） |
| [`section`](blocks/section.md) | 見出しを持つ章のコンテナ。子は grid と同じ 12 列のグリッドに並べる。root には置けない。（v0.2 から） |
| [`page_break`](blocks/page_break.md) | 改ページのブロック。dashboard では何も出さず、report の画面では破線を出し、印刷ではそこで改ページする。grid・縦並びの stack・section の直接の子のときだけ働く。（v0.2 から） |
| [`callout`](blocks/callout.md) | 注意書きや補足を目立たせるブロック。文章は `body` に書く。（v0.3 から） |
| [`image`](blocks/image.md) | 画像のブロック。`src` は `data:image/(png\|jpeg\|webp\|gif);base64,…` か `https://…` だけ。SVG・http・相対パスは使えない。（v0.3 から） |
| [`divider`](blocks/divider.md) | 区切り線のブロック。`label` を書くと、線の中に文字を出す。（v0.3 から） |
| [`repeat`](blocks/repeat.md) | 同じグラフや表を、ある列の値ごとに並べるブロック。`props.template` に繰り返すブロックを 1 つ書く。子のブロックは持たない。（v0.6 から） |
| [`custom`](blocks/custom.md) | アプリが `defineBlock` で登録する独自のブロック。登録していない `name` は代替表示になる。 |

## 検証の規則

- 厳格モード（CLI、Playground、公開している JSON Schema）は、未知のキーもエラーにする。描画するときの寛容な検証は、未知のキーを無視して警告する
- 未知のブロックや不正なブロックは、そのブロックだけが代替表示になる。文書全体は失敗しない（`root` がそうなった場合は、文書全体が 1 つの代替表示になる）
- 表の「必須」に ✓ があるフィールドは省略できない
