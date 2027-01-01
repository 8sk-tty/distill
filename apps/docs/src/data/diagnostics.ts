// The rows of the diagnostics page. The type makes a missing or extra code a type error;
// test/diagnostics.test.ts checks severity and category against the parser and the Renderer.
import type { RendererDiagnosticCode } from "@8sk-tty/distill";
import type { Diagnostic, DiagnosticCode } from "@8sk-tty/distill-schema";

type Severity = Diagnostic["severity"];

export interface DiagnosticRow {
  /** Who reports it. A code both report is listed as the parser's. */
  from: "parser" | "renderer";
  category: Diagnostic["category"] | "both";
  /** Severities of the default (tolerant) mode, then of strict mode. */
  tolerant: Severity[];
  strict: Severity[];
  /** What is on screen instead. */
  shown: string;
}

type Category = DiagnosticRow["category"];

export const CATEGORY_LABELS: Record<Category, string> = {
  structural: "構造",
  semantic: "意味",
  both: "構造・意味",
};
export const SEVERITY_LABELS: Record<Severity, string> = { error: "エラー", warning: "警告" };

const row = (
  category: Category,
  tolerant: Severity[],
  strict: Severity[],
  shown: string,
): DiagnosticRow => ({ from: "parser", category, tolerant, strict, shown });

/** An error in both modes. */
const invalid = (category: Category, shown: string) => row(category, ["error"], ["error"], shown);
/** A warning, and an error in strict mode: the document can still be drawn. */
const forward = (category: Category, shown: string) => row(category, ["warning"], ["error"], shown);
/** A code only the Renderer reports; strict mode is the parser's, so it has one severity. */
const renderer = (shown: string, severity: Severity = "warning"): DiagnosticRow => ({
  from: "renderer",
  category: "semantic",
  tolerant: [severity],
  strict: [severity],
  shown,
});

const DOCUMENT = "文書全体が代替表示「このブロックは表示できません」になる";
const BLOCK = "そのブロックが代替表示「このブロックは表示できません」になる";
const UNSUPPORTED =
  "そのブロックが代替表示「このブロックはこの版の Distill では表示できません」になる";
const AS_IS = "画面は変わらない";
const SIZE = `${AS_IS}（推奨する大きさを超えた知らせ）`;

