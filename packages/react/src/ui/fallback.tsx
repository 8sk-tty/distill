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

// Every kind differs by glyph shape and border style, not just colour.
// Runtime failures (data / render) are `alert`: they can appear after load and offer a retry.
// Document-level problems (invalid / unsupported / missing resolver) are static: `note`.
const KINDS: Record<
  FallbackKind,
  { role: "note" | "alert"; icon: () => ReactElement; box: string }
> = {
  invalid: {
    role: "note",
    icon: IconInvalid,
    box: "ds:border-dashed ds:border-(color:--ds-muted-fg)",
  },
  unsupported: {
    role: "note",
    icon: IconUnsupported,
    box: "ds:border-dotted ds:border-(color:--ds-warning)",
  },
  "missing-resolver": {
    role: "note",
    icon: IconMissingResolver,
    box: "ds:border-dashed ds:border-(color:--ds-warning)",
  },
  "data-error": {
    role: "alert",
    icon: IconDataError,
    box: "ds:border-solid ds:border-(color:--ds-negative)",
  },
  "render-error": {
    role: "alert",
    icon: IconRenderError,
    box: "ds:border-double ds:border-4 ds:border-(color:--ds-negative)",
  },
};

export function Fallback({ kind, title, message, blockId, onRetry }: FallbackProps) {
  const { retry } = useUiMessages();
  const { role, icon: Icon, box } = KINDS[kind];
  const failed = useContext(FailedBlockContext);
  const display = (
    <div
      role={role}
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
