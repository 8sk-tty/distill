/**
 * PLACEHOLDER (M3 C2a). `callout` is registered as a leaf so the frame, the registry and the
 * context seams are in place; until its owner replaces this file it shows the same "unsupported"
 * fallback an undrawn kind shows (no diagnostic: the document is valid). Keep the export name
 * `Callout` and the `BlockComponentProps` signature when replacing it.
 */
import { useBlockEnvironment } from "../../renderer/environment.ts";
import type { BlockComponentProps } from "../../types.ts";
import { Fallback } from "../../ui/index.tsx";

export function Callout({ block }: BlockComponentProps<unknown>) {
  const { messages } = useBlockEnvironment();
  return (
    <Fallback
      kind="unsupported"
      title={block.title}
      message={messages.unsupportedBlock}
      blockId={block.id}
    />
  );
}
