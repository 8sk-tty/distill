---
"@8sk-tty/distill": patch
---

円の通貨記号を実行環境によらず U+00A5（¥）に統一する。Node や Chromium は ja-JP で全角の ￥（U+FFE5）を返すため、サーバー描画とブラウザで文字が食い違うことがあった。
