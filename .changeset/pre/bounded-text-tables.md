---
"@8sk-tty/distill-schema": minor
"@8sk-tty/distill": minor
"@8sk-tty/distill-cli": minor
---

厳格モードで新しく検出: `markdown_cells_limit_exceeded`。

- `limits.maxMarkdownTableCells`（既定 100,000）を追加しました。markdown の文章が描く表のセルの、文書全体の合計の上限です。超えるブロックは代替表示（文言のキー `markdownTableLimit`）にし、寛容な検証では警告です。型 `DistillLimits` と文言の型 `Messages` に必須の項目が 1 つずつ増えます（`limits` と `messages` に渡す値は一部だけでかまいません）。
- `url` か関数のデータを使う表が多い文書で、スライドと印刷の準備を速くしました。1 枚に収まらない列の行数を決める計算と、フィルターの値を比べる計算も速くしました。描く結果は変わりません。
- 絞り込みの要約で、アラビア語やヘブライ語の名前と値が、隣の文字の並びを変えないようにしました。
