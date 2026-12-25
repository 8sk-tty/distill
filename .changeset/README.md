# Changesets

`pnpm exec changeset` で変更記録を追加する。`@8sk-tty/distill*` は fixed グループで、3 パッケージ（schema / react / cli）の版を揃える（ADR 0002 A-7）。公開形態が決まるまで `access` は `restricted`。

## v1.0 の後の決まり

後の 1.x は追加だけにする（`docs/design/v1/m10.md` 3.1）。

| 変更 | changeset の書き方と作業 |
|---|---|
| スキーマの追加 | 本文の先頭に「スキーマの追加: …」と書く。`v1.json` を作り直し、`v1.{minor}.0.json` を足す（前の版のファイルは消さない） |
| 厳格モードで新しくエラーになる | 「厳格モードで新しく検出: {コード}」と書く。寛容での描画の結果は変えない |
| 見た目の変更（色・余白の値） | 「見た目の変更」と書く。印刷の改ページが変わりうる場合はそう書く |

- 診断のコードは消さない。意味も変えない。
- minor で入れられるのは、省略可能なフィールド・新しいブロック種別・列挙値の追加と、既存フィールドで受け付ける値を広げる変更だけ（ADR 0002 A-6）。
- これに当てはまらない壊れる変更は v2 にする（`version: "2"`、`v2.json`、`migrate()`）。

凍結した内容は、`packages/schema/test/frozen.test.ts` と `packages/react/test/frozen.test.ts` が `test/__snapshots__/frozen-v1.0.0*.json` と比べる。失敗したら、基準ではなく変更を直す。基準を書くのは `pnpm --filter @8sk-tty/distill-schema freeze:capture` だけで、今ある基準を上書きするには `--overwrite` が要る（v1.0.0 を出す直前に 1 回使う。出した後は使わない）。

「needs a human decision」と出た行だけは、人が確かめて追加だと判断できれば受け入れられる。そのパッケージの `test/__snapshots__/frozen-v1.0.0.decisions.json` に `[{ "difference": "<失敗した行そのまま>", "reason": "<受け入れる理由>" }]` を書き、変更と一緒にレビューする。削除・列挙値の削減・診断の変更・既定値の変更は受け入れられない。今の差分のどれにも一致しない項目と、理由が空の項目は失敗になる（基準を取り直したら項目を消す）。

診断のコードは、どれかの凍結文書が今も同じ分類と重大度で出していることを確かめる。受け付ける値を広げて、そのコードを出す文書がなくなったときは、まだ出る小さな文書を `packages/schema/test/frozen/cases.ts` に足す。
