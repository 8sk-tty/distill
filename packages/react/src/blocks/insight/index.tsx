import { useEffect, useId, useRef, useState } from "react";
import { useBlockEnvironment } from "../../renderer/environment.ts";
import type { BlockComponentProps, SettleStatus } from "../../types.ts";
import { Card } from "../../ui/index.tsx";

interface InsightProps {
  summary: string;
  highlights?: { text: string }[] | null | undefined;
  concerns?: { text: string }[] | null | undefined;
}

/**
 * Text is rendered as React text children: never as HTML (AGENTS.md).
 *
 * No UI string is hard-coded. Highlights and concerns are told apart by structure (two separate
 * lists, each with its own decorative marker hidden from assistive tech) and not by colour alone.
 * Section labels and an "expand" label are missing from `Messages` (see the report).
 */
function List({ kind, items, marker, accent }: { kind: "highlights" | "concerns"; items: { text: string }[]; marker: string; accent: string }) {
  return (
    <ul role="list" data-distill-insight-list={kind} className={`ds:m-0 ds:grid ds:list-none ds:gap-1 ds:border-0 ds:border-l-2 ds:border-solid ds:pl-3 ${accent}`}>
      {items.map((item, i) => (
        <li key={i} className="ds:flex ds:gap-2 ds:text-fg">
          <span aria-hidden="true" className="ds:w-4 ds:shrink-0 ds:text-center ds:font-semibold">
            {marker}
          </span>
          <span className="ds:min-w-0 ds:wrap-anywhere">{item.text}</span>
        </li>
      ))}
    </ul>
  );
}

function Details({ highlights, concerns }: Pick<InsightProps, "highlights" | "concerns">) {
  const hasHighlights = highlights != null && highlights.length > 0;
  const hasConcerns = concerns != null && concerns.length > 0;
  if (!hasHighlights && !hasConcerns) return null;
  return (
    <div className="ds:mt-2 ds:grid ds:gap-3 ds:text-sm">
      {hasHighlights && <List kind="highlights" items={highlights} marker="✓" accent="ds:border-positive" />}
      {hasConcerns && <List kind="concerns" items={concerns} marker="!" accent="ds:border-negative" />}
    </div>
  );
}

export interface InsightViewProps extends BlockComponentProps<InsightProps> {
  /** Dashboard on screen: one line + a button. Report and print: always the full structure. */
  expanded?: boolean;
  onToggle?: () => void;
}

/** Pure view: `expanded` and `onToggle` come from the wrapper (or from a test). */
export function InsightView({ block, mode, target, expanded = false, onToggle }: InsightViewProps) {
  const contentId = useId();
  const { summary, highlights, concerns } = block.props;
  const collapsible = mode === "dashboard" && target === "screen" && onToggle !== undefined;

  if (!collapsible) {
    return (
      <div data-distill-settled="success">
        <p className="ds:m-0 ds:leading-relaxed ds:wrap-anywhere">{summary}</p>
        <Details highlights={highlights} concerns={concerns} />
      </div>
    );
  }

  return (
    <div data-distill-settled="success">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={contentId}
        onClick={onToggle}
        className="ds:flex ds:min-h-11 ds:w-full ds:cursor-pointer ds:items-center ds:gap-2 ds:border-0 ds:bg-transparent ds:p-0 ds:text-left ds:text-inherit ds:[font:inherit] ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)"
      >
        {/* The button is named by the summary text itself (no label string exists in Messages). */}
        <span className={expanded ? "ds:min-w-0 ds:flex-1 ds:leading-relaxed ds:wrap-anywhere" : "ds:min-w-0 ds:flex-1 ds:truncate"}>{summary}</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="ds:shrink-0"
        >
          {/* Down when collapsed, up when expanded (two paths: no transform utility, the stylesheet allows none). */}
          <path d={expanded ? "M3 10l5-5 5 5" : "M3 6l5 5 5-5"} />
        </svg>
      </button>
      <div id={contentId}>{expanded && <Details highlights={highlights} concerns={concerns} />}</div>
    </div>
  );
}

function widthKey(width: ReturnType<typeof useBlockEnvironment>["width"]): string {
  return width.kind === "grid" ? `grid:${width.span}` : `flow:${width.width}`;
}

export function Insight(props: BlockComponentProps<InsightProps>) {
  const { block, mode, target, tier, reportSettled } = props;
  const { width } = useBlockEnvironment();
  const [expanded, setExpanded] = useState(false);
  const status: SettleStatus = "success";

  // Settlement: after commit, once per input change (never during render: R2 / StrictMode).
  const latest = useRef(reportSettled);
  useEffect(() => {
    latest.current = reportSettled;
  });
  const wKey = widthKey(width);
  useEffect(() => {
    latest.current(status);
  }, [status, block.props, mode, target, tier, wKey]);

  // The root carries the page-break rule for the whole block (title included).
  return (
    <div className="ds:break-inside-avoid">
      <Card title={block.title} description={block.description}>
        <InsightView {...props} expanded={expanded} onToggle={() => setExpanded((v) => !v)} />
      </Card>
    </div>
  );
}
