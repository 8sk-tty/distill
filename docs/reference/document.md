<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# 文書

文書の最上位のフィールド。

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `$schema` | string |  |  | この文書の JSON Schema の URL（`https://8sk-tty.github.io/distill/schema/v1.json`） |
| `version` | `"1"` | ✓ |  | スキーマのバージョン。`"1"` でない文書は、全体がエラーになる |
| `minRenderer` | string |  |  | 文書が必要とする `@8sk-tty/distill` の最低バージョン（semver、例 `0.2.0`）。満たさない Renderer は知らせたうえで、分かる範囲を描画する。v0.2 で増えた機能を使う文書には `0.2.0` を書くことを勧める |
| `meta` | object | ✓ |  | 文書のタイトルなどの情報 |
| `datasets` | { [キー]: object } |  |  | データセットの定義。キーは、ブロックの `dataset` やフィルタの `bindings` から参照する名前。省略時は空 |
| `filters` | object[] |  |  | データを絞り込むフィルタの定義。v0.1 の Renderer は受け付けて無視し、警告する（v0.2 から） |
| `report` | object |  |  | 帳票（印刷）の設定（v0.2 から） |
| `theme` | object |  |  | 文書の色の指定。不正なフィールドは取り除いて警告する（厳格モードではエラー）。ライブラリの CSS は、ここで受け付けた値だけを使う（v0.3 から） |
| `root` | [`grid`](blocks/grid.md) \| [`switch`](blocks/switch.md) | ✓ |  | ブロックの木の根。`grid` か `switch` を置く（`stack` と `section` は置けない） |

`x-` で始まるキーも書ける（ライブラリは無視する）。

- `datasets` の詳細: [データセット](datasets.md)
- `filters` の詳細: [フィルタ](filters.md)
- `root` の詳細: [ブロック](blocks.md)

## `meta`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `title` | string | ✓ |  | 文書のタイトル。寛容な検証では、無い場合は空文字として扱う |
| `subtitle` | string |  |  | 副題 |
| `generatedAt` | string |  | date-time 形式 | 文書を生成した日時。オフセット付き ISO 8601（例 `2026-01-31T09:00:00+09:00`） |
| `locale` | string |  | 1 文字以上 | 表示のロケール（BCP 47、例 `ja-JP`）。Renderer の `locale` prop があればそちらを優先する |
| `currency` | string |  | `^[A-Z]{3}$` | 既定の通貨（ISO 4217、例 `JPY`）。`format.currency` があればそちらを優先する |
| `timezone` | string |  | 1 文字以上 | datetime の値を表示するタイムゾーン（IANA 名、例 `Asia/Tokyo`）。既定 `UTC` |
| `period` | object |  |  | レポートの対象期間。両端を含む。暦に無い日付や、`from` が `to` より後の期間は無視して `period_invalid` を出す（厳格モードではエラー）（v0.2 から） |
| `author` | string |  | 1〜100 文字 | 作成者。1 行で書く（制御文字・改行・双方向の制御文字は使えない）（v0.2 から） |
| `confidentiality` | string |  | 1〜100 文字 | 機密区分（例「社外秘」）。表紙に出す。1 行で書く（制御文字・改行・双方向の制御文字は使えない）（v0.2 から） |

## `meta.period`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `from` | string | ✓ | `^\d{4}-\d{2}-\d{2}$` | 期間の初日（`YYYY-MM-DD`） |
| `to` | string | ✓ | `^\d{4}-\d{2}-\d{2}$` | 期間の末日（`YYYY-MM-DD`） |

## `report`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `cover` | boolean |  |  | 印刷の先頭に、`meta` から作る表紙を付ける。既定 `false` |
| `pageNumbers` | boolean |  |  | 印刷の各ページにページ番号を出す。表紙には出さないが、総ページ数には含める。既定 `false`。ブラウザが対応していない場合と、画面に描画したまま Ctrl+P で印刷する場合は出ない |
| `toc` | boolean |  |  | 章の見出しの一覧（目次）を出す。既定 `false`（スキーマに既定値は無く、Renderer が決める）（v0.4 から） |
| `tocDepth` | integer |  | 1〜3 | 目次に載せる章の深さ（1〜3）。`1` は最上位の章だけ。既定 2（スキーマに既定値は無く、Renderer が決める）（v0.4 から） |

## `theme`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `palette` | `"default"` \| `"colorblind"` \| `"grayscale"` \| string[] |  | 配列は 1〜12 件、各要素は `^#([0-9a-fA-F]{3}\|[0-9a-fA-F]{6})$` | 系列の色。プリセットの名前（`default`、色覚配慮の `colorblind`、白黒印刷向けの `grayscale`）か、`#rgb` / `#rrggbb` の色を 1〜12 個。知らないプリセットは `unknown_value` を出す。色は 16 進だけで、CSS の関数や名前は使えない（`colorblind`・`grayscale` は v0.7 から） |
| `colorScheme` | `"light"` \| `"dark"` \| `"auto"` |  |  | 配色。`light`・`dark`・`auto`（利用者の設定に従う）。省略時は Renderer の設定 |
