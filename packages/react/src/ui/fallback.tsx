import { type ReactElement, useContext } from "react";
import type { FallbackKind, FallbackProps } from "../internal/contracts.ts";
import { BlockErrorSlot } from "../renderer/slots.tsx";
import { FailedBlockContext } from "./block-slots.tsx";
import {
  IconDataError,
  IconInvalid,
  IconMissingResolver,
  IconRenderError,
  IconUnsupported,
} from "./icons.tsx";
import { useUiMessages } from "./messages.ts";
import { retryName } from "./retry-name.ts";

// Every kind differs by glyph shape and border style, not just colour.
// None is an alert (design v1/m8.md 3.1): each is a `note`.
const KINDS: Record<FallbackKind, { icon: () => ReactElement; box: string }> = {
  invalid: {
    icon: IconInvalid,
    box: "ds:border-dashed ds:border-(color:--ds-muted-fg)",
  },
  unsupported: {
    icon: IconUnsupported,
    box: "ds:border-dotted ds:border-(color:--ds-warning)",
  },
  "missing-resolver": {
    icon: IconMissingResolver,
    box: "ds:border-dashed ds:border-(color:--ds-warning)",
  },
  "data-error": {
    icon: IconDataError,
    box: "ds:border-solid ds:border-(color:--ds-negative)",
  },
  "render-error": {
    icon: IconRenderError,
    box: "ds:border-double ds:border-4 ds:border-(color:--ds-negative)",
  },
};

export function Fallback({
  kind,
  title,
  message,
  blockId,
  onRetry,
  retryTitle,
}: FallbackProps & {
  /** Names the retry button when the title is shown by the surrounding card, not by this frame. */
  retryTitle?: string | undefined;
}) {
  const { retry, retryBlock } = useUiMessages();
  const { icon: Icon, box } = KINDS[kind];
  const failed = useContext(FailedBlockContext);
  const display = (
    <div
      // a note, never an alert: several blocks may fail at once and reading over each other helps nobody
      role="note"
      data-fallback={kind}
      data-block-id={blockId}
      className={`ds:flex ds:min-w-0 ds:items-start ds:gap-3 ds:rounded-(--ds-radius) ds:border ds:bg-(--ds-card) ds:p-(--ds-card-padding) ds:text-(color:--ds-card-fg) ${box}`}
    >
      <Icon />
      <div className="ds:flex ds:min-w-0 ds:flex-1 ds:flex-col ds:gap-1 ds:text-sm">
        {title !== undefined && title !== "" && (
          <strong dir="auto" className="ds:font-semibold">
            {title}
          </strong>
        )}
        <span dir="auto" className="ds:text-(color:--ds-muted-fg)">
          {message}
        </span>
        {onRetry !== undefined && (
          <button
            type="button"
            aria-label={retryName(retryTitle ?? title, { retry, retryBlock })}
            onClick={onRetry}
            className="ds:mt-2 ds:inline-flex ds:min-h-[44px] ds:min-w-[44px] ds:cursor-pointer ds:items-center ds:justify-center ds:self-start ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:px-4 ds:text-(color:--ds-fg) ds:[font:inherit] ds:hover:bg-(--ds-muted) ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)"
          >
            {retry}
          </button>
        )}
      </div>
    </div>
  );
  return failed ? <BlockErrorSlot block={failed}>{display}</BlockErrorSlot> : display;
}
