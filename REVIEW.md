# レビュー規則

Report every break of a rule in `AGENTS.md`, `CLAUDE.md`, or the list below as a finding, and name the rule it breaks. A rule break counts as a violation of this file even when nothing fails at run time.

## 規則
<!-- 2つ以上の PR で繰り返したレビュー指摘から作った規則（cross-review が提案し、ユーザーが承認したもの）。lint で検出できるものは lint に入れ、ここには書かない -->
- 処理を変えたら、近くのコメント・テスト名・ファイル冒頭の説明・README と `apps/docs` の記述も同じコミットで直す。古い説明が残ると、次の読み手が誤った前提で直す
- 文書やホストが大きさを決められる入力（行・列・系列・複製・文字数）を扱う処理は、1つずつの上限だけでなく、掛け合わせた量でも時間と描く要素の数が収まるようにする。行ごとに全行を探し直す、配列を引数に展開する（`f(...rows)`）書き方は避ける。`1.0.0-rc.2` では、個々の上限の中でも複製 × 表 × 行 × 列で画面が止まった
- 検査や拒否のテストを足したら、対象の処理をわざと壊すとそのテストが失敗することを確かめる。検査を飛ばす条件（`if` で抜ける・一覧から除く）と、別の理由で先に拒否される入力は、壊れていても通ってしまう
