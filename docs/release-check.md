# リリース前の確認

公開（`changeset publish`）の前に、パックした tarball そのものが使える状態かを確かめる。公開はこの確認に含めない。

## 実行

```sh
pnpm release:check              # ビルド → パック → 中身の検査 → 利用者側の確認（next build まで）
pnpm release:check --skip-build # dist を作り直さない
pnpm release:check --no-next    # next build を省く（UNVERIFIED と記録される。終了コードは 2 になる）
pnpm release:check --allow-unverified  # UNVERIFIED だけなら終了コード 0 にする（要約には残る）
pnpm release:check --keep       # 一時ディレクトリを残す（失敗したとき・`UNVERIFIED` があるときは常に残り、パスが出る）
```

- 実装: `scripts/release-check/`（Node の ESM のみ、追加の依存なし）
- 一時ディレクトリは OS の temp 下に作る（リポジトリの外）。ログは `logs/` に残る。`FAIL` または `UNVERIFIED` があるときは削除せず、パスを出力する
- 終了コード（どの規則で決まったかは最後の行に出る）:
  - `0`: すべて ok。または `UNVERIFIED` だけで `--allow-unverified` を付けた
  - `1`: `FAIL` が 1 つでもある（ビルド・パック自体の失敗を含む）
  - `2`: `FAIL` は無いが `UNVERIFIED` がある（オフラインの install で解決できなかった、`--no-next` で省いた、など）。`--allow-unverified` を付けると `0`

## 検査の中身

| 区分 | 内容 |
|---|---|
| 凍結の基準 | 版が `1.0.0` かその先行版（`1.0.0-rc.0` など）のときだけ、ビルドより先に `freeze:capture --check` を回す。今のコードから作り直した公開面を全部の基準ファイルと `schema/v1.0.0.json`（`schema/v1.json` と同一のはず）に突き合わせ、何も書かず、古いファイル名を出して `FAIL`。直すには `pnpm --filter @8sk-tty/distill-schema freeze:capture --overwrite` で取り直して差分を確認する。1.0.0 より後は追加が正当なので回さない |
| パック | `pnpm build` の後、react・schema・CLI の 3 パッケージを `pnpm pack` で一時ディレクトリに出す |
| 必須ファイル | react: `dist/index.js` `dist/index.d.ts` `dist/styles.css` `README.md`。schema: `dist/index.js` `dist/index.d.ts` `v1.json` `v1.0.0.json` `README.md`。CLI: `dist/bin.js` `README.md`。どれかが無ければ失敗（どのパッケージも `package.json` も要る） |
| マニフェスト | パック後の `package.json` に `workspace:` の範囲が無い。`exports` が指すファイルがすべて tarball に入っている（`distill-source` 条件は除く） |
| 版 | パックした `@8sk-tty/distill` の `dist` の JS（複数のファイルに分かれている）のどれかにある `VERSION`（`src/version.ts`）が、パックした `package.json` の `version` と同じ。違えば失敗 |
| JSON Schema | tarball の `v1.json`・`v1.0.0.json` が `schema/` の同名ファイルとバイト単位で一致 |
| サイズ | tarball の大きさと、`dist` の JS（react は分かれたファイルごと）と CSS の生サイズと gzip。利用者のアプリが最初に読む量は `scripts/check-initial-load.mjs` で調べる |
| 型 | React 18.3 / 19 の利用者（`e2e/consumers/react18`・`react19` の `src` を再利用）を、パックした tarball を入れた一時ディレクトリで `tsc` |
| Node ESM | パックした schema を import（`e2e/consumers/node/index.mjs` を再利用）。続けて `@8sk-tty/distill-schema` の `v1.json`・`schema/v1.json`・`schema/v1.0.0.json` を `with { type: "json" }` で import し、`exports` 経由で通ること |
| `$schema` | `"$schema": "./node_modules/@8sk-tty/distill-schema/v1.json"` が実際に解決でき、リポジトリの ajv で正しい文書は通り、`version: "2"` の文書は落ちる |
| Vite | `@8sk-tty/distill` と `@8sk-tty/distill/styles.css` を import する最小のアプリを `vite build`。出力の CSS に `@layer distill` がある。JS の gzip は、最初に読む分と後から読む分に分けて出す |
| Next | `apps/example-next` の `next build`。**ワークスペースのビルドを使う**（tarball ではない） |

一時ディレクトリでの install は `--offline`。`@8sk-tty/distill` の schema への依存は、`pnpm-workspace.yaml` の `overrides` で tarball に差し替える（pnpm 12 は `package.json` の `pnpm` フィールドを読まない）。

## 結果（2026-12-09、v0.1 の準備ブランチ）

`pnpm release:check`: 16 ok / 0 failed / 0 unverified。

