/**
 * The notices about the document as a whole (m9.md 3.1): filters that could not be kept, at the top,
 * and blocks over the limit, at the end. Plain text, not announced. The report body draws them around
 * the blocks; slides draw them outside the stage on screen and on one extra last page in print
 * (slides/deck.tsx).
 */
import type { ParsedDocument } from "@8sk-tty/distill-schema";
import { MAX_COUNTED } from "@8sk-tty/distill-schema/internal";
import { interpolate } from "../i18n/index.ts";
import { useRenderContext } from "./context.ts";

export type DocumentNoticeKind = "filtersDropped" | "blocksTruncated";

const COUNT: Record<DocumentNoticeKind, "filters" | "blocks"> = {
  filtersDropped: "filters",
  blocksTruncated: "blocks",
};

export function hasDocumentNotices(document: ParsedDocument): boolean {
  return (document.truncated?.filters ?? 0) > 0 || (document.truncated?.blocks ?? 0) > 0;
}

export function DocumentNotice({ kind }: { kind: DocumentNoticeKind }) {
  const { document, messages, formatters } = useRenderContext();
  const count = document.truncated?.[COUNT[kind]] ?? 0;
  if (count === 0) return null;
  // The parser stops counting blocks there: that many or more. Filters are counted to the end.
  const more = kind === "blocksTruncated" && count >= MAX_COUNTED ? "+" : "";
  return (
    <p
      data-distill-notice={kind}
      className="ds:m-0 ds:wrap-anywhere ds:text-sm ds:text-(color:--ds-fg)"
    >
      {interpolate(messages[kind], { count: `${formatters.number(count)}${more}` })}
    </p>
  );
}
