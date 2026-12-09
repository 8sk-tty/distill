# @8sk-tty/distill-schema

Distill の文書（スキーマ v1）の型と検証、JSON Schema。React に依存しないので、バッチ処理やサーバー側で文書を作るときの検証に使える。描画は [`@8sk-tty/distill`](../react/README.md)。

- ESM 専用。依存は `zod`（peer, `^4.0.0`）だけ

## インストール

```sh
pnpm add @8sk-tty/distill-schema zod
```

## 検証

```ts
import { parseDocument, safeParseDocument } from "@8sk-tty/distill-schema";

// 例外を投げない。致命的なエラーのときだけ success: false
const result = safeParseDocument(json);
if (result.success) {
  result.document; // ParsedDocument（不正なブロックは status: "invalid" の節になる）
  result.diagnostics; // 警告（path と code つき）
} else {
  result.diagnostics;
}

// 読めない文書なら DistillParseError を投げる
const parsed = parseDocument(json);
```

- **既定は寛容な検証**。文書全体が失敗するのは、文書がオブジェクトでない・`version` が `"1"` でない・`root` が無い、の 3 つだけ。それ以外は、不正なブロック・データセット・フィールドだけを無効にして診断を返す（[ADR 0002](../../docs/adr/0002-schema-v1.md) A）
- **厳格モード**（`{ strict: true }`）: 未知のキーや前方互換のための許容もエラーにする。Playground・CLI・公開する JSON Schema と同じ基準
- `{ rendererVersion: "0.1.0" }` を渡すと、文書の `minRenderer` と比べた結果が `rendererSatisfied` に入る
- カスタムブロックは `{ blocks: [defineSchemaBlock({ name, props })] }` で渡す。登録されていない名前の `custom` ブロックは代替表示になる
- LLM に `insight` ブロックを書かせるときは `insightSchema`（全キー必須、無いものは `null`）と `insightJsonSchema()` を使う

## JSON Schema

公開する JSON Schema（draft 2020-12、厳格）は、パッケージの中の `v1.json` として入っている。

```json
{
  "$schema": "./node_modules/@8sk-tty/distill-schema/v1.json",
  "version": "1",
  "meta": { "title": "月次レポート" },
  "root": { "id": "root", "type": "grid", "children": [] }
}
```

- `import schema from "@8sk-tty/distill-schema/v1.json" with { type: "json" }` でも読める。コードから作るなら `toJSONSchema()`
- `$id` は `https://8sk-tty.github.io/distill/schema/v1.json`（まだ公開していない）。版ごとに固定した `v1.0.0.json` は v1.0 で出す
- リポジトリの `schema/v1.json` と同じ内容。スキーマを変えたら `pnpm --filter @8sk-tty/distill-schema generate:json-schema` で作り直す

## 互換性

**ブロック種別と列挙値は v1 の中で増えることがある。網羅的な分岐には既定の枝を置く。**

v1 の中で許す変更は、省略可能なフィールドの追加、新しいブロック種別の追加、既存の列挙値への値の追加だけ。古い Renderer は知らない種別・値を持つ最小の単位だけを代替表示にする。

## 関連

- 文書のフィールドの一覧: [`@8sk-tty/distill` の README](../react/README.md#文書のフィールド)
