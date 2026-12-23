/**
 * The shared wrappers of the `slots` prop (design v1/m5.md 3.3). A block puts its default heading
 * or loading / empty / error display inside one; without the slot the wrapper is that default and
 * nothing else. A slot that throws gives its place back to the default, for that block only; it is tried again
 * when the document version, the slot component, the tier or the mode changes. The host hears of it once per
 * (document version, slot, block), so a retry that throws again is silent.
 */
import { type ComponentType, createContext, type ReactNode, useContext, useMemo } from "react";
import type {
  BlockErrorSlotProps,
  BlockHeaderSlotProps,
  BlockStateSlotProps,
  DistillErrorEvent,
  DistillSlots,
  RendererDiagnostic,
  SlotBlockInfo,
} from "../types.ts";
import { BlockBoundary } from "./block-boundary.tsx";
import { RenderContext, useRenderContext } from "./context.ts";
import { useInternals } from "./internals.ts";

export const SlotsContext = createContext<DistillSlots | undefined>(undefined);

/**
 * The `target` and `tier` the slots of a subtree are told, when they are not the render context's: the
 * print copy of a block under edit is a print view inside a screen renderer. Only the slots read it. The
 * render context stays as it is there, because an insight's refs line reads its `target` and `tier` as
 * those of the page it prints with, which is the live screen tree (blocks/insight/refs.ts).
 */
export const SlotViewContext = createContext<{ target: "print"; tier: "print" } | undefined>(
  undefined,
);

/** What a wrapper needs to know of its block. */
export interface SlotBlockSource {
  id: string;
  type: string;
  title?: string | undefined;
  description?: string | undefined;
}

/** Tells the host once per (document version, slot, block). */
export function reportSlotError(input: {
  slot: keyof DistillSlots;
  blockId: string;
  error: unknown;
  documentVersion: number;
  claimRenderEvent(documentVersion: number, key: string): boolean;
  emit(event: DistillErrorEvent): void;
  report(diagnostic: RendererDiagnostic): void;
}): void {
  const { slot, blockId, error } = input;
  if (!input.claimRenderEvent(input.documentVersion, `slot:${slot}:${blockId}`)) return;
  input.emit({ kind: "render", blockId, error });
  input.report({
    code: "slot_error",
    severity: "warning",
    category: "semantic",
    path: ["slots", slot, blockId],
    message: `the "${slot}" slot threw for block "${blockId}"; the default display is shown`,
    blockId,
  });
}

interface SlotProps<P extends SlotBlockInfo> {
  slot: keyof DistillSlots;
  component: ComponentType<P>;
  block: SlotBlockSource;
  extra: Omit<P, keyof SlotBlockInfo | "children">;
  children: ReactNode;
}

const text = (value: string | undefined) => (value?.trim() ? value : undefined);

/** Mounted only when the host gave the slot, so a block without one needs no renderer context. */
function Slot<P extends SlotBlockInfo & { children: ReactNode }>({
  slot,
  component,
  block,
  extra,
  children,
}: SlotProps<P>) {
  const ctx = useRenderContext();
  const internals = useInternals();
  const { documentVersion } = internals;
  const { target, tier } = useContext(SlotViewContext) ?? ctx;
  const { mode } = ctx;
  // A new object exactly when one of these changes. Not a React key: a healthy slot must not remount.
  const resetKey = useMemo(
    () => ({ documentVersion, component, tier, mode }),
    [documentVersion, component, tier, mode],
  );
  // Widened: TypeScript cannot check a spread against the generic `P`.
  const Custom = component as ComponentType<object>;
  const title = text(block.title);
  const description = text(block.description);
  const info: SlotBlockInfo = {
    id: block.id,
    type: block.type,
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
    mode: ctx.mode,
    target,
    tier,
  };
  return (
    <BlockBoundary
      resetKey={resetKey}
      fallback={children}
      onCatch={(error) =>
        reportSlotError({
          slot,
          blockId: block.id,
          error,
          documentVersion: internals.documentVersion,
          claimRenderEvent: internals.claimRenderEvent,
          emit: ctx.emit,
          report: ctx.report,
        })
      }
    >
      <Custom {...info} {...extra}>
        {children}
      </Custom>
    </BlockBoundary>
  );
}

interface WrapperProps {
  block: SlotBlockSource;
  children: ReactNode;
}

export function BlockHeaderSlot({
  block,
  headingLevel,
  children,
}: WrapperProps & { headingLevel: BlockHeaderSlotProps["headingLevel"] }) {
  const component = useContext(SlotsContext)?.blockHeader;
  if (!component) return <>{children}</>;
  return (
    <Slot<BlockHeaderSlotProps>
      slot="blockHeader"
      component={component}
      block={block}
      extra={{ headingLevel }}
    >
      {children}
    </Slot>
  );
}

/** Not used in a print tree: print has no loading display of its own. */
export function BlockLoadingSlot({ block, children }: WrapperProps) {
  const component = useContext(SlotsContext)?.blockLoading;
  const target = useContext(RenderContext)?.target;
  if (!component || target === "print") return <>{children}</>;
  return (
    <Slot<BlockStateSlotProps> slot="blockLoading" component={component} block={block} extra={{}}>
      {children}
    </Slot>
  );
}

export function BlockEmptySlot({ block, children }: WrapperProps) {
  const component = useContext(SlotsContext)?.blockEmpty;
  if (!component) return <>{children}</>;
  return (
    <Slot<BlockStateSlotProps> slot="blockEmpty" component={component} block={block} extra={{}}>
      {children}
    </Slot>
  );
}

export function BlockErrorSlot({
  block,
  retry,
  children,
}: WrapperProps & { retry?: (() => void) | undefined }) {
  const component = useContext(SlotsContext)?.blockError;
  if (!component) return <>{children}</>;
  return (
    <Slot<BlockErrorSlotProps>
      slot="blockError"
      component={component}
      block={block}
      extra={retry ? { retry } : {}}
    >
      {children}
    </Slot>
  );
}
