# @8sk-tty/distill-cli

Distill の文書（JSON）を、画面に出す前に検証する `distill` コマンド。バッチ処理や CI で、作った JSON をそのまま渡して使う。検証の中身は [`@8sk-tty/distill-schema`](../schema/README.md) の `safeParseDocument` と同じ。

npm には公開していない（`"private": true`）。このリポジトリから実行する。

## 実行

リポジトリのルートで、先にビルドする。

```sh
pnpm install --frozen-lockfile
pnpm --filter @8sk-tty/distill-schema build
pnpm --filter @8sk-tty/distill-cli build

node packages/cli/dist/bin.js validate samples/clean/kpi-dashboard.json
```

## 使い方

```
distill validate [options] <file...|->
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

## 終了コード

| コード | 意味                                                                                                                                |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| 0      | すべて有効。警告があっても 0                                                                                                        |
| 1      | 無効な文書がある。JSON として読めない内容も含む                                                                                     |
| 2      | 使い方の誤り（コマンドやファイルがない、未知のフラグ、semver でない値）、読めないファイル、CLI の想定外のエラー（内容は標準エラー） |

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

## v0.2 の機能と `minRenderer`

v0.2 で増えた機能を使う文書には `"minRenderer": "0.2.0"` を書くことを勧める（ADR 0002 の推奨。必須ではない）。書いていないか低いと `advisories` で知らせる（終了コードは変わらない）。

- `min_renderer_missing`: `minRenderer` がない
- `min_renderer_too_low`: `minRenderer` が `0.2.0` より前か、値を読み取れない

v0.2 で増えた機能:

- `report`
- `meta.period`・`meta.author`・`meta.confidentiality`
- 空でない `filters`
- `stack`・`section`・`page_break` ブロック
- テーブルの `props.totalRow`・`props.frozenColumns`・`props.mobile`・`props.csv`

CLI は v0.3〜v0.9 で増えた機能を見ない（助言は v0.2 の機能だけが対象で、勧める版は常に `0.2.0`）。v0.3 の文書でも、上の v0.2 の機能（折りたたみの `section` を含む `section` など）を使っていて `minRenderer` が無ければ、`0.2.0` を勧める `min_renderer_missing` が出る。`0.2.0` 以上を書いた文書には何も出ない。v0.3 の機能を使う文書は、助言に関わらず `"0.3.0"`、v0.4 の機能を使う文書は `"0.4.0"`、v0.5 の機能（`crossFilter`・`when`・`url` のデータセット）を使う文書は `"0.5.0"`、v0.6 の機能（`repeat`・insight の `claims`）を使う文書は `"0.6.0"`、v0.7 の機能（配色プリセット `colorblind` / `grayscale`、チャートの `dataLabels` / `legend` / `grid`）を使う文書は `"0.7.0"`、v0.8 の機能（`emptyMessage`）を使う文書は `"0.8.0"` を書く。

inline のデータセットに対する `claims` の照合結果は、診断として出る。strict（既定）では `claim_unverifiable`（`paging` が `page` か `cursor` の `ref` のデータセット）以外がエラーになり、`--tolerant` では警告になる。`url` と `paging: "none"` の `ref` のデータセットは行が無いので照合しない。

この CLI の版は `@8sk-tty/distill` と同じ固定グループで上がる（0.2.0 以降）。既定の比較先はこの CLI の版なので、`minRenderer: "0.2.0"` を書いた文書は `--renderer-version` なしで通る。古い描画側を想定して `--renderer-version` に 0.2.0 より前を指定したときは、その文書は `renderer_too_old` になる（推奨のメッセージにも、そのときは `--renderer-version 0.2.0` を指定するよう出る）。
