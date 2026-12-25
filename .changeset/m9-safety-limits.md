---
"@8sk-tty/distill": minor
"@8sk-tty/distill-schema": minor
"@8sk-tty/distill-cli": minor
---

v0.9。大きすぎる文書でブラウザやサーバーが止まらないように上限を付け、攻撃用のデータで安全を点検する。3 パッケージは固定グループで同じ 0.9.0 になる。

0.8 から見た目・動きが変わること。

- **文書の大きさに既定の上限が付く**。主なものは、1 データセット 100,000 行・200 万セル、ブロック 2,000、チャート 300、1 チャート 10,000 点、1 つの文字列 100,000 文字。超えた分は切るか代替表示にし、読む人に知らせを出す
- **厳格モード（`strict: true`）と `distill validate` では、上限を超えた文書がエラーになる**。0.8 で通っていた大きな文書が落ちることがある。`strict` は `limits` で上限を変えられる。CLI は既定の上限だけ
- 切った行は CSV の書き出しにも入らない
- 1 チャートが 10,000 点を超えると、グラフの代わりに知らせを出す。フィルタで減れば描く
- 点が 1,000 を超えるチャートと、チャートが 20 個を超える文書のチャートは、登場の動きを付けない
- 20,000 文字を超える markdown と、解析や表示が重くなりすぎる markdown（深すぎる入れ子、10,000 個を超える表のセルなど）は、装飾なしの文字として全文を出す
- 同じブロック・データセット・フィルタの同じ診断は 100 件までで、残りは `diagnostics_truncated` にまとめる

足したもの。

- `DistillRenderer` の prop `limits`、`safeParseDocument` と `getInitialQueries` のオプション `limits`（型 `DistillLimits`、既定 `DEFAULT_LIMITS`）。Renderer と `getInitialQueries` には同じ値を渡す
- `ParsedDocument.truncated`: 何を切ったか
- `messages` のキー `rowsTruncated`・`valuesTruncated`・`blocksTruncated`・`filtersDropped`・`chartLimit`・`chartTooManyPoints`。`Messages` 型の全部のキーを自分で並べているコードは、型のためにこの 6 つを足す必要がある
- 上限の診断のコード。`DiagnosticCode` で網羅的に分岐しているコードには既定の枝を置く
- README の「大きさの上限」と「安全」の節

動かすときに気をつけること。

- 既定より大きい上限を渡すと、描画が遅くなり、ブラウザが止まることがある
- 文書の書き方は増えていないので、`minRenderer` を上げる必要は無い
