# distill

集計済みデータと AI の考察テキストを 1 つの JSON で受け取り、ダッシュボードと A4 レポートを毎回同じ結果で描画する React ライブラリ（利用者はバッチ処理で JSON を作るアプリ開発者）。

## スタック
- ランタイム / テスト: Node.js（ESM 専用で配布）。スキーマとロジックは `bun test`、画面と PDF は Playwright
- パッケージ管理: pnpm workspaces（npm / yarn は使わない）。リリースは Changesets
- 主要ライブラリ: Zod 4、React 18.3 以上、Recharts 3、TanStack Virtual、react-markdown + mdast-util-gfm / micromark-extension-gfm、ビルドは tsdown、CSS は Tailwind v4 でビルドして同梱
- DB・認証・デプロイ: なし（npm パッケージ。Playground と example-next はローカルで動かす）

## シークレット（`.env` は作らない）
- 現状は不要（ライブラリで秘密情報を扱わない）。必要になったら `infisical init` してここに記録する

## 依存関係
- worktree ごとに `pnpm install --frozen-lockfile --prefer-offline`（`node_modules` は共有・シンボリックリンクにしない）
- パッケージの追加はユーザーの承認後（子 Agent は提案だけ）。承認済みの一覧は `docs/status.md`

## 検証コマンド（すべて実行確認済みのものだけ書く）
- テスト: `pnpm test`（e2e を除く各パッケージで `bun test`。react パッケージは `--conditions=distill-source` でソースを参照。Playwright は起動しない）
- 型: `pnpm typecheck`
- lint: `pnpm lint`（Oxlint。エラーで失敗し、警告では失敗しない。自動修正は `pnpm lint:fix`。設定は `.oxlintrc.json`）
- 書式: `pnpm format:check`（Oxfmt。整形して反映するのは `pnpm format`。設定は `.oxfmtrc.json`。整形が 1 回で収束しないファイルがあるので、`format:check` が落ちたら `pnpm format` を 2 回流す）
- ビルド: `pnpm build`（schema → react → apps / hosts の順）、続けて `pnpm --filter @8sk-tty/distill-schema smoke`
- 最初に読み込む量: `pnpm build` の後に `node scripts/check-initial-load.mjs`（小さな Vite アプリの本番ビルドで、入口が静的に読む範囲の gzip の上限と、Recharts・スライドの計画・markdown の書き出しが入っていないことを調べる。CI でも走る。上限はスクリプトの `LIMIT_KB`）
- CLI: `pnpm --filter @8sk-tty/distill-schema build` と `pnpm --filter @8sk-tty/distill-cli build` の後に `node packages/cli/dist/bin.js validate samples/clean/kpi-dashboard.json`（有効なら `OK` で終了コード 0、無効な文書があれば 1）。テストは `pnpm --filter @8sk-tty/distill-cli test`（`pnpm test` にも入る）
- registry: `pnpm --filter distill-registry test`（コピー用部品の `registry/test`。`pnpm test` にも入る）
- 利用者側の確認: `pnpm check:consumers`（`pnpm build` の後。React 18.3 / 19 と example-next で dist の型、Node の ESM で schema を import、React 18.3 のサーバー描画で React の警告が出ないこと）
- Node の下限（`engines` の `>=22.0.0`）: `pnpm build` の後に、Node 22.0.0 で `node scripts/check-node-floor.mjs`（schema・CLI・サーバー描画。ほかの版の Node では失敗する）
- 依存の脆弱性: `pnpm audit --prod --audit-level high`（配布する依存だけ。CI でも走る）
- ドキュメントサイト（`apps/docs`）: 最初に `pnpm build`（サイトはライブラリの `dist` を読む。内部リンクの検査も走る）。テストは `pnpm --filter distill-docs test`（`pnpm test` にも入る）。ブラウザの確認は `node apps/docs/test/check-preview.mjs`（全ページを明暗で開き、コンソール・外部通信・実例の描画・axe と検索を調べる。`--react18` は React 18.3、`--dev` は `astro dev` でトップページだけ。初回は e2e の chromium が必要。ポートは 5821 / 5822。`pnpm test` と CI には入らない）。`astro` を直接動かすエージェントは `ASTRO_DEV_BACKGROUND=0` と `ASTRO_PREVIEW_BACKGROUND=0` を付ける
- e2e: `pnpm e2e`（Playwright。初回は `pnpm --filter distill-e2e exec playwright install chromium`。事前のビルドは不要。起動時に CSS を作り、playground の全ページをソースからまとめて配信する（`apps/playground` の `e2e` スクリプト。React は開発版。実行中のソース変更は反映されないので、直したら起動し直す）。worktree ごとに `PLAYGROUND_PORT` を変える。既定 5173）。`pnpm e2e` は chromium だけ（`test` が `--project=chromium` 固定なので、`pnpm e2e -- --project=webkit` は chromium も回る。ほかのブラウザは `pnpm --filter distill-e2e exec playwright test --project=<名前>` か `test:xb`）。単一 spec は `pnpm --filter distill-e2e exec playwright test --project=chromium <spec>`（`--project` を付けないと firefox / webkit も起動し、入れていない環境で落ちる）。`pnpm --filter distill-e2e test:xb` は `@cross-browser` を付けた spec だけを Firefox と WebKit で回す（初回は `pnpm --filter distill-e2e exec playwright install firefox webkit`）。macOS で Firefox が「Could not find profile folder」で起動しないときは、`CFFIXED_USER_HOME=<空の一時フォルダ>` を付ける（中に `Library/Caches` と `Library/Application Support` を作っておく）
- 全部の例の確認（1.0.0-rc の前。長いので既定では飛ばす）: `E2E_FULL=1 pnpm --filter distill-e2e exec playwright test --project=chromium full-axe full-pdf --workers=4`（`samples/clean` と `samples/edge` の全部 × 3 モード。axe は明暗、PDF は 3 経路の中身。約 8.5 分。2026-12-25 の実測で、ほかの作業と共有する機械（負荷平均 約 20））
- スキーマを変えたら `pnpm --filter @8sk-tty/distill-schema generate:json-schema` で `schema/v1.json` を作り直す（テストで差分を検出）。JSON Schema のスナップショットは `bun test -u` で更新し、差分をレビューする

