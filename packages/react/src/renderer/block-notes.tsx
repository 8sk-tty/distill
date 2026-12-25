/**
 * Source and footnote lines of a block (m3.md §3.8), with the notices of cut data above them
 * (m9.md 3.1). The frame renders the returned `notes` below the
 * block's content, for containers too, and in print too. Both are plain text written by the batch
 * job or an AI (never markdown, never HTML): `source` is one line ("Source: …"), `footnote` may hold
 * newlines ("Note: …"). The schema already drops an invalid one (`field_dropped`); a value of only
 * spaces is treated as absent here. Print keeps the lines on the block's page: `break-before: avoid`
 * (styles/print/parts.css).
 */
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { presentText } from "../blocks/present-text.ts";
import type { BlockOverlay, Messages } from "../internal/contracts.ts";
import { useRenderContext } from "./context.ts";
import { useDatasetNotices } from "./dataset-notices.ts";

export function BlockNotes({
  notices = [],
  source,
  footnote,
  messages,
}: {
  /** What the limits left out of the block's data (./dataset-notices.ts), above source and footnote. */
  notices?: readonly string[];
  source: string | undefined;
  footnote: string | undefined;
  messages: Pick<Messages, "sourceLabel" | "footnoteLabel">;
}) {
  return (
    <div
      data-distill-notes
      className="ds:flex ds:min-w-0 ds:flex-col ds:gap-0.5 ds:pt-1.5 ds:text-xs ds:leading-snug ds:text-(color:--ds-muted-fg)"
    >
      {notices.map((notice) => (
        <p key={notice} data-distill-notice className="ds:m-0 ds:wrap-anywhere">
          {notice}
        </p>
      ))}
      {source !== undefined && (
        <p data-distill-source dir="auto" className="ds:m-0 ds:wrap-anywhere">
          {messages.sourceLabel}: {source}
        </p>
      )}
      {footnote !== undefined && (
        <p
          data-distill-footnote
          dir="auto"
          className="ds:m-0 ds:whitespace-pre-line ds:wrap-anywhere"
        >
          {messages.footnoteLabel}: {footnote}
        </p>
      )}
    </div>
  );
}

export function useBlockNotes(node: OkBlockNode): Pick<BlockOverlay, "notes"> {
  const { messages } = useRenderContext();
  const notices = useDatasetNotices(node.block);
  const source = presentText(node.block.source);
  const footnote = presentText(node.block.footnote);
  if (notices.length === 0 && source === undefined && footnote === undefined)
    return { notes: null };
  return {
    notes: <BlockNotes notices={notices} source={source} footnote={footnote} messages={messages} />,
  };
}
