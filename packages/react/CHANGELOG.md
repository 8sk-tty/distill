# @8sk-tty/distill

## 0.1.0

### Minor Changes

- b3e2569: v0.1 の初版。
  
  - `@8sk-tty/distill`: `DistillRenderer`（ダッシュボードと A4 レポート、grid / switch / kpi_grid / chart / table / insight / markdown / custom）、ref データセットの resolver、印刷（`useDistillPrint`、`target="print"`、Ctrl+P）、ビルド済みの `styles.css` を提供する。README に既知の制約（Ctrl+P まわり）を記載。
  - `@8sk-tty/distill-schema`: スキーマ v1 の初版。文書の型、ブロック単位の検証（`safeParseDocument` / `parseDocument`）、JSON Schema の出力（`toJSONSchema`）、LLM 用の `insightSchema` を追加。JSON Schema を `@8sk-tty/distill-schema/v1.json` として同梱する。

### Patch Changes

- Updated dependencies [b3e2569]
  - @8sk-tty/distill-schema@0.1.0
