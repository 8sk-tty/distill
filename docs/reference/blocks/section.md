<!-- packages/schema/scripts/generate-reference.ts が生成したファイル。直接編集しない。 -->

# `section` ブロック

見出しを持つ章のコンテナ。子は grid と同じ 12 列のグリッドに並べる。root には置けない。（v0.2 から）

下の表のほかに、[ブロックの共通フィールド](../blocks.md) を書ける。

## フィールド

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `title` | string |  |  | 章の見出し。番号は自動で付くので書かない。`title` の無い section には番号が付かない |
| `type` | `"section"` | ✓ |  | ブロックの種類 |
| `props` | object |  |  | このブロックの設定 |
| `children` | [ブロック](../blocks.md)[] | ✓ |  | 章の中のブロック |

## `props`

| フィールド | 型 | 必須 | 制約 | 説明 |
| --- | --- | --- | --- | --- |
| `numbered` | boolean |  |  | 見出しに番号（1、1.1 …）を付ける。既定 `true` |
| `collapsible` | boolean |  |  | 章を開け閉めできるようにする（画面だけ。印刷では常に開く）。既定 `false` |
| `defaultOpen` | boolean |  |  | `collapsible` のときの最初の状態。既定 `true`（開く） |
| `accordionGroup` | string |  | 1〜50 文字 | 同じ名前の章は、同時に 1 つだけ開く。開いた章の内側へ 1 段ずつ入れ子になった同じ名前の章は、一緒に開ける（同じ章の中の兄弟どうしは 1 つだけ。1〜50 文字）。`collapsible` のときだけ働く |
| `notes` | string |  | 1〜2000 文字 | スライドにしたときの発表者ノート（1〜2000 文字のプレーンテキスト）。段落は改行（LF）で区切る。HTML としても Markdown としても描画しない。制御文字は LF だけ使える（CR・CRLF・タブ・双方向制御は不可） |
