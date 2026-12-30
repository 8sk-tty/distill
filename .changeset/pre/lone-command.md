---
"@8sk-tty/distill-cli": minor
"@8sk-tty/distill-schema": patch
"@8sk-tty/distill": patch
---

`distill validate` を、`@8sk-tty/distill-cli` のファイル 1 つで入れられるようにしました。検証の処理はコマンドの中に入り、依存は `zod` だけです。

- `--help`（`-h`）と `--version`（`-v`）を足しました。
- `minRenderer` の助言が、v0.2 だけでなく 1.0.0-rc.2 までの機能を調べます。勧める版は、文書が使う機能のうち最も新しい版です。助言は終了コードに影響しません。
- 出力の中の、CI のログが命令として読む並び（行頭の `::` と `##`）を、文字コードの表記に変えます。
- リファレンスの「どの版から」の印を、同じ対応表から作るようにしました。
