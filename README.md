# distill

集計済みデータと AI の考察テキストを 1 つの JSON で受け取り、ダッシュボード・A4 レポート・スライドを決定論的に描画する React ライブラリ。

## パッケージ

| パッケージ | 内容 | README |
|---|---|---|
| `@8sk-tty/distill` | React のレンダラー（ダッシュボード・A4 レポート・スライド・印刷） | [packages/react/README.md](packages/react/README.md) |
| `@8sk-tty/distill-schema` | 文書の型・検証・JSON Schema（React に依存しない） | [packages/schema/README.md](packages/schema/README.md) |
| `@8sk-tty/distill-cli` | 文書を検証する `distill validate` コマンド（バッチや CI で使う） | [packages/cli/README.md](packages/cli/README.md) |

## Playground

`pnpm --filter distill-playground dev` で、サンプルの表示と文書の編集を試せる。`https://example.com/` 配下の url データセットは生成した行を表示し（通信はしない）、それ以外の URL は拒否する。「Import CSV」ボタンかドラッグ＆ドロップで CSV を取り込むと、推定した列の型（変更できる）で inline のデータセットとしてエディターの JSON に追加する（UTF-8 か Shift_JIS、5 MB・50,000 行・500 列・500,000 セルまで。型に合わない値は `null`）。

## 文書

- リリース前の確認: [docs/release-check.md](docs/release-check.md)
- 印刷の手動確認: [docs/release/v1.0-print-check.md](docs/release/v1.0-print-check.md)（v1.0。以前の結果は [docs/print-check.md](docs/print-check.md)）
- 現状と決定事項: [docs/status.md](docs/status.md)
- 設計書: [docs/design/distill-design.html](docs/design/distill-design.html)

## ライセンス

[MIT](LICENSE)。npm にはまだ公開していない。脆弱性の知らせ方は [SECURITY.md](SECURITY.md)。
