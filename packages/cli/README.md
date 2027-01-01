# @8sk-tty/distill-cli

Distill の文書（JSON）を、画面に出す前に検証する `distill` コマンド。バッチ処理や CI で、作った JSON をそのまま渡して使う。検証の中身は [`@8sk-tty/distill-schema`](../schema/README.md) の `safeParseDocument` と同じ。

## 入れ方

npm にはまだ公開していない。このリポジトリでパッケージのファイルを作り、使う側のアプリやバッチに入れる。

```sh
# このリポジトリで
pnpm install --frozen-lockfile
pnpm --filter @8sk-tty/distill-schema build
pnpm --filter @8sk-tty/distill-cli build
(cd packages/cli && pnpm pack --pack-destination ..)

# 使う側で（パスは、上で作ったファイルの場所。このリポジトリの packages/ の中にできる）
pnpm add -D ./8sk-tty-distill-cli-<版>.tgz
pnpm exec distill validate report.json
```

- 入れるファイルは 1 つでよい。検証の処理（`@8sk-tty/distill-schema`）はコマンドの中に入っていて、依存は `zod` だけ
- Node.js 22 以上
- `@8sk-tty/distill` と同じ版を使う。違う版では、使える機能と `minRenderer` の判定がずれる

CI での例。無効な文書があれば、終了コード 1 でジョブが止まる。

```yaml
- run: pnpm exec distill validate reports/*.json
```

## 使い方

```
distill validate [options] <file...|->
distill --help | --version
```

ファイルは複数指定できる。`-` は標準入力から読む。

```sh
distill validate report.json dashboard.json
generate-report | distill validate -
```

| フラグ                        | 内容                                                                                               |
| ----------------------------- | -------------------------------------------------------------------------------------------------- |
| （なし）                      | strict。未知のキー・未知のブロックなどもエラーにする                                               |
| `--tolerant`                  | 描画側と同じ寛容な検証。新しいスキーマで増えうるものは警告にする                                   |
| `--json`                      | 結果を JSON で出力する                                                                             |
| `--renderer-version <semver>` | 文書の `minRenderer` と比べる描画側のバージョン。既定はこの CLI の `package.json` の `version`     |
| `-h`、`--help` | 使い方を標準出力に出して、終了コード 0 で終わる |
| `-v`、`--version` | この CLI の版を標準出力に出して、終了コード 0 で終わる |

## 終了コード

| コード | 意味                                                                                                                                |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| 0      | すべて有効。警告があっても 0                                                                                                        |
| 1      | 無効な文書がある。JSON として読めない内容も含む                                                                                     |
| 2      | 使い方の誤り（コマンドやファイルがない、未知のフラグ、semver でない値）、読めないファイル、CLI の想定外のエラー（内容は標準エラー） |

推奨の大きさを超えた文書の知らせ（`charts_over_recommended` など、名前が `_over_recommended` で終わる 5 つ）は、strict でも警告なので、終了コードは変わらない。

複数のファイルは最後まで検証し、いちばん大きい終了コードを返す。

出力を読む側が先に終わっても（`| head -1` など）残りを検証して終了コードは変わらず、ほかの理由で出力に書けないときは 2 を返す。

## 出力

```
report.json: INVALID
  error    root.children[2].dataset  dataset_missing  Dataset "sales" is not defined
```

`--json` の形。`file` は指定したパス（標準入力は `-`）。

```json
{
  "results": [
    {
      "file": "report.json",
      "valid": true,
      "diagnostics": [],
      "unchecked": [],
      "advisories": []
    }
  ]
}
```

- `diagnostics`: `safeParseDocument` の診断そのまま（`unchecked` に移したものを除く）
- `unchecked`: 検証できなかったカスタムブロック
- `advisories`: この CLI からの推奨。結果には影響しない
- `error`: 検証できなかったときだけ付く。`code` は `unreadable_file` か `invalid_json`

文書の中の文字は、そのままでは出さない。制御文字と、CI のログが命令として読む並び（行頭の `::` と `##`）は、文字コードの表記に変える。`--json` では、JSON として読んだ値は変わらない。

## カスタムブロック

CLI にはアプリ独自のブロック（`"type": "custom"`）を登録できないので、その `props` は検証しない。`unknown_custom_block` はエラーにせず「Not checked」（`unchecked`）に出す。終了コードは変わらない。

- 検証しないのは `props` だけではない。そのブロックの `dataset` の参照先や、カスタムブロックどうしの `id` の重複も確かめない
- すべて検証するには、アプリ側で `safeParseDocument(json, { strict: true, blocks: [...] })` を呼ぶ

## v0.2 で増えた診断

`diagnostics` には、`safeParseDocument` の診断がそのまま入る。v0.2 で増えたコードは、strict（既定）ではエラー、`--tolerant` では警告になる。

| コード                   | 出るとき                                                                         |
| ------------------------ | -------------------------------------------------------------------------------- |
| `period_invalid`         | `meta.period` が暦に無い日付、または `from` が `to` より後                       |
| `filter_duplicate_id`    | `filters` の `id` が重複している                                                 |
| `filter_binding_invalid` | `bindings` の参照先のデータセットや列が無い、列の型がフィルタに合わない、など    |
| `filter_default_invalid` | `defaultValue` がフィルタの型や `options` に合わない                             |

0.1.0 の strict を通っていた文書でも、`filters` に重複した `id` や不備のある `bindings`・`defaultValue` があれば、新しく strict で終了コード 1 になる。詳しくは [`@8sk-tty/distill-schema` の README](../schema/README.md#v02-で増えた診断)。

## `minRenderer` の助言

文書が使う機能を調べ、それを描ける最も古い版を `minRenderer` に勧める（ADR 0002 の推奨。必須ではない）。書いていないか低いと `advisories` で知らせる。終了コードは変わらない。

- `min_renderer_missing`: `minRenderer` がない
- `min_renderer_too_low`: `minRenderer` が勧める版より前か、値を読み取れない

どちらにも `recommended`（勧める版）と `features`（その版が要る理由の機能）が付く。機能がどの版で入ったかは、[文書のリファレンス](../../docs/reference/document.md)の各項目にある。

- 既定の比較先はこの CLI の版。勧められた版を書けば、`--renderer-version` なしで通る
- 古い描画側を想定して、勧める版より前の `--renderer-version` を指定すると、`minRenderer` を書いた文書は `renderer_too_old` になる（助言にも、指定する版が出る）
- 1.0.0 の rc で増えた機能には、`"1.0.0-rc.2"` のように rc の版を勧める。`1.0.0` もこの指定を満たす

## 考察の数値の照合

inline のデータセットに対する `claims` の照合結果は、診断として出る。strict（既定）では `claim_unverifiable`（`paging` が `page` か `cursor` の `ref` のデータセット）以外がエラーになり、`--tolerant` では警告になる。`url` と `paging: "none"` の `ref` のデータセットは行が無いので照合しない。

## 互換性

1.x の間、コマンド名、フラグ、終了コードの意味、`--json` の項目は、追加だけにする。文の形の出力と `message` の文言は変わることがあるので、プログラムで読むときは `--json` を使う。全文は[変更の規則](../../apps/docs/src/content/docs/changes.md#約束するもの)。

## ライセンス

[MIT](../../LICENSE)
