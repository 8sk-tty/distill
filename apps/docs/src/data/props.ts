// The rows of the props page. The type makes a missing or extra prop a type error.
import type { DistillRendererProps } from "@8sk-tty/distill";

export interface PropRow {
  type: string;
  required?: boolean;
  description: string;
}

export const PROPS: Record<keyof DistillRendererProps, PropRow> = {
  document: {
    type: "unknown",
    required: true,
    description: "文書の JSON。内部で検証し、不正なブロックは代替表示にする",
  },
  mode: {
    type: '"dashboard" | "report" | "slides"',
    description: "出し方。既定は `dashboard`",
  },
  target: {
    type: '"screen" | "print"',
    description: "`print` は、印刷する内容をそのまま描く（自動 PDF 用）。詳しくは「印刷と PDF」",
  },
  theme: { type: "Theme", description: "テーマ" },
  resolvers: {
    type: "Record<string, Resolver>",
    description: "`ref` のデータセットの取得関数（`sourceKey` で引く）",
  },
  rowsResolvers: {
    type: "Record<string, RowsResolver>",
    description: '`paging: "none"` の `ref` のデータセットの、全行を返す関数（`sourceKey` で引く）',
  },
  blocks: {
    type: "readonly BlockDefinition[]",
    description: "`defineBlock` で定義した独自のブロック",
  },
  locale: { type: "string", description: "`meta.locale` より優先する言語" },
  onReady: {
    type: "(info: ReadyInfo) => void",
    description: "すべてのブロックの描画が終わったとき",
  },
  onError: {
    type: "(event: DistillErrorEvent) => void",
    description: "診断と、描画・取得・CSV の書き出しの失敗を受け取る",
  },
  state: {
    type: "DistillState",
    description: "フィルタや切り替えの状態を、アプリが持つとき",
  },
  defaultState: {
    type: "Partial<DistillState>",
    description: "`state` を使わないときの、最初の状態",
  },
  onStateChange: {
    type: "(state: DistillState) => void",
    description: "状態が変わったとき",
  },
  readyTimeout: {
    type: "number",
    description: "ブロックが完了しないときにエラー扱いにするまでのミリ秒。既定 10000",
  },
  scrollElement: {
    type: "HTMLElement | null",
    description: "狭い幅の仮想表のスクロール要素。省略時は、表の中でスクロールする",
  },
  className: { type: "string", description: "一番外の要素にだけ付けるクラス" },
  csvExport: {
    type: "boolean",
    description:
      "表の CSV の書き出し。既定 `false`。有効にするのは認可の判断です（`purpose` を見ない resolver は、書き出しにも画面と同じように答える）",
  },
  palette: {
    type: "PalettePreset | readonly string[]",
    description:
      "系列の色。プリセット名か 1〜12 色。`allowDocumentTheme` が `false` でなければ、文書の `theme.palette` が勝つ",
  },
  printPalette: {
    type: "PalettePreset | readonly string[]",
    description:
      "印刷の 4 経路の色（常にライトの色）。文書の `theme.palette` と `palette` より優先する。省略時は画面と同じ",
  },
  colorScheme: {
    type: '"light" | "dark" | "auto"',
    description:
      "省略時は、アプリのダーククラスに従う。`auto` は OS の設定（画面だけ。印刷は常にライト）",
  },
  allowDocumentTheme: {
    type: "boolean",
    description: "文書の `theme` が `palette` / `colorScheme` を上書きできるか。既定 `true`",
  },
  messages: {
    type: "Partial<Messages>",
    description: "表示の文言を 1 つずつ置き換える。文字として表示し、HTML にはしない",
  },
  density: {
    type: '"comfortable" | "compact"',
    description: "詰め具合。既定 `comfortable`。印刷では使わない",
  },
  dir: {
    type: '"ltr" | "rtl" | "auto"',
    description: "文字の向き。既定 `ltr`。`auto` は ar / he / fa / ur のときだけ `rtl`",
  },
  imageOrigins: {
    type: "readonly string[]",
    description: "`image` ブロックが読み込んでよい https の origin。既定は空",
  },
  cursorResolvers: {
    type: "Record<string, CursorResolver>",
    description: '`paging: "cursor"` の `ref` データセットの取得関数',
  },
  editable: {
    type: "boolean",
    description: "insight と callout に編集の UI を出す（`onBlockEdit` が必要）。既定 `false`",
  },
  onBlockEdit: {
    type: "(edit: BlockEdit) => void | Promise<void>",
    description: "保存された編集を受け取る。`applyBlockEdit` で JSON に反映する",
  },
  reviewBadge: {
    type: "boolean",
    description: "`reviewStatus` のバッジを出す。既定 `false`",
  },
  showClaimWarnings: {
    type: "boolean",
    description: "`claims` がデータと合わない考察に印を出す。既定 `false`。印刷には出ない",
  },
  chartAdapters: {
    type: "readonly ChartAdapter[]",
    description: "組み込みの Recharts より先に使うグラフの描画",
  },
  pagePreview: {
    type: "boolean",
    description: "report の画面に A4 の改ページの位置を出す。既定 `false`",
  },
  onPresentingChange: {
    type: "(presenting: boolean) => void",
    description: "スライドの発表が始まった・終わったとき",
  },
  slots: {
    type: "DistillSlots",
    description: "ブロックの見出しと、読み込み・空・エラーの表示を置き換える",
  },
  onBlockClick: {
    type: "(event: BlockClickEvent) => void",
    description: "グラフの印、表の行、KPI のクリック（Enter）。画面だけ",
  },
  initialData: { type: "InitialData", description: "サーバーで先に取得した最初の表示の行" },
  urlHandler: {
    type: "(request: UrlRequest) => Promise<UrlResult>",
    description: "`url` のデータセットを取得する。ライブラリは `fetch` を呼ばない",
  },
  allowedUrls: {
    type: "readonly string[]",
    description: "`url` のデータセットが一致すべき接頭辞。既定 `[]`（すべて拒否する）",
  },
  limits: {
    type: "Partial<DistillLimits>",
    description: "schema パッケージの `DEFAULT_LIMITS` を置き換える上限",
  },
};
