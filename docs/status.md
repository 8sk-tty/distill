# 現状（2026-12-08 時点）

## 段階
- 設計は完了し、実装はまだ始めていない。
- 設計レビューは Claude Opus で3回行った。内訳は、同じセッションでの2回と、新しいセッションでの最終レビュー1回。
- 最終判定は「修正すれば準備完了」で、指摘はすべて設計書に反映した。

## 成果物
| 物 | 場所 |
|---|---|
| 設計書（完成形の仕様と、フェーズごとのバッジ） | `docs/design/distill-design.html`（Artifact: https://claude.ai/artifact/8wNVrFjpv6TRP3DRWb9QFp） |
| 設計レビューの結果 | `docs/design/reviews/round-1.md`、`round-2.md`、`final.md` |

## 決定事項
- **パッケージ名**: `@8sk-tty/distill`（React）と `@8sk-tty/distill-schema`。どちらも個人スコープ。リポジトリは `8sk-tty/distill`。
- **公開形態**: 社内向けのプライベートライブラリとして扱う。リポジトリは非公開、npm にも公開しない。公開のニーズが出たら改めて決める（2026-12-10）。OSS にする場合のライセンスは MIT。
- **1.0.0**: 司令塔は `1.0.0-rc` まで進め、利用者が最終確認して 1.0.0 にする（2026-12-10）。
- **React**: 18.3 以上。
- **配布**: ESM 専用。`tailwindcss` は peerDependencies に入れず、ビルド済みのCSSを同梱する（クラス名に `ds:` 接頭辞を付け、`@layer` で包む）。
- **peerDependencies**: `react`、`react-dom`、`zod`（^4）。
- **技術スタック**: Zod 4、Recharts 3、TanStack Table / Virtual、react-markdown と remark-gfm、tsdown、pnpm workspaces、`bun test`、Playwright、Changesets。
- **UI部品**: 自前で作る。shadcn は見た目の見本と CSS 変数名の参考にするだけで、コードは取り込まない。shadcn の変数を読むのは `theme="shadcn"` を指定したときだけ。
- **フェーズ**:
  - v0.1: 形を固定する（switch とスマホ対応の基本を含む）
  - v0.2: 操作と帳票
  - v0.3: 表現力（スライドを含む）
  - v1.0: 安定化と高度な機能
  - 期限は設けない。
- **範囲外**: SQL・集計、LLM の呼び出し、サーバー側でのPDF生成、PowerPoint 出力。DnD ビルダーは本体に含めず、別アプリ（`apps/studio`）として作る。

## 未確認
- `@page` の余白領域にページ番号などを出す方法の、ブラウザごとの対応状況（v0.2 で使う）。
- iOS Safari で `afterprint` が確実に発火するか。Firefox と Safari の改ページの挙動。
- Tailwind v4 の `@property --tw-*` がホスト側の定義と衝突しないか。
- 性能の目安（inline 5MB・5万行を3秒以内）は仮の値。実装時に計測して見直す。

## 次の手順
1. 依存パッケージは推奨の内容で承認済み（2026-12-08）。
   - peerDependencies: react、react-dom、zod
   - ランタイム依存: recharts、@tanstack/react-virtual、react-markdown、remark-gfm（@tanstack/react-table は 2026-12-09 に削除。表の並べ替えはデータ層で行い、ScreenTable の見出しボタンから操作する）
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
