import type { ReviewStatus } from "@8sk-tty/distill-schema";
import { useId, type ReactNode } from "react";
import { useBlockHeadingLevel } from "../../containers/section-heading.ts";
import type { Messages } from "../../internal/contracts.ts";
import { useBlockEnvironment } from "../../renderer/environment.ts";
import type { BlockComponentProps } from "../../types.ts";
import { ReviewBadge } from "../../ui/index.tsx";
import { MarkdownContent } from "../markdown/index.tsx";
import { presentText } from "../present-text.ts";
import { HeaderSlot, useCustomHeader } from "../../ui/block-slots.tsx";

type Tone = "info" | "warning" | "success";

interface CalloutProps {
  tone?: Tone;
  body: string;
  format?: "text" | "markdown";
  reviewStatus?: ReviewStatus;
  /** The text before an edit; kept for "restore", never drawn. */
  original?: { body: string; format?: "text" | "markdown" };
}

/** Stroke icons, one per tone: a shape that differs, so the tone never rests on colour alone. */
function ToneIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="ds:mt-0.5 ds:shrink-0"
    >
      {children}
    </svg>
  );
}

const TONES: Record<
  Tone,
  {
    box: string;
    name: keyof Pick<Messages, "toneInfo" | "toneWarning" | "toneSuccess">;
    icon: ReactNode;
  }
> = {
  // Literal strings (the Tailwind scanner). The fill and the text colour are the tone's token pair;
  // the inline-start line takes the matching status colour.
  info: {
    box: "ds:border-(color:--ds-info) ds:bg-(--ds-tone-info-bg) ds:text-(color:--ds-tone-info-fg)",
    name: "toneInfo",
    icon: (
      <ToneIcon>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 8v.01" />
      </ToneIcon>
    ),
  },
  warning: {
    box: "ds:border-(color:--ds-warning) ds:bg-(--ds-tone-warning-bg) ds:text-(color:--ds-tone-warning-fg)",
    name: "toneWarning",
    icon: (
      <ToneIcon>
        <path d="M12 3.5l9.5 16.5h-19z" />
        <path d="M12 10v4.5M12 17.2v.01" />
      </ToneIcon>
    ),
  },
  success: {
    box: "ds:border-(color:--ds-positive) ds:bg-(--ds-tone-success-bg) ds:text-(color:--ds-tone-success-fg)",
    name: "toneSuccess",
    icon: (
      <ToneIcon>
        <circle cx="12" cy="12" r="9" />
        <path d="M8 12.5l2.8 2.8L16.2 9.5" />
      </ToneIcon>
    ),
  },
};

/**
 * A highlighted note (m3.md §3.5): `<aside role="note">` that starts with the tone's name for a screen
 * reader, an icon and a line on the inline-start side (colour is never the only sign), the optional
 * title (`BlockBase.title`) as a heading, and the body as plain text or as markdown in which headings
 * become paragraphs. The body is written by an AI: no raw HTML, and `dir="auto"` so a right-to-left
 * text keeps its own direction. The review badge is drawn here (not by the frame) when the host turns
 * `reviewBadge` on and the block carries a `reviewStatus`; with a header slot it stays outside the
 * slot, so the host's header cannot drop it from unreviewed text.
 */
export function Callout({ block, target }: BlockComponentProps<CalloutProps>) {
  const { messages, reviewBadge } = useBlockEnvironment();
  const titleId = useId();
  const Heading = `h${useBlockHeadingLevel()}` as const;
  const { tone: toneName, body, format, reviewStatus } = block.props;
  // A tone a later v1 adds (enum values may grow, ADR 0002 A-6) is drawn as info, not thrown on.
  const toneKey: Tone =
    toneName !== undefined && Object.hasOwn(TONES, toneName) ? toneName : "info";
  const tone = TONES[toneKey];
  const title = presentText(block.title);
  const description = presentText(block.description);
  const showBadge = reviewBadge && reviewStatus !== undefined;
  const customHeader = useCustomHeader() && (title !== undefined || description !== undefined);
  const badge = showBadge && <ReviewBadge status={reviewStatus} messages={messages} />;
  const header = (
    <>
      {(title !== undefined || (showBadge && !customHeader)) && (
        <div className="ds:flex ds:flex-wrap ds:items-center ds:gap-x-2 ds:gap-y-1">
          {title !== undefined && (
            <Heading
              id={titleId}
              dir="auto"
              className="ds:m-0 ds:text-(length:--ds-h4-size) ds:leading-[var(--ds-heading-line-height,1.375)] ds:font-semibold ds:wrap-anywhere"
            >
              {title}
            </Heading>
          )}
          {!customHeader && badge}
        </div>
      )}
      {description !== undefined && (
        <p dir="auto" className="ds:m-0 ds:text-sm ds:wrap-anywhere">
          {description}
        </p>
      )}
    </>
  );
  return (
    <aside
      role="note"
      data-tone={toneKey}
      aria-labelledby={title !== undefined && !customHeader ? titleId : undefined}
      aria-label={customHeader ? title : undefined}
      className={`ds:flex ds:min-w-0 ds:gap-3 ds:break-inside-avoid ds:rounded-(--ds-radius) ds:border-0 ds:border-s-4 ds:border-solid ds:px-(--ds-card-padding) ds:py-[calc(var(--ds-card-padding)*0.75)] ${tone.box}`}
    >
      <span className="ds:sr-only">{messages[tone.name]}</span>
      {tone.icon}
      <div className="ds:flex ds:min-w-0 ds:flex-1 ds:flex-col ds:gap-1">
        {title !== undefined || description !== undefined ? (
          <HeaderSlot>{header}</HeaderSlot>
        ) : (
          header
        )}
        {customHeader && badge && <div>{badge}</div>}
        {format === "markdown" ? (
          <div dir="auto" className="ds:text-sm">
            <MarkdownContent content={body} variant="headingsAsParagraph" target={target} />
          </div>
        ) : (
          <p
            dir="auto"
            className="ds:m-0 ds:text-sm ds:leading-[var(--ds-line-height,1.625)] ds:whitespace-pre-line ds:wrap-anywhere"
          >
            {body}
          </p>
        )}
      </div>
    </aside>
  );
}
