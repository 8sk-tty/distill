import { DEFAULT_LIMITS, type Claim, type ReviewStatus } from "@8sk-tty/distill-schema";
import { useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { interpolate } from "../../i18n/index.ts";
import type { Messages } from "../../internal/contracts.ts";
import { RenderContext } from "../../renderer/context.ts";
import { useBlockEnvironment } from "../../renderer/environment.ts";
import { InternalsContext } from "../../renderer/internals.ts";
import type { BlockComponentProps, SettleStatus, Target, Tier } from "../../types.ts";
import { Bdi, Card, ReviewBadge } from "../../ui/index.tsx";
import { MarkdownContent } from "../markdown/index.tsx";
import { presentText } from "../present-text.ts";
import { Claims, useClaimRoom } from "./claims.tsx";
import { markdownPlainText } from "./markdown-text.ts";
import { resolveRefs, type InsightRef, type RefView } from "./refs.ts";
import { revealBlock } from "./reveal.ts";

interface InsightProps {
  summary: string;
  format?: "text" | "markdown" | undefined;
  highlights?: { text: string }[] | null | undefined;
  concerns?: { text: string }[] | null | undefined;
  refs?: InsightRef[] | undefined;
  reviewStatus?: ReviewStatus | undefined;
  claims?: Claim[] | undefined;
}

/**
 * `format: "text"` (or none, the v0.1 behaviour): the text is rendered as React text children, never as
 * HTML (AGENTS.md). `format: "markdown"` (m3.md 3.13): the summary goes through the shared markdown part
 * (raw HTML off, links allow-listed) with headings drawn as bold paragraphs, so the card keeps the
 * section's heading hierarchy; each highlight and concern is inline markdown only.
 *
 * No UI string is hard-coded. Highlights and concerns are told apart by structure (two separate
 * lists, each with its own decorative marker hidden from assistive tech) and not by colour alone.
 * The lists are named by `messages` (aria-label); the toggle is named by the summary and adds an action
 * word for assistive tech (`aria-expanded` carries the state). The toggle is a button, so with markdown
 * it holds the summary flattened to plain text (no link, paragraph or heading inside a button); the
 * rendered summary (`headingsAsBold`: a heading is a bold paragraph) sits below it once the insight is
 * expanded. A summary that flattens to nothing is named by the block's title, else by the action word,
 * and that word is then the visible label, not said twice.
 *
 * `refs` are the blocks the insight rests on, below the body. On screen each is a button that reveals
 * its target (`revealBlock`); in print each is plain text with the target's section number. The review
 * badge is part of the insight (not of the edit overlay) and follows the host's `reviewBadge`.
 *
 * `claims` are the numbers of the text to compare with the data (./claims.tsx); with the badge shown, the
 * first line of the card keeps room for it.
 */
function ItemText({ text, markdown, target }: { text: string; markdown: boolean; target: Target }) {
  if (!markdown) return <span className="ds:min-w-0 ds:wrap-anywhere">{text}</span>;
  return (
    <span dir="auto" className="ds:min-w-0 ds:wrap-anywhere">
      <MarkdownContent content={text} variant="inlineOnly" target={target} />
    </span>
  );
}

function List({
  kind,
  label,
  items,
  marker,
  accent,
  messages,
  markdown,
  target,
}: {
  kind: "highlights" | "concerns";
  label: string;
  items: { text: string }[];
  marker: string;
  accent: string;
  messages: Messages;
  markdown: boolean;
  target: Target;
}) {
  const most = useContext(InternalsContext)?.maxInsightItems ?? DEFAULT_LIMITS.maxInsightItems;
  const formatters = useContext(RenderContext)?.formatters;
  const omitted = items.length - most;
  return (
    <ul
      // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- markup is frozen: `role="list"` keeps list semantics where `list-style: none` removes them (Safari / VoiceOver)
      role="list"
      aria-label={label}
      data-distill-insight-list={kind}
      className={`ds:m-0 ds:grid ds:list-none ds:gap-1 ds:border-0 ds:border-s-2 ds:border-solid ds:ps-3 ${accent}`}
    >
      {items.slice(0, most).map((item, i) => (
        <li key={i} className="ds:flex ds:gap-2 ds:text-fg">
          <span aria-hidden="true" className="ds:w-4 ds:shrink-0 ds:text-center ds:font-semibold">
            {marker}
          </span>
          <ItemText text={item.text} markdown={markdown} target={target} />
        </li>
      ))}
      {omitted > 0 && (
        <li data-distill-omitted="" className="ds:text-(color:--ds-muted-fg)">
          {interpolate(messages.omittedItems, {
            count: formatters?.number(omitted) ?? String(omitted),
          })}
        </li>
      )}
    </ul>
  );
}

/** The two lists. The speaker notes of a slide show them without the summary (m4.md 3.5). */
export function InsightDetails({
  highlights,
  concerns,
  messages,
  markdown,
  target,
}: Pick<InsightProps, "highlights" | "concerns"> & {
  messages: Messages;
  markdown: boolean;
  target: Target;
}) {
  const hasHighlights = highlights != null && highlights.length > 0;
  const hasConcerns = concerns != null && concerns.length > 0;
  if (!hasHighlights && !hasConcerns) return null;
  return (
    <div className="ds:mt-2 ds:grid ds:gap-3 ds:text-sm">
      {hasHighlights && (
        <List
          kind="highlights"
          label={messages.highlightsLabel}
          items={highlights}
          marker="✓"
          accent="ds:border-positive"
          messages={messages}
          markdown={markdown}
          target={target}
        />
      )}
      {hasConcerns && (
        <List
          kind="concerns"
          label={messages.concernsLabel}
          items={concerns}
          marker="!"
          accent="ds:border-negative"
          messages={messages}
          markdown={markdown}
          target={target}
        />
      )}
    </div>
  );
}

function Summary({
  summary,
  markdown,
  target,
}: {
  summary: string;
  markdown: boolean;
  target: Target;
}) {
  if (!markdown)
    return (
      <p className="ds:m-0 ds:leading-[var(--ds-line-height,1.625)] ds:wrap-anywhere">{summary}</p>
    );
  return (
    <div dir="auto" data-distill-insight-summary="markdown" className="ds:wrap-anywhere">
      <MarkdownContent content={summary} variant="headingsAsBold" target={target} />
    </div>
  );
}

const REF_BUTTON_CLASS =
  "ds:inline-flex ds:min-h-6 ds:cursor-pointer ds:items-center ds:border-0 ds:bg-transparent ds:p-0 ds:text-start ds:text-primary ds:underline ds:underline-offset-2 ds:[font:inherit] ds:wrap-anywhere ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)";

/**
 * The refs line: a label ("Evidence") and the refs as a list. A ref is a button only on screen, with a
 * renderer around it and a valid target that is drawn in this mode (`resolveRefs`); every other ref is
 * plain text, and in print it carries the number of the target's section when the target is printed.
 * The renderer context is read as OPTIONAL: an insight rendered on its own has no document to look in, so its
 * refs are text. The `target` and `tier` are the VIEW's (the props it was drawn with): the edit form draws a
 * print copy (`target="print"`, `tier="print"`) inside a screen renderer, and that copy must print text, not
 * screen buttons. Its numbers follow the CONTEXT's tier and target (the `page`): the copy is printed only with
 * the live screen tree around it (styles/print/edit.css), so it numbers like the headings printed there and
 * gives no number to a target inside a section that is closed there.
 */
function Refs({
  refs,
  messages,
  target,
  tier,
}: {
  refs: readonly InsightRef[];
  messages: Messages;
  target: Target;
  tier: Tier;
}) {
  const context = useContext(RenderContext);
  const labelId = useId();
  const root = context?.document.root;
  const mode = context?.mode;
  const switchState = context?.state.switch;
  const filters = context?.state.filters;
  const openSections = context?.state.openSections;
  const pageTier = context?.tier ?? tier;
  const pageTarget = context?.target ?? target;
  const views = useMemo<RefView[]>(() => {
    if (root === undefined || mode === undefined)
      return refs.map((ref) => ({ blockId: ref.blockId, name: ref.label?.trim() || ref.blockId }));
    return resolveRefs({
      root,
      refs,
      mode,
      tier,
      target,
      switchState,
      filters,
      openSections,
      page: { tier: pageTier, target: pageTarget },
    });
  }, [root, mode, tier, target, switchState, filters, openSections, refs, pageTier, pageTarget]);
  if (views.length === 0) return null;
  return (
    <div
      data-distill-insight-refs
      dir="auto"
      className="ds:mt-3 ds:flex ds:flex-wrap ds:items-baseline ds:gap-x-2 ds:gap-y-1 ds:text-sm"
    >
      <span id={labelId} className="ds:font-semibold ds:text-muted-fg">
        {messages.refsLabel}
      </span>
      <ul
        // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- `role="list"` keeps list semantics where `list-style: none` removes them (Safari / VoiceOver)
        role="list"
        aria-labelledby={labelId}
        className="ds:m-0 ds:flex ds:min-w-0 ds:list-none ds:flex-wrap ds:gap-x-2 ds:gap-y-1 ds:p-0"
      >
        {views.map((view, i) => (
          <li key={i} className="ds:flex ds:min-w-0 ds:gap-2">
            {/* A neutral glyph between refs: no word, so it needs no message (and no translation). */}
            {i > 0 && (
              <span aria-hidden="true" className="ds:text-muted-fg">
                ·
              </span>
            )}
            {view.path !== undefined && context ? (
              <button
                type="button"
                className={REF_BUTTON_CLASS}
                onClick={(event) =>
                  revealBlock(view.blockId, {
                    document: context.document,
                    mode: context.mode,
                    setOpenSection: context.setOpenSection,
                    domId: context.blockDomId(view.blockId, view.path),
                    root: event.currentTarget.getRootNode() as Document | ShadowRoot,
                  })
                }
              >
                <Bdi>{view.name}</Bdi>
              </button>
            ) : (
              <span className="ds:min-w-0 ds:wrap-anywhere">
                {view.number === undefined ? "" : `${view.number} `}
                <Bdi>{view.name}</Bdi>
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface InsightViewProps extends BlockComponentProps<InsightProps> {
  /** Dashboard on screen: one line + a button. Report and print: always the full structure. */
  expanded?: boolean;
  onToggle?: () => void;
}

/** Pure view: `expanded` and `onToggle` come from the wrapper (or from a test). */
export function InsightView({
  block,
  mode,
  target,
  tier,
  expanded = false,
  onToggle,
}: InsightViewProps) {
  const contentId = useId();
  const { messages, reviewBadge } = useBlockEnvironment();
  const { summary, highlights, concerns, refs, reviewStatus, format } = block.props;
  const markdown = format === "markdown";
  const collapsible = mode === "dashboard" && target === "screen" && onToggle !== undefined;
  const badge =
    reviewBadge && reviewStatus !== undefined ? (
      <div className="ds:mb-2">
        <ReviewBadge status={reviewStatus} messages={messages} />
      </div>
    ) : null;
  const refsLine =
    refs && refs.length > 0 ? (
      <Refs refs={refs} messages={messages} target={target} tier={tier} />
    ) : null;

  if (!collapsible) {
    return (
      <div data-distill-settled="success">
        {badge}
        <Summary summary={summary} markdown={markdown} target={target} />
        <InsightDetails
          highlights={highlights}
          concerns={concerns}
          messages={messages}
          markdown={markdown}
          target={target}
        />
        {refsLine}
      </div>
    );
  }

  // The button names itself by the summary. Markdown is flattened to plain text there and stays on one
  // line: the rendered summary is part of the expanded content below. A summary that flattens to nothing
  // (an image with no alt text, a lone code fence) is named by the block's title, else by the action word,
  // so the button always shows some text.
  const action = expanded ? messages.insightCollapse : messages.insightExpand;
  const flat = markdown ? markdownPlainText(summary) : summary;
  const label = flat.trim() !== "" ? flat : block.title?.trim() || action;
  const lineWrapped = expanded && !markdown;
  return (
    <div data-distill-settled="success">
      {badge}
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={contentId}
        onClick={onToggle}
        className="ds:flex ds:min-h-11 ds:w-full ds:cursor-pointer ds:items-center ds:gap-2 ds:border-0 ds:bg-transparent ds:p-0 ds:text-start ds:text-inherit ds:[font:inherit] ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)"
      >
        {/* Named by the summary (plain text; the title, else the action word, when nothing is left of it), plus a screen-reader action word that follows the state. */}
        <span
          className={
            lineWrapped
              ? "ds:min-w-0 ds:flex-1 ds:leading-[var(--ds-line-height,1.625)] ds:wrap-anywhere"
              : "ds:min-w-0 ds:flex-1 ds:truncate"
          }
        >
          {label}
        </span>
        {/* The action word is the visible label when nothing else is left: not said twice. */}
        {label !== action && <span className="ds:sr-only">{action}</span>}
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
      <div id={contentId}>
        {expanded && (
          <>
            {markdown && <Summary summary={summary} markdown target={target} />}
            <InsightDetails
              highlights={highlights}
              concerns={concerns}
              messages={messages}
              markdown={markdown}
              target={target}
            />
            {refsLine}
          </>
        )}
      </div>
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

  const claimRoom = useClaimRoom({
    claims: block.props.claims,
    reviewStatus: block.props.reviewStatus,
    target,
  });

  // The root carries the page-break rule for the whole block (title included).
  return (
    <div className="ds:break-inside-avoid" {...claimRoom}>
      {block.props.claims && block.props.claims.length > 0 && (
        <Claims
          blockId={block.id}
          claims={block.props.claims}
          reviewStatus={block.props.reviewStatus}
          target={target}
        />
      )}
      <Card title={block.title} description={presentText(block.description)}>
        <InsightView {...props} expanded={expanded} onToggle={() => setExpanded((v) => !v)} />
      </Card>
    </div>
  );
}
