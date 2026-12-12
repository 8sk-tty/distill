# @8sk-tty/distill-schema

## 0.2.0

### Minor Changes

- 0497ee1: `CONTAINER_TYPES` は「子ブロックを持つブロック」の意味になり、`stack` と `section` が加わった。ルートに置ける種類は、新しく公開する `ROOT_TYPES`（`grid` / `switch`）を使う。
- e857133: v0.2 のスキーマ（`filters`、`stack` / `section` / `page_break`、`report` ほか）を足す。
  
  - 厳格モードのエラーが増えた: `period_invalid`、`filter_duplicate_id`、`filter_binding_invalid`、`filter_default_invalid`。寛容な検証では警告で、該当する部分だけが無効になる。0.1.0 の厳格モードを通っていた文書も、これらで落ちることがある
  - `InvalidBlockNode` に省略可能な `numbered` が加わった
  - 登録されていない `custom` ブロックは `blocks` の有無にかかわらず `unknown_custom_block` で代替表示になる。`ParseOptions.blocks` の有無で変わるのは switch の `defaultValue` の検査だけ: 省略すると、登録されていないカスタムブロックを指していても通る（CLI と同じ）。`blocks: []` を含め渡すと `switch_default_not_found` になる

## 0.1.0

### Minor Changes

- b3e2569: v0.1 の初版。
  
  - `@8sk-tty/distill-schema`: スキーマ v1 の初版。文書の型、ブロック単位の検証（`safeParseDocument` / `parseDocument`）、JSON Schema の出力（`toJSONSchema`）、LLM 用の `insightSchema` を追加。JSON Schema を `@8sk-tty/distill-schema/v1.json` として同梱する。
