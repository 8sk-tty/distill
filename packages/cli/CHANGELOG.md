# @8sk-tty/distill-cli

## 0.2.0

### Minor Changes

- e857133: `distill validate` を v0.2 に合わせる。版は `@8sk-tty/distill` と同じ 0.2.0 になる。
  
  - v0.2 の機能を使う文書に `minRenderer` が無いか低いと、助言を出す（終了コードは変わらない）。文言は「必要」ではなく「推奨」
  - `--json` の助言のコードを分けた: `minRenderer` が無いときは `min_renderer_missing`、0.2.0 より低い・読めないときは `min_renderer_too_low`。以前の 1 つのコードで絞っているスクリプトは更新する

### Patch Changes

- Updated dependencies [0497ee1]
- Updated dependencies [e857133]
  - @8sk-tty/distill-schema@0.2.0
