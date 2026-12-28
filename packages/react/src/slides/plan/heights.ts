// The computed-height method (m4.md §3.1 「計算だけの高さ」), for blocks that are not containers.
import { highest } from "./extrema.ts";
import type { Block, BlockNode, KpiItem, OkBlockNode } from "@8sk-tty/distill-schema";
import { pickComparisons } from "../../blocks/kpi-grid/logic.ts";
import { presentText } from "../../blocks/present-text.ts";
import {
  BLOCK_TITLE_PX,
  BLOCK_DESCRIPTION_PX,
  BODY_FONT_PX,
  BODY_LINE_PX,
  CALLOUT_FONT_PX,
  CALLOUT_INSET_PX,
  CALLOUT_LINE_PX,
  CALLOUT_PADDING_PX,
  CAPTION_GAP_PX,
  CARD_CHROME_PX,
  CHART_HEIGHT_PX,
  FALLBACK_HEIGHT_PX,
  KPI_CARD_PX,
  KPI_GAP_PX,
  KPI_MIN_WIDTH_PX,
  KPI_BAR_PX,
  KPI_CARD_BASE_PX,
  KPI_COMPARISON_PX,
  KPI_SPARKLINE_PX,
  KPI_TARGET_PX,
  NOTES_FONT_PX,
  NOTES_GAP_PX,
  NOTES_LINE_PX,
  NOTES_PADDING_PX,
  SMALL_FONT_PX,
  SMALL_LINE_PX,
  KPI_LABEL_FONT_PX,
  KPI_LABEL_LINE_PX,
  TITLE_FONT_PX,
  TITLE_LINE_PX,
} from "./constants.ts";
import { markdownHeight } from "./markdown.ts";
import { textHeight } from "./text.ts";

export const stackGap = (node: OkBlockNode): number => {
  const gap = (node.block as { props?: { gap?: string } }).props?.gap;
  return { none: 0, sm: 8, md: 16, lg: 24 }[gap ?? "md"] ?? 16;
};

/** A block title, wrapped, with the gap under it; 0 without one. */
export function titleHeight(block: Block, width: number): number {
  const text = presentText(block.title);
  if (text === undefined) return 0;
  return BLOCK_TITLE_PX + textHeight([text], width, TITLE_FONT_PX, TITLE_LINE_PX) - TITLE_LINE_PX;
}

/** The description under a block title; 0 without one. */
export function descriptionHeight(block: Block, width: number): number {
  const text = presentText(block.description);
  if (text === undefined) return 0;
  return (
    BLOCK_DESCRIPTION_PX + textHeight([text], width, SMALL_FONT_PX, SMALL_LINE_PX) - SMALL_LINE_PX
  );
}

/**
 * What is drawn below the content of any block, containers included: the notices of what the limits
 * cut (m9.md 3.1), then source and footnote.
 */
export function notesHeight(block: Block, width: number, notices: readonly string[] = []): number {
  const notes = [
    ...notices,
    ...[
      ["Source: ", presentText(block.source)],
      ["Note: ", presentText(block.footnote)],
    ].flatMap(([label, text]) => (text === undefined ? [] : [`${label}${text}`])),
  ];
  if (notes.length === 0) return 0;
  const lines = notes.flatMap((note) => note.split("\n"));
  return (
    NOTES_PADDING_PX +
    (notes.length - 1) * NOTES_GAP_PX +
    textHeight(lines, width, NOTES_FONT_PX, NOTES_LINE_PX)
  );
}

/** Every card of a grid is planned as tall as the card of its fullest item. */
function kpiCardHeight(items: readonly KpiItem[], width: number): number {
  const label = (item: KpiItem) =>
    textHeight([String(item.label)], width, KPI_LABEL_FONT_PX, KPI_LABEL_LINE_PX) -
    KPI_LABEL_LINE_PX;
  return highest(
    items.map(
      (item) =>
        KPI_CARD_BASE_PX +
        label(item) +
        pickComparisons(item).length * KPI_COMPARISON_PX +
        (item.target ? KPI_TARGET_PX : 0) +
        (item.target?.achievement === undefined ? 0 : KPI_BAR_PX) +
        (item.sparkline?.values.length ? KPI_SPARKLINE_PX : 0),
    ),
    KPI_CARD_PX,
  );
}

export function blockHeight(
  node: BlockNode,
  width: number,
  notices: readonly string[] = [],
): number {
  if (node.status !== "ok") return FALLBACK_HEIGHT_PX;
  const { block } = node;
  // A chart is this tall with everything it draws.
  if (block.type === "chart")
    return (
      CHART_HEIGHT_PX +
      (notices.length === 0
        ? 0
        : notesHeight({ ...block, source: undefined, footnote: undefined }, width, notices))
    );
  const props = (block as { props?: Record<string, unknown> }).props ?? {};
  const notes = notesHeight(block, width, notices);
  const inner = width - CARD_CHROME_PX;
  const card = (content: number) =>
    CARD_CHROME_PX + titleHeight(block, inner) + descriptionHeight(block, inner) + content + notes;
  const plain = (text: string) => textHeight([text], inner, BODY_FONT_PX, BODY_LINE_PX);

  switch (block.type) {
    case "markdown":
      return card(markdownHeight(String(props.content ?? ""), inner));
    case "insight": {
      const summary = String(props.summary ?? "");
      return card(props.format === "markdown" ? markdownHeight(summary, inner) : plain(summary));
    }
    case "callout": {
      const body = String(props.body ?? "");
      const bodyWidth = width - CALLOUT_INSET_PX;
      return (
        CALLOUT_PADDING_PX +
        titleHeight(block, bodyWidth) +
        descriptionHeight(block, bodyWidth) +
        (props.format === "markdown"
          ? markdownHeight(body, bodyWidth, {
              fontPx: CALLOUT_FONT_PX,
              linePx: CALLOUT_LINE_PX,
              headingsAsParagraph: true,
            })
          : textHeight(body.split("\n"), bodyWidth, CALLOUT_FONT_PX, CALLOUT_LINE_PX)) +
        notes
      );
    }
    case "kpi_grid": {
      const items = Array.isArray(props.items) ? (props.items as KpiItem[]) : [];
      const columns = Math.max(
        1,
        Math.floor((width + KPI_GAP_PX) / (KPI_MIN_WIDTH_PX + KPI_GAP_PX)),
      );
      const rows = Math.max(1, Math.ceil(items.length / columns));
      const cardWidth = Math.floor((width - KPI_GAP_PX * (columns - 1)) / columns) - CARD_CHROME_PX;
      return (
        titleHeight(block, width) +
        descriptionHeight(block, width) +
        rows * kpiCardHeight(items, cardWidth) +
        (rows - 1) * KPI_GAP_PX +
        notes
      );
    }
    case "image": {
      const { width: w, height: h } = props;
      // Never enlarged (`min(100%, width)`), and the block draws no title.
      const picture =
        typeof w === "number" && typeof h === "number" && w > 0
          ? Math.round((Math.min(width, w) * h) / w)
          : FALLBACK_HEIGHT_PX;
      const text = presentText(props.caption as string | undefined);
      const caption =
        text === undefined
          ? 0
          : CAPTION_GAP_PX + textHeight([text], width, SMALL_FONT_PX, SMALL_LINE_PX);
      return picture + caption + notes;
    }
    default:
      // 0 is "no minimum", as in the dashboard.
      return (block.layout?.minHeight || FALLBACK_HEIGHT_PX) + notes;
  }
}
