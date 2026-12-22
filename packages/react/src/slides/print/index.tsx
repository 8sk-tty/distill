import type { CSSProperties, ReactNode } from "react";
import { useRenderContext } from "../../renderer/context.ts";
import { useInternals } from "../../renderer/internals.ts";

/**
 * Mount point of what printing a deck needs in the DOM: the page `<style>`, and what a Ctrl+P before
 * the plan exists shows (`planned` false). (m4.md 3.6)
 */
export function SlidesPrintMount({ planned }: { planned: boolean }): ReactNode {
  const { target, messages } = useRenderContext();
  const { dataPurpose } = useInternals();
  // Ctrl+P before the plan exists (the only print that reads a snapshot): there is no
  // slide to print, so say the rows are not in. A print that fetches for itself waits for them.
  return !planned && target === "print" && dataPurpose === "snapshot" ? (
    <p>{messages.printNotLoaded}</p>
  ) : null;
}

/** Extra style of slide `index` (the named `page`). */
export function slidePrintStyle(_index: number): CSSProperties {
  return {};
}
