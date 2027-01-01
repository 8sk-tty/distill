// The sidebar, in the order of docs/design/v1/m10.md 3.3. The pages under `reference` are copied
// from docs/reference at build time (scripts/copy-reference.mjs).
const blocks = [
  "grid",
  "stack",
  "section",
  "switch",
  "kpi_grid",
  "chart",
  "table",
  "insight",
  "markdown",
  "callout",
  "image",
  "divider",
  "page_break",
  "repeat",
  "custom",
];

export const sidebar = [
  {
    label: "はじめに",
    items: ["start/install", "start/minimal", "start/next"],
  },
  {
    label: "文書の書き方",
    items: [
      "write/document",
      "write/datasets",
      "write/filters",
      "write/format",
      { label: "ブロック", items: blocks.map((type) => `write/blocks/${type}`) },
      "write/slides",
      {
        label: "フィールド一覧",
        collapsed: true,
        items: [{ autogenerate: { directory: "reference" } }],
      },
    ],
  },
  { label: "Renderer の props", items: ["props"] },
  { label: "診断コード", items: ["diagnostics"] },
  { label: "印刷と PDF", items: ["print"] },
  { label: "対応する大きさ", items: ["sizes"] },
  { label: "安全", items: ["security"] },
  { label: "LLM との組み合わせ", items: ["llm"] },
  { label: "変更の規則", items: ["changes"] },
];
