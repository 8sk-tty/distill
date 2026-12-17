# distill

集計済みデータと AI の考察テキストを 1 つの JSON で受け取り、ダッシュボード・A4 レポート（v0.4 からスライド）を決定論的に描画する React ライブラリ。

## パッケージ

| パッケージ | 内容 | README |
|---|---|---|
| `@8sk-tty/distill` | React のレンダラー（ダッシュボード・A4 レポート・印刷） | [packages/react/README.md](packages/react/README.md) |
| `@8sk-tty/distill-schema` | 文書の型・検証・JSON Schema（React に依存しない） | [packages/schema/README.md](packages/schema/README.md) |
| `@8sk-tty/distill-cli` | 文書を検証する `distill` コマンド（非公開。このリポジトリから実行する） | [packages/cli/README.md](packages/cli/README.md) |

## 文書

- リリース前の確認: [docs/release-check.md](docs/release-check.md)
- 印刷の手動確認: [docs/print-check.md](docs/print-check.md)
- 現状と決定事項: [docs/status.md](docs/status.md)
- 設計書: [docs/design/distill-design.html](docs/design/distill-design.html)
