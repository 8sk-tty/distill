---
"@8sk-tty/distill-schema": minor
---

v0.2 のスキーマ（`filters`、`stack` / `section` / `page_break`、`report` ほか）を足す。

- 厳格モードのエラーが増えた: `period_invalid`、`filter_duplicate_id`、`filter_binding_invalid`、`filter_default_invalid`。寛容な検証では警告で、該当する部分だけが無効になる。0.1.0 の厳格モードを通っていた文書も、これらで落ちることがある
- `InvalidBlockNode` に省略可能な `numbered` が加わった
- `ParseOptions.blocks` を省略するとカスタムブロックは検査されない（CLI と同じ）。`blocks: []` は「登録なし」で、switch の `defaultValue` が登録されていないカスタムブロックを指すと `switch_default_not_found` になる
