// The computed-height method (m4.md §3.1 「計算だけの高さ」), for blocks that are not containers.
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import { presentText } from "../../blocks/present-text.ts";
import {
  BLOCK_TITLE_PX,
  BODY_FONT_PX,
  BODY_LINE_PX,
  CALLOUT_FONT_PX,
  CALLOUT_INSET_PX,
  CALLOUT_LINE_PX,
  CALLOUT_PADDING_PX,
  CARD_CHROME_PX,
  CHART_HEIGHT_PX,
  FALLBACK_HEIGHT_PX,
  KPI_CARD_PX,
  KPI_GAP_PX,
  KPI_MIN_WIDTH_PX,
} from "./constants.ts";

export const stackGap = (node: OkBlockNode): number => {
  const gap = (node.block as { props?: { gap?: string } }).props?.gap;
  return { none: 0, sm: 8, md: 16, lg: 24 }[gap ?? "md"] ?? 16;
};

/** Lines of one piece of text; a surrogate pair and a full-width character count as one. */
function lineCount(text: string, width: number, fontPx: number): number {
  const perLine = Math.max(1, Math.floor(width / fontPx));
  return Math.max(1, Math.ceil([...text].length / perLine));
}

/** Markdown paragraphs; a heading or a list item starts its own. */
function paragraphs(markdown: string): string[] {
  const out: string[] = [];
  let open = false;
  for (const line of markdown.split("\n").map((l) => l.trim())) {
    if (line === "") open = false;
    else if (/^(#{1,6}\s|[-*+]\s|\d+[.)]\s)/.test(line)) {
      out.push(line);
      open = !line.startsWith("#");
    } else if (open) out[out.length - 1] += ` ${line}`;
    else {
      out.push(line);
      open = true;
    }
  }
  return out;
}

const textHeight = (texts: string[], width: number, fontPx: number, linePx: number): number =>
  texts.reduce((sum, text) => sum + lineCount(text, width, fontPx) * linePx, 0);

export function blockHeight(node: BlockNode, width: number): number {
  if (node.status !== "ok") return FALLBACK_HEIGHT_PX;
  const { block } = node;
  const props = (block as { props?: Record<string, unknown> }).props ?? {};
  const title = presentText(block.title) === undefined ? 0 : BLOCK_TITLE_PX;
  const card = (texts: string[]) =>
    CARD_CHROME_PX + title + textHeight(texts, width - CARD_CHROME_PX, BODY_FONT_PX, BODY_LINE_PX);

  switch (block.type) {
    case "chart":
      return CHART_HEIGHT_PX;
    case "markdown":
      return card(paragraphs(String(props.content ?? "")));
    case "insight":
      return card([String(props.summary ?? "")]);
    case "callout":
      return (
        CALLOUT_PADDING_PX +
        title +
        textHeight(
          String(props.body ?? "").split("\n"),
          width - CALLOUT_INSET_PX,
          CALLOUT_FONT_PX,
          CALLOUT_LINE_PX,
        )
      );
    case "kpi_grid": {
      const count = Array.isArray(props.items) ? props.items.length : 1;
      const columns = Math.max(
        1,
        Math.floor((width + KPI_GAP_PX) / (KPI_MIN_WIDTH_PX + KPI_GAP_PX)),
      );
      const rows = Math.max(1, Math.ceil(count / columns));
      return title + rows * KPI_CARD_PX + (rows - 1) * KPI_GAP_PX;
    }
    case "image": {
      const { width: w, height: h } = props;
      return typeof w === "number" && typeof h === "number" && w > 0
        ? title + Math.round((width * h) / w)
        : FALLBACK_HEIGHT_PX;
    }
    default:
      return block.layout?.minHeight ?? FALLBACK_HEIGHT_PX;
  }
}
