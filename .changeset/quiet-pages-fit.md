---
"@8sk-tty/distill-schema": minor
"@8sk-tty/distill": minor
---

スキーマの追加: `ref` の `paging: "none"` と列の `sortable`。`paging: "none"` は、Renderer の `rowsResolvers` で全行を一度に受け取り、`url` と同じようにチャート・`repeat`・考察の数値の照合に使えます（照合は、ほかのブロックが行を取ってきたときに、描かれている insight だけです）。`sortable: false` の列は、画面の並べ替えの操作を出しません。カーソル方式（`cursorResolvers`）の応答は 100 行ちょうどでなくてよくなり、1 回 10,000 行まで何行でも返せます。`"none"` か `sortable` を使う文書には `minRenderer: "1.0.0"` を勧めます（rc の間は満たされません）。
