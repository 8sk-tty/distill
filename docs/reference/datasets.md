<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# データセット

データセットの定義。キーは、ブロックの `dataset` やフィルタの `bindings` から参照する名前。省略時は空

## `datasets.<キー>`（`inline`）

行を JSON に直接書くデータセット。

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `type` | `"inline"` | ✓ |  | データセットの種類 |
| `columns` | object[] | ✓ |  | 列定義 |
| `rows` | ({ [キー]: string \| number \| boolean \| null })[] | ✓ |  | 行。各行は列の `key` を名前にしたオブジェクトで、欠損は `null`。無いキーは欠損として扱い、列定義に無いキーは無視する。列の型に合わない値は欠損（「—」）として表示して警告する |

`x-` で始まるキーも書ける（ライブラリは無視する）。

## `datasets.<キー>.columns[]`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `key` | string | ✓ | 1 文字以上 | 列の名前。`rows` のキーにする。chart・table・filter はこの名前で列を指す |
| `label` | string |  |  | 列の表示名。省略時は `key` |
| `type` | `"string"` \| `"number"` \| `"boolean"` \| `"date"` \| `"datetime"` | ✓ |  | 値の型。date は `YYYY-MM-DD`（タイムゾーン変換しない暦日）、datetime はオフセット付き ISO 8601（`meta.timezone` で表示）、number は JSON の数値で書く |
| `format` | [Format](format.md) |  |  | この列の値の整形。chart の `series[].format` があれば、グラフではそちらを優先する |
| `align` | `"left"` \| `"center"` \| `"right"` |  |  | 文字の寄せ。省略時は number の列が `right`、ほかは `left` |
| `unit` | string |  |  | 値の単位を表す文字列。整形で単位を付けるには `format` の `style: "unit"` と `unit` を使う |
| `sortable` | boolean |  |  | `false` なら、この列の並べ替えの操作を出さない（既定は `true`）。`defaultSort`、`groupBy`、アプリの `state.sort` は効く（v1.0.0-rc.2 から） |

`x-` で始まるキーも書ける（ライブラリは無視する）。

## `datasets.<キー>`（`ref`）

行を resolver（利用者が渡す関数）から取得するデータセット。`paging` が `none` なら全行を一度に受け取り、chart ブロックからも参照できる。`page` と `cursor` はページ単位で取得し、chart ブロックからは参照できない。

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `type` | `"ref"` | ✓ |  | データセットの種類 |
| `sourceKey` | string | ✓ | 1 文字以上 | 行を返す resolver の名前 |
| `columns` | object[] | ✓ |  | 列定義。行を JSON に持たないデータセットでも必須 |
| `paging` | `"page"` \| `"cursor"` \| `"none"` |  |  | 行の受け取り方。`page` はページ番号、`cursor` はカーソル、`none` は全行を 1 回で返す。省略時は `page`。どの関数の prop（`resolvers` / `cursorResolvers` / `rowsResolvers`）で受けるかを決める（v0.3 から。`none` は v1.0.0-rc.2 から） |

`x-` で始まるキーも書ける（ライブラリは無視する）。

## `datasets.<キー>`（`url`）

行を URL から取得するデータセット。ライブラリは取得せず、利用者が渡す `urlHandler` が、許可リスト（`allowedUrls`）を通った URL だけを取得する。chart と table のどちらからも参照できる。

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `type` | `"url"` | ✓ |  | データセットの種類（`url` は v0.5 から） |
| `url` | string | ✓ | 1〜2048 文字 | 取得先の絶対 URL（`http://` か `https://`、スキームは小文字、空白と制御文字は使えない、2048 文字まで） |
| `format` | `"json"` \| `"csv"` |  |  | `urlHandler` に渡す目印。省略時は `json`。CSV の解析はホストの関数が行う |
| `columns` | object[] | ✓ |  | 列定義。行を JSON に持たないデータセットでも必須 |

`x-` で始まるキーも書ける（ライブラリは無視する）。
