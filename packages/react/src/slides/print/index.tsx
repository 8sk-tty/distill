import type { CSSProperties, ReactNode } from "react";
import { useRenderContext } from "../../renderer/context.ts";

/**
 * Mount point of what printing a deck needs in the DOM: the page `<style>`, and what a Ctrl+P before
 * the plan exists shows (`planned` false). (m4.md 3.6)
 */
export function SlidesPrintMount({ planned }: { planned: boolean }): ReactNode {
  const { target, messages } = useRenderContext();
  // No plan, so no slide to print: say the rows are not in rather than print an empty frame.
  return !planned && target === "print" ? <p>{messages.printNotLoaded}</p> : null;
}

/** Extra style of slide `index` (the named `page`). */
export function slidePrintStyle(_index: number): CSSProperties {
  return {};
}