export const DIAGNOSTICS: Record<DiagnosticCode | RendererDiagnosticCode, DiagnosticRow> = {
  // The document
  document_not_object: invalid("structural", DOCUMENT),
  unsupported_version: invalid("structural", DOCUMENT),
  root_invalid: invalid("structural", DOCUMENT),
  renderer_too_old: forward(
    "semantic",
    "「この文書には Distill {version} 以上が必要です」の知らせを出し、描けるところまで描く",
  ),
  locale_invalid: forward("semantic", "指定を無視する"),
  timezone_invalid: forward("semantic", "UTC を使う"),
  period_invalid: forward("semantic", "`period` の指定を無視する"),

  // Blocks
  block_envelope_invalid: invalid("structural", BLOCK),
  block_invalid: invalid("structural", BLOCK),
  unknown_block_type: forward("structural", BLOCK),
  unknown_custom_block: forward("structural", BLOCK),
  root_not_container: invalid("structural", BLOCK),
  duplicate_id: invalid("semantic", "同じ `id` のブロックがどれも代替表示になる（root は残す）"),
  unknown_value: forward("structural", "そのフィールドを落とす（必須なら、ブロックの代替表示）"),
  unknown_key: forward("structural", "知らないキーを無視する"),
  field_dropped: forward("structural", "そのフィールドを落とす"),
  insight_ref_not_found: forward("semantic", "その参照を外す"),
  when_invalid: forward("semantic", "`when` を無視して、ブロックを表示する"),
  switch_default_not_found: forward("semantic", "代替表示にならない先頭の候補を表示する"),
  repeat_invalid: forward("semantic", BLOCK),

  // Filters
  filter_invalid: forward("structural", "そのフィルタを外す"),
  filter_default_invalid: row("both", ["warning"], ["error"], "`defaultValue` を無視する"),
  filter_duplicate_id: forward("semantic", "同じ `id` のフィルタをどれも外す"),
  filter_binding_invalid: forward("semantic", "その結びつきを無視する"),
  filter_id_reserved: forward(
    "semantic",
    "フィルタは残す（同じ文書の repeat の id が `r` のとき、`repeat:r` だけは外す）",
  ),
  cross_filter_invalid: forward("semantic", "`crossFilter` を無視する"),

  // Datasets, columns, charts and tables
  dataset_invalid: row(
    "both",
    ["error", "warning"],
    ["error"],
    "そのデータセットは使えず、参照するブロックが代替表示になる",
  ),
  unknown_dataset_type: forward(
    "structural",
    "そのデータセットは使えず、参照するブロックが代替表示になる",
  ),
  dataset_missing: invalid("semantic", BLOCK),
  dataset_unusable: row("semantic", ["error", "warning"], ["error"], BLOCK),
  chart_ref_dataset: invalid("semantic", BLOCK),
  column_not_found: row(
    "semantic",
    ["error", "warning"],
    ["error"],
    "必須の列なら、ブロックの代替表示。任意の指定なら、その指定だけ外す",
  ),
  chart_props_invalid: forward("semantic", BLOCK),
  chart_option_ignored: forward("semantic", "その指定を無視する"),
  table_reference_removed: forward("semantic", "その参照を外す"),
  format_combination: row(
    "semantic",
    ["warning"],
    ["error", "warning"],
    "`date` 列の `timeStyle` は、その指定だけを外して残りを使う。ほかの組み合わせ（小数の桁の下限が上限より大きい、通貨や単位の指定がない、対応していない単位）は、書式をまるごと外して既定の書式にする",
  ),
  transform_invalid: forward("semantic", "`transform`（またはその一部）を無視する"),
  conditional_format_invalid: forward("semantic", "その条件付き書式を外す"),
  sparkline_invalid: forward("semantic", "その sparkline を外す"),

  // Claims of an insight
  claim_mismatch: forward(
    "semantic",
    "そのまま描く。`showClaimWarnings` のときは画面に「数値の確認」の印を出す",
  ),
  claim_row_not_found: forward("semantic", "そのまま描く"),
  claim_invalid: forward("semantic", "そのまま描く"),
  claim_unverifiable: row(
    "semantic",
    ["warning"],
    ["warning"],
    "そのまま描く（`paging` が `page` か `cursor` の `ref` は照らし合わせない）",
  ),

  // Limits
  value_too_deep: forward(
    "semantic",
    `深すぎる値や自分を含む値は、その値だけを落とす（必須なら、ブロックの代替表示）。ブロックの入れ子がホストの下げた \`maxDepth\` を超えたときと、ブロックが自分を含むときは、${BLOCK}`,
  ),
  blocks_limit_exceeded: forward("semantic", "上限より後のブロックを落とす"),
  dataset_rows_truncated: forward("semantic", "先頭の上限の行数だけを使う"),
  dataset_columns_truncated: forward("semantic", "先頭の上限の列数だけを使う"),
  string_too_long: forward(
    "semantic",
    "セルは空にする。フィールドは無いものとする（必須なら、ブロックの代替表示）",
  ),
  filters_limit_exceeded: forward("semantic", "上限より後のフィルタを外す"),
  filter_options_limit_exceeded: forward("semantic", "そのフィルタは使えない"),
  repeat_limit_exceeded: forward("semantic", "`max` を上限まで下げる"),
  claims_limit_exceeded: forward("semantic", "先頭の上限の件数だけを照らし合わせる"),
  insight_items_limit_exceeded: forward(
    "semantic",
    "先頭から上限までを描き、残りは件数だけを示す（文書には残る）",
  ),
  charts_limit_exceeded: forward(
    "semantic",
    "上限より後のグラフは「グラフの数が上限を超えたため、表示していません」になる",
  ),
  replicas_limit_exceeded: forward(
    "semantic",
    "残りの数まで `max` を下げる。残りが無ければ「繰り返しの数が上限を超えたため、表示していません」になる",
  ),
  chart_series_limit_exceeded: forward(
    "semantic",
    "そのグラフは「系列が多すぎるため、グラフを表示していません」になる",
  ),
  table_cells_limit_exceeded: forward(
    "semantic",
    "印刷する行を減らす。画面の分も入らない表は「表の量が上限を超えたため、表示していません」になる",
  ),
  markdown_cells_limit_exceeded: forward(
    "semantic",
    "そのブロックは「文章の中の表の量が上限を超えたため、表示していません」になる",
  ),

  // Recommended sizes: warnings in strict mode too
  charts_over_recommended: row("semantic", ["warning"], ["warning"], SIZE),
  chart_points_over_recommended: row("semantic", ["warning"], ["warning"], SIZE),
  table_cells_over_recommended: row("semantic", ["warning"], ["warning"], SIZE),
  blocks_over_recommended: row("semantic", ["warning"], ["warning"], SIZE),
  data_cells_over_recommended: row("semantic", ["warning"], ["warning"], SIZE),

  diagnostics_truncated: row(
    "semantic",
    ["error", "warning"],
    ["error", "warning"],
    "画面は変わらない（診断の一覧を打ち切った知らせ）",
  ),

  // Renderer: filters and view state
  filters_ignored: renderer("現在の版では出ない（v0.2 より前の版の診断）"),
  filter_state_unknown: renderer("その値を無視する"),
  filter_state_invalid: renderer("その値のうち、合わない部分だけを捨てる"),
  series_state_invalid: renderer("合わない指定だけを捨てる"),
  section_state_invalid: renderer("合わない指定だけを捨てる"),

  // Renderer: data
  unsupported_dataset: renderer("現在の版では出ない（v0.5 より前の版の診断）"),
  resolver_missing: renderer("`ref` のデータセットを使うブロックが代替表示になる", "error"),
  url_not_allowed: renderer("そのデータセットを使うブロックが代替表示になる"),
  url_handler_missing: renderer("そのデータセットを使うブロックが代替表示になる"),
  cell_type_mismatch: renderer("型に合わないセルを欠損として表示する"),
  cursor_invalid: renderer("ページの追加の読み込みを失敗として扱う"),
  cursor_repeated: renderer("ページの追加の読み込みを失敗として扱う"),
  initial_data_unused: renderer("画面は変わらない（開発時だけ）"),

  // Renderer: blocks
  unsupported_mode: renderer("現在の版では出ない（v0.4 より前の版の診断）"),
  unsupported_block: renderer(UNSUPPORTED),
  unsupported_chart_type: renderer(UNSUPPORTED),
  unsupported_control: renderer("タブとして描画する"),
  ready_timeout: renderer(
    "画面は変わらない。描画の完了を知らせるとき、そのブロックをエラーに数える",
    "error",
  ),
  image_src_blocked: renderer("画像の代わりに、枠の中に `alt` を出す"),
  image_load_failed: renderer("画像の代わりに、枠の中に `alt` を出す"),
  kpi_comparisons_truncated: renderer("カードに出せる件数だけを表示する"),
  chart_value_skipped: renderer("描けない値を飛ばす"),
  chart_annotation_unmatched: renderer("その注釈を描かない"),
  chart_adapter_error: renderer(
    "描けないときは、代替表示「表示できませんでした」になる。`supports` が失敗したアダプタは使わない",
  ),
  chart_option_unsupported: renderer("その指定を無視して、グラフは描く"),
  chart_points_limit_exceeded: renderer("グラフの代わりに知らせを出す。絞り込みで点が減れば描く"),
  table_group_ref_limited: renderer("見出し行と小計を出さない"),
  table_subtotal_unmatched: renderer("その小計を出さない"),
  repeat_truncated: renderer("上限の件数だけを並べる"),
  slides_limit_exceeded: renderer("先頭の上限の枚数だけを出し、知らせを付ける"),
  markdown_too_complex: renderer("装飾せずに、全文をそのまま表示する"),

  // Renderer: its props
  palette_invalid: renderer("その `palette` / `printPalette` を無視する"),
  message_invalid: renderer("その文言を無視する"),
  edit_handler_missing: renderer(AS_IS),
  slot_error: renderer("そのブロックのその部分は、既定の見た目になる"),

  // Renderer: slides
  slide_block_overflow: renderer(
    "1 枚に収まらない分は、端で切れるか次のブロックに重なり、その 1 枚に印が出る（発表中と印刷でも）。`repeat` の表の行を省いただけのときは、件数の行だけで印は出ない",
  ),
  slide_template_ignored: renderer("`layout.slides.template` を無視し、通常の並びで描く"),
};
