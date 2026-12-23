/**
 * The `slots` wrappers (renderer/slots.tsx) as the blocks use them: the block is read from the frame's
 * context, so a part deep inside a block need not be handed it. Without a frame (a unit render) or
 * without the slot, each wrapper is its children and nothing else: the markup is unchanged.
 * A block with a header slot names itself with `aria-label` (`useCustomHeader`).
 */
import { createContext, type ReactNode, useContext } from "react";
import { useBlockHeadingLevel } from "../containers/section-heading.ts";
import {
  BlockEmptySlot,
  BlockErrorSlot,
  BlockHeaderSlot,
  BlockLoadingSlot,
  type SlotBlockSource,
  SlotsContext,
} from "../renderer/slots.tsx";
import type { SettleStatus } from "../types.ts";

/** The built-in block being drawn; provided by the frame. */
export const BlockSourceContext = createContext<SlotBlockSource | undefined>(undefined);

/**
 * The block a `<Fallback>` of the FRAME stands for, so that it goes into `blockError`. Separate from
 * `BlockSourceContext`: a fallback a block draws inside itself is wrapped by that block, or not at all.
 */
export const FailedBlockContext = createContext<SlotBlockSource | undefined>(undefined);

/** A slide drawn as a thumbnail of the overview (slides/ui/overview.tsx): its stand-ins are not failures. */
export const ThumbnailContext = createContext(false);

/** Provided by a table or a chart that keeps the focus and announces a retry (retry-announcement.ts). */
export const RetryPressContext = createContext<(() => unknown) | undefined>(undefined);

/**
 * Whether the host draws this block's header. Its heading may then not be in the document
 * (`children` need not be rendered), so the block is named with `aria-label`, not by the heading.
 */
export function useCustomHeader(): boolean {
  const block = useContext(BlockSourceContext);
  const custom = useContext(SlotsContext)?.blockHeader;
  return block !== undefined && custom !== undefined;
}

/**
 * The default heading of a block. With a `blockHeader` slot an outer element keeps the marker the
 * print CSS looks for (`[data-ds-card] > [data-ds-block-title]`), whatever the host draws.
 */
export function HeaderSlot({ children }: { children: ReactNode }) {
  const block = useContext(BlockSourceContext);
  const custom = useCustomHeader();
  const headingLevel = useBlockHeadingLevel();
  if (!block || !custom) return <>{children}</>;
  return (
    <div data-ds-block-title="">
      <BlockHeaderSlot block={block} headingLevel={headingLevel}>
        {children}
      </BlockHeaderSlot>
    </div>
  );
}

export function LoadingSlot({ children }: { children: ReactNode }) {
  const block = useContext(BlockSourceContext);
  return block ? <BlockLoadingSlot block={block}>{children}</BlockLoadingSlot> : <>{children}</>;
}

export function EmptySlot({ children }: { children: ReactNode }) {
  const block = useContext(BlockSourceContext);
  return block ? <BlockEmptySlot block={block}>{children}</BlockEmptySlot> : <>{children}</>;
}

export function ErrorSlot({
  retry,
  children,
}: {
  retry?: (() => void) | undefined;
  children: ReactNode;
}) {
  const block = useContext(BlockSourceContext);
  const press = useContext(RetryPressContext);
  if (!block) return <>{children}</>;
  // The host's button is not marked as a retry button: its `retry` does what a press on ours does.
  // The default button (in `children`) is the block's own and does not call this one: nothing runs twice.
  const pressed =
    retry && press
      ? () => {
          press();
          retry();
        }
      : retry;
  return (
    <BlockErrorSlot block={block} retry={pressed}>
      {children}
    </BlockErrorSlot>
  );
}

/**
 * The empty display of a block that writes its settle status on that element. With a `blockEmpty`
 * slot the status moves to an outer element, so it stays whatever the host draws.
 */
export function SettledEmpty({
  status,
  className,
  children,
}: {
  status: SettleStatus;
  className: string;
  children: ReactNode;
}) {
  const custom = useContext(SlotsContext)?.blockEmpty;
  const block = useContext(BlockSourceContext);
  if (!block || !custom)
    return (
      <p data-distill-settled={status} className={className}>
        {children}
      </p>
    );
  return (
    <div data-distill-settled={status}>
      <BlockEmptySlot block={block}>
        <p className={className}>{children}</p>
      </BlockEmptySlot>
    </div>
  );
}
