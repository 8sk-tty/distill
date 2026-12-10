<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# 整形（format）

列、KPI の値と比較、グラフの系列の `format` に書く。`Intl` のオプションのうち、下の表のキーと値だけを受け付ける。

- 範囲外の値や、組み合わせられない指定は、その `format` を使わず、既定の整形（数値は `decimal`、日付は `medium`）で描いて警告する。date の列の `timeStyle` だけは、そのキーを無視して残りの指定を使う
- 厳格モードでは、範囲外の値と、文書だけで判定できる組み合わせの誤り（桁数の大小、通貨や単位の指定漏れ、date の列の `timeStyle`）をエラーにする。実行環境の `Intl` が対応していない `unit` は、厳格モードでも警告にする
- グラフでは、系列の `format`、列の `format`、既定の順に優先する

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `style` | `"decimal"` \| `"percent"` \| `"currency"` \| `"unit"` |  |  | 数値の表し方。省略時は `decimal`。`currency` には `format.currency` か `meta.currency`、`unit` には `format.unit` が必要で、無ければ既定の整形にして警告する |
| `currency` | string |  | `^[A-Z]{3}$` | 通貨（ISO 4217、例 `JPY`）。省略時は `meta.currency` |
| `unit` | string |  | 1 文字以上 | `style: "unit"` の単位。Intl の単純単位の名前（例 `kilogram`） |
| `notation` | `"standard"` \| `"compact"` |  |  | 表記。`compact` は短縮表記 |
| `signDisplay` | `"auto"` \| `"always"` \| `"exceptZero"` \| `"never"` |  |  | 符号の出し方（Intl の `signDisplay`）。`exceptZero` は 0 以外に符号を付ける |
| `minimumFractionDigits` | integer |  | 0〜20 | 小数点以下の最小の桁数。最大の桁数より大きいと、既定の整形にして警告する |
| `maximumFractionDigits` | integer |  | 0〜20 | 小数点以下の最大の桁数 |
| `useGrouping` | boolean |  |  | 桁区切りを使うか |
| `dateStyle` | `"full"` \| `"long"` \| `"medium"` \| `"short"` |  |  | 日付の長さ（date と datetime の値）。省略時は `medium` |
| `timeStyle` | `"full"` \| `"long"` \| `"medium"` \| `"short"` |  |  | 時刻の長さ（datetime の値）。date の列に書くと無視して警告する |