| パッケージ | ファイル | 生 | gzip |
|---|---|---|---|
| `@8sk-tty/distill` | `dist/index.js` | 199.9 kB | 58.4 kB |
| `@8sk-tty/distill` | `dist/styles.css` | 17.2 kB | 3.7 kB |
| `@8sk-tty/distill-schema` | `dist/index.js` | 39.5 kB | 11.7 kB |
| tarball | `@8sk-tty/distill` | 71.9 kB | |
| tarball | `@8sk-tty/distill-schema` | 24.6 kB | |

- Vite の最小アプリ（Recharts などを含む）の JS は 1065 kB（gzip 308.5 kB）、CSS は 17.3 kB（gzip 3.7 kB）
- React 18.3.1 + `@types/react` 18.3.32、React 19.3.1 + `@types/react` 19.3.3 の型は通る
- `pnpm changeset status`: `@8sk-tty/distill` と `@8sk-tty/distill-schema` がどちらも minor。その後 2026-12-09 に `pnpm version-packages` を実行し、両パッケージと `VERSION` は 0.1.0（changeset は消費され、各パッケージに CHANGELOG.md ができた）
- 版上げの前の changeset は `.changeset/release-v0-1.md` の 1 つだった（両パッケージ minor）。`changeset version` で消費され、各パッケージの CHANGELOG.md の 0.1.0 の項になった（各 CHANGELOG はそのパッケージの記述だけを残すよう手で整理）
- 版上げの後（0.1.0）にも `pnpm build` → `pnpm release:check --skip-build` を実行し、15 ok / 0 failed / 0 unverified（VERSION と manifest の一致を含む）。上のサイズは 0.0.0 で梱包したときの値

## 結果（2026-12-12、v0.2.0）

`pnpm release:check`: 20 ok / 0 failed / 0 unverified（終了コード 0）。private の `@8sk-tty/distill-cli` も、パックして一時ディレクトリに入れた `distill validate` が `samples/clean/kpi-dashboard.json` で終了コード 0。公開・タグ付けはしていない。

| パッケージ | ファイル | 生 | gzip |
|---|---|---|---|
| `@8sk-tty/distill` | `dist/index.js` | 313.0 kB | 90.4 kB |
| `@8sk-tty/distill` | `dist/styles.css` | 19.9 kB | 4.3 kB |
| `@8sk-tty/distill-schema` | `dist/index.js` | 52.4 kB | 15.0 kB |
| `@8sk-tty/distill-cli` | `dist/bin.js` | 8.8 kB | 3.4 kB |
| tarball | `@8sk-tty/distill` | 112.3 kB | |
| tarball | `@8sk-tty/distill-schema` | 30.8 kB | |
| tarball | `@8sk-tty/distill-cli` | 6.3 kB | |

- Vite の最小アプリ（Recharts などを含む）の JS は 1125.5 kB（gzip 327.4 kB）、CSS は 20.1 kB（gzip 4.3 kB）。0.1.0 から JS は約 60.5 kB（gzip 約 18.9 kB）増えた
- 3 パッケージとも 0.2.0。`pnpm changeset status --verbose` は 3 つとも minor（`.changeset/config.json` に `privatePackages: { version: true, tag: false }` を足したため。足さないと private の CLI は固定グループに入っても版が上がらない）。`pnpm version-packages` で changeset は消費され、`VERSION` も 0.2.0
- `pnpm build`、`pnpm --filter @8sk-tty/distill-schema smoke`、`pnpm check:consumers` はいずれも終了コード 0
- React 18.3.1 + `@types/react` 18.3.32、React 19.3.1 + `@types/react` 19.3.3 の型は通る
- `next build` は tarball ではなくワークスペースのビルドで確認した（0.1.0 と同じ）

## 結果（2026-12-18、v0.3.0）

`pnpm release:check`: 20 ok / 0 failed / 0 unverified（終了コード 0）。`pnpm version-packages` 直後のツリー（packages/ はこの後変えていない）で実行。公開・タグ付けはしていない。

| パッケージ | ファイル | 生 | gzip |
|---|---|---|---|
| `@8sk-tty/distill` | `dist/index.js` | 531.8 kB | 155.5 kB |
| `@8sk-tty/distill` | `dist/styles.css` | 28.7 kB | 5.6 kB |
| `@8sk-tty/distill-schema` | `dist/index.js` | 80.4 kB | 22.4 kB |
| `@8sk-tty/distill-cli` | `dist/bin.js` | 8.8 kB | 3.4 kB |
| tarball | `@8sk-tty/distill` | 187.9 kB | |
| tarball | `@8sk-tty/distill-schema` | 52.8 kB | |
| tarball | `@8sk-tty/distill-cli` | 6.4 kB | |