- テスト・型・lint の対象から `.worktrees/` を除外する（メインのチェックアウトで走らせると、ネストした worktree の複製コードまで拾う）。各 worktree の中で実行する。

## ドメイン
- 用語: `GLOSSARY.md`
- 決定記録: `docs/adr/`。範囲と版は `docs/roadmap.md`、M3 以降の詳細設計は `docs/design/v1/`、それ以外の仕様は `docs/design/distill-design.html`（食い違ったら ADR を優先し、設計書を直す。版の表記は `docs/roadmap.md` を優先する）
- 境界（並列化の単位）: `packages/schema` / `packages/react` / `packages/cli` / `registry` / `apps/playground` / `apps/example-next` / `apps/docs` / `examples` / `e2e`

## プロジェクト固有の注意
- `packages/schema` は zod 以外に依存しない（React を import しない）。サーバーで使う関数は schema パッケージからだけ出す
- `"use client"` はライブラリのパッケージのうち react パッケージの出力にだけ付ける（`packages/schema` と `packages/cli` には付けない）。利用者のアプリ（`apps/example-next` など）は、自分の client コンポーネントに自分で付ける
- スキーマ v1 の中で許す変更は、省略可能なフィールドの追加・新しいブロック種別の追加・列挙値の追加・既存フィールドで受け付ける値を広げる変更だけ（ADR 0002 A-6）
- 未知のブロック・不正なブロックは代替表示にして、文書全体を失敗させない
- AI が書いた文章を HTML として描画しない（markdown の生 HTML は無効）
- ライブラリ内で集計・LLM 呼び出し・サーバー側 PDF 生成をしない（ADR 0001）
- CSS のクラスは `ds:` 接頭辞、出力は `@layer distill` の中（ADR 0003）
- 例外: `registry/` のコピー用部品は利用者のアプリでビルドするため、ホストの Tailwind クラスを使い `ds:` を付けない（`registry/test` で確認）
- テスト用 JSON とテストを先に書いてから実装する

## レビュー規則
- `REVIEW.md` に書く。コードを書く前に読む（`/code-review` も読む）

## リスク判定（自動マージ）
```risk-policy
auto_merge: on
required_check: check
required_check: e2e (1/4)
required_check: e2e (2/4)
required_check: e2e (3/4)
required_check: e2e (4/4)
sensitive: packages/schema/src/*
sensitive: schema/*
sensitive: .changeset/*
sensitive: docs/design/*
```
- 例外: GitHub Actions が課金の理由で起動しない間は、`.github/workflows/ci.yml` の全手順を PR の head でローカルに実行し、すべて通れば GitHub のチェックの代わりにする（Firefox は 1.0 の前にまとめて確認するので待たない）。証拠は PR の「確認」に書く。ほかの条件は変えない。Actions が復旧したら GitHub のチェックに戻す

## ユーザー確認が必要な操作
- npm への公開、`.env*` の読み取り、依存パッケージの追加、ADR の承認（例外: 上の自動マージの条件を満たした PR の main へのマージは事前承認済み。npm への公開は含まない）
