# 現状（2026-12-28 時点。「決定事項」の大半は 2026-12-08〜2026-12-14 のもの）

## 段階
- M1（v0.1.0）、M2（v0.2.0）、M3（v0.3.0）は完了し、リリースの準備まで済んでいる（公開はしていない）。
- M4（v0.4: スライド）は完了し、リリースの準備まで済んでいる（公開はしていない）。
- M5（v0.5: クロスフィルタ・`when`・slots・`onBlockClick`・`initialData`・`url` データセット・Playground の CSV の取り込み）は実装が済み、バージョンを 0.5.0 に上げた。2026-12-23 にマージした。
- M6（v0.6: チャートアダプター・`repeat`・insight の数値の照合）は実装が済み、バージョンを 0.6.0 に上げた。2026-12-24 にマージした（公開はしていない）。
- M7（v0.7: 配色プリセット・`printPalette`・チャートの `dataLabels` / `legend` / `grid`・余白と文字組みのトークン）は実装が済み、2026-12-24 に main へマージした（0.7.0。公開はしていない）。
- M8（v0.8: 使う人への配慮。空・読み込み中・失敗の表示、`emptyMessage`、`--distill-row-height`、グラフの値のキーボード操作、省略した文字の全文、値のラベルの間引き）は実装が済み、2026-12-25 に main へマージした（0.8.0。公開はしていない）。
- M9（v0.9: 開発者の安全。文書の大きさの上限 `limits`、切ったことの知らせ、攻撃用データでの点検）は実装が済み、バージョンを 0.9.0 に上げた（公開はしていない）。
- M10（v1.0: スキーマと公開の型の凍結、文字の重なりの解消、紙で中身が欠けない表、ドキュメントサイト `apps/docs`、バッチ側のサンプル `examples/`、全サンプルの自動の総点検）は実装が済み、2026-12-25 に main へマージした（1.0.0-rc.1。公開はしていない）。
- 1.0.0-rc.2（全行を返す `rowsResolvers`、応答の行数が自由なカーソル方式、列の `sortable`、スライドの欠けの解消。`docs/design/v1/m10-rc2.md`）は実装が済み、バージョンを上げた（公開はしていない）。
- 1.0.0-rc.3（rc.2 のコードレビューとセキュリティの点検で見つかった不具合の修正。文書全体の合計の上限 4 つ。`docs/design/v1/m10-rc3.md`）は実装が済んだ（公開はしていない）。
- 1.0.0-rc.4（正式版の前の仕上げ。互換性の約束、Node.js の下限、見た目と入力の不具合の修正。`docs/design/v1/m10-rc4.md`）は実装が済んだ（公開はしていない）。
- 1.0.0-rc.5（`distill validate` をファイル 1 つで配布できる形にする、MIT ライセンス、考察の箇条書きと `contains` の上限。`docs/design/v1/m10-rc5.md`）は実装が済んだ（公開はしていない）。
- 1.0.0-rc.6（markdown の表の合計の上限、件数の 2 乗・3 乗で増える計算の解消、絞り込みの要約の文字の向き。`docs/design/v1/m10-rc6.md`）は実装が済んだ（公開はしていない）。
- 1.0.0-rc.7（最初に読み込む量の削減。グラフとスライドのページ割りを後から読む。`docs/design/v1/m10-rc7.md`）は実装が済んだ（公開はしていない）。
- 1.0.0-rc.8（推奨する大きさと、超えたときの警告。点の合計が多い文書では、グラフの登場の動きを付けない。`docs/design/v1/m10-rc8.md`）は実装が済んだ（公開はしていない）。1.0.0 にするかはユーザーが決める。
- 残り: 手動の確認（`docs/release/v1.0-print-check.md`。印刷 39 通りとその他の 3 行、日本語入力 6 つ × 2 ブラウザ）。
- 設計レビューは Claude Opus で3回行い、指摘はすべて設計書に反映した（`docs/design/reviews/`）。

## 成果物
| 物 | 場所 |
|---|---|
| 設計書（完成形の仕様と、フェーズごとのバッジ） | `docs/design/distill-design.html`（Artifact: https://claude.ai/artifact/8wNVrFjpv6TRP3DRWb9QFp） |
| 設計レビューの結果 | `docs/design/reviews/round-1.md`、`round-2.md`、`final.md` |

## 決定事項
- **パッケージ名**: `@8sk-tty/distill`（React）と `@8sk-tty/distill-schema`。どちらも個人スコープ。リポジトリは `8sk-tty/distill`。
- **公開形態**: リポジトリは公開、ライセンスは MIT（1.0.0-rc.5 から）。npm にはまだ公開しない（2026-12-30）。
- **1.0.0**: 司令塔は `1.0.0-rc` まで進め、利用者が最終確認して 1.0.0 にする（2026-12-10）。
- **React**: 18.3 以上。
- **配布**: ESM 専用。`tailwindcss` は peerDependencies に入れず、ビルド済みのCSSを同梱する（クラス名に `ds:` 接頭辞を付け、`@layer` で包む）。
- **peerDependencies**: `react`、`react-dom`、`react-is`、`zod`（^4）。
- **技術スタック**: Zod 4、Recharts 3、TanStack Virtual、react-markdown と mdast-util-gfm・micromark-extension-gfm、tsdown、pnpm workspaces、`bun test`、Playwright、Changesets。
- **UI部品**: 自前で作る。shadcn は見た目の見本と CSS 変数名の参考にするだけで、コードは取り込まない。shadcn の変数を読むのは `theme="shadcn"` を指定したときだけ。
- **フェーズ**:
  - v0.1: 形を固定する（switch とスマホ対応の基本を含む）
  - v0.2: 操作と帳票
  - v0.3: 土台と部品
  - v0.4: スライド
  - v1.0: 安定化と高度な機能
  - 期限は設けない。
