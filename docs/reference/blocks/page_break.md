<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# `page_break` ブロック

改ページのブロック。dashboard では何も出さず、report の画面では破線を出し、印刷ではそこで改ページする。grid・縦並びの stack・section の直接の子のときだけ働く。（v0.2 から）

下の表のほかに、[ブロックの共通フィールド](../blocks.md) を書ける。

## フィールド

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `type` | `"page_break"` | ✓ |  | ブロックの種類 |
