/**
 * The `slots` wrappers (renderer/slots.tsx) as the blocks use them: the block is read from the frame's
 * context, so a part deep inside a block need not be handed it. Without a frame (a unit render) or
 * without the slot, each wrapper is its children and nothing else: the markup is unchanged.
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

/**
 * The default heading of a block. With a `blockHeader` slot an outer element keeps the marker the
 * print CSS looks for (`[data-ds-card] > [data-ds-block-title]`), whatever the host draws.
 */
export function HeaderSlot({ children }: { children: ReactNode }) {
  const block = useContext(BlockSourceContext);
  const custom = useContext(SlotsContext)?.blockHeader;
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
  if (!block) return <>{children}</>;
  return (
    <BlockErrorSlot block={block} retry={retry}>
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