- **v1.0 までの進め方の事前合意**（2026-12-14、`.devflow` のロードマップ監査の D1〜D6 を一括承認）:
  - ADR 0001 の追補、0002 の改訂（D-8 など）、0003 の追補、0004 を承認にした（D1）。ロードマップの M3〜M10 の文言を設計に合わせた（D2）
  - M6 のアダプターの型の試作（S14）が不合格なら、公開の `chartAdapters` を v0.7 に送る。v1.0 までには入れる（D3）
  - 手動の印刷確認は M10 の rc で 1 回まとめて行い、M4 の終わりに中間の確認を 1 回入れる（スライドの印刷 3 経路 × Chrome / Safari / Firefox）。中間の結果は待たずに進める（D4）
  - 依存: 新しい依存が要りそうなときは依存なしの方法を取って記録し、方法が無いときはその項目だけ止める。既存の依存を同じメジャーの中で上げること（脆弱性への対応を含む）は承認なしでよい。メジャーの更新・差し替え・追加は今までどおり承認を取る（D5）
  - Playwright に Firefox / WebKit を足し、ブラウザ間の差を見る spec だけ 3 ブラウザで流す（D6）
- **範囲外**: SQL・集計、LLM の呼び出し、サーバー側でのPDF生成、PowerPoint 出力。DnD ビルダーは本体に含めず、別アプリ（`apps/studio`）として作る。

## 未確認
- `@page` の余白領域にページ番号などを出す方法の、ブラウザごとの対応状況（v0.2 で使う）。
- iOS Safari で `afterprint` が確実に発火するか。Firefox と Safari の改ページの挙動。
- Tailwind v4 の `@property --tw-*` がホスト側の定義と衝突しないか。
- 性能の目安（inline 5MB・5万行を3秒以内）は仮の値。実装時に計測して見直す。

## 次の手順
1. 依存パッケージは推奨の内容で承認済み（2026-12-08）。
   - peerDependencies: react、react-dom、zod
   - ランタイム依存: recharts、@tanstack/react-virtual、react-markdown、mdast-util-gfm、micromark-extension-gfm（後の 2 つは 2026-12-31 に remark-gfm から置き換え。remark-gfm は比較テスト用の開発依存。@tanstack/react-table は 2026-12-09 に削除。表の並べ替えはデータ層で行い、ScreenTable の見出しボタンから操作する）
   - 開発用: tailwindcss、tsdown、typescript、@playwright/test、@changesets/cli、vite、next
   - 追加承認（2026-12-08）: ajv、@types/bun（schema の開発用）、react-is（Recharts 3 が peer 依存として要求。React と同じ版が必要なため Distill でも peerDependencies。開発用とアプリには 19.3.1、React 18 の型確認用には 18.3.1）、@types/react・@types/react-dom（18 と 19）、@tailwindcss/cli、@vitejs/plugin-react、jsonc-parser（Playground だけ）、@axe-core/playwright（e2e）、tailwindcss 3.4.19（e2e の v3 ホストだけ）
   - 追加承認（2026-12-10、M10 のドキュメントサイト用。`apps/docs` だけの依存）: astro、@astrojs/starlight、@astrojs/react
   - 追加承認（2026-12-10）: oxlint 1.97.0、oxfmt 0.82.0（lint と整形。開発用、版は固定）
   - 追加承認（2026-12-10）: zod ^4 を `packages/cli` の dependencies に（schema の peer と同じ範囲。CLI だけをインストールしても動くようにするため）
2. プロジェクトの土台を作る（AGENTS.md、GLOSSARY.md、`docs/adr/`）。→ 済み（`docs/roadmap.md` は設計書からの下書き）。検証コマンドは手順4で追加する。
3. ADR を3本起草し、承認をもらう。→ 承認済み（2026-12-08）。
   - [0001: 責任範囲](adr/0001-scope-of-responsibility.md)
   - [0002: スキーマ v1（互換性の規則、型の最終形）](adr/0002-schema-v1.md)
   - [0003: CSS の配布方法](adr/0003-css-distribution.md)
4. `packages/schema` を作る。テスト用JSONとテストを先に書いてから実装する。→ 実装済み（PR レビュー待ち）。開発用依存に ajv と @types/bun を追加（2026-12-08 承認）。
5. `packages/react` を作る。grid と kpi_grid から始め、Playground で表示を確認しながら他のブロックを足していく。