- Vite の最小アプリの JS は 1267.6 kB（gzip 369.7 kB）、CSS は 28.9 kB（gzip 5.6 kB）。0.2.0 から JS は約 142.1 kB（gzip 約 42.3 kB）増えた（M3 の部品・グラフ・表の機能）
- 3 パッケージとも 0.3.0。`pnpm version-packages` で changeset 3 件を消費し、`VERSION` も 0.3.0
- Renderer が 0.3.0 になり `minRenderer: "0.3.0"` を満たしたので、M3 のサンプル（clean 6 件・props 2 件）の `pending` を外した
- `pnpm build`、`pnpm --filter @8sk-tty/distill-schema smoke`、`pnpm check:consumers` はいずれも終了コード 0。`next build` はワークスペースのビルドで確認

## 全部の例の axe と PDF（1.0.0-rc の前）

```sh
E2E_FULL=1 pnpm --filter distill-e2e exec playwright test --project=chromium full-axe full-pdf --workers=4
```

- `samples/clean` と `samples/edge` はフォルダから読むので、例を足すと対象に入る
- axe: 全部の例 × 3 モード × 明暗（`e2e/tests/full-axe.spec.ts`。`a11y.spec.ts` が確かめる明るい配色の dashboard と report は除く）
- PDF: 全部の例 × 3 モード × 印刷の 3 経路の中身（`e2e/tests/full-pdf.spec.ts`）。期待値は文書の JSON から作る（`e2e/fixtures/expected-print.ts`）。README に書いた欠け（スライドより高いブロック、スライドでの列の多い表の長い値の「…」）は spec の先頭に名前で挙げる。repeat の表のうちスライドに入りきらないものは、見出し・先頭の行・省いた件数の行が続き、出した行と省いた件数の和が全行になることを数える。表の行・合計行・小計行と KPI の数値は、文書が持つ件数以上が紙にあることを数える。表の行とグループの見出しは、文書の順（`defaultSort`・`transform.sort`・`groupBy`）に並ぶことも確かめる。絞り込みの条件は「ラベル: 値」の全体を確かめる。Ctrl+P は resolver の表も読み込み済みの行と省略行数まで確かめ、目次の無い経路どうしでは `ctrlp` と `direct` の文字が一致することも見る
- 見えないもの: 期待していない所（チャートのラベル、markdown の表）にも同じ並びの文字がある行の欠け。ほかにも同じ行が印刷される表の順序（`clean/m3-tables` の `detailed` と `no-csv`、12 行の `revenue-table`）。経路の間で差が出ない余分な内容
- 既知の制限: スライドは表の `rowDetail.print: "expanded"` の詳細を出さない（A4 は出す。例は `clean/m3-tables` の `detailed`。README の「既知の制約」24）。spec の `MISSING_ON_SLIDES` に挙げてあり、出すようにしたら外す
- 所要時間の目安: 約 5.5〜8.5 分（4 並列、2026-12-25 の実測は 320 秒、474 秒、509 秒。同じ機械で動くほかの作業で延びる）
- 手動の印刷確認（実際の印刷ダイアログ）は含まない

## 版を上げるときの手順

`packages/react/src/version.ts` の `VERSION` は文字列リテラルで、`minRenderer` の判定に使われる。`changeset version` は `package.json` の `version` だけを上げるので、そのままだと `VERSION` が古いまま残る。`scripts/sync-version.mjs` が `packages/react/package.json` の `version` を `version.ts` の文字列リテラルに書き込む（コメントは残す。同じ値なら何もしない。`VERSION` の行が見つからなければメッセージを出して終了コード 1）。

1. `pnpm version-packages`（= `changeset version && node scripts/sync-version.mjs`）
2. `pnpm test`（`packages/react/test/version.test.ts` が `VERSION` と `package.json` の一致を見る）
3. `pnpm release:check`（パックした tarball の `VERSION` と `version` の不一致も失敗にする）

`changeset version` だけを単独で実行しない。実行した場合は `node scripts/sync-version.mjs` を続けて回す。

## 検査していないこと・残り

- `next build` は tarball ではなくワークスペースのビルドで確認した。tarball での確認は未実施
- 実際の npm レジストリからの install は未確認（公開していない）
- JSON Schema は、`$id` の URL（GitHub Pages）には置かない（社内向けのため。2026-12-10）
- 印刷の手動確認: [release/v1.0-print-check.md](release/v1.0-print-check.md)。以前の結果は [print-check.md](print-check.md)（Safari / Firefox / iOS は未確認）
- ajv が `strict mode: use allowUnionTypes ...`（`datasets` の `rows`）の警告を出す。検証の結果には影響しないが、公開する JSON Schema を strict な ajv で読むと出る

## 公開前に決めること（2026-12-10 に決定）

- (a) 公開形態は社内向けのプライベートライブラリに決定（2026-12-10）。OSS にするときは MIT で、両パッケージに `license` と LICENSE ファイルを足し、`release:check` の必須ファイルに入れる
- (b) `.changeset/config.json` の `access` は `restricted` のまま。OSS 公開にするときに `public`
