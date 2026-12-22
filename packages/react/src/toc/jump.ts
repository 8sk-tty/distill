/**
 * The wait of a table of contents jump: scroll to and focus a section's heading once the section is
 * drawn open. A controlled host may apply the opening late, or never, so the wait is bounded by animation
 * frames like the insight jump (`blocks/insight/reveal.ts`): after `MAX_REVEAL_FRAMES` it gives up, and no
 * later change moves the page.
 */
import { MAX_REVEAL_FRAMES } from "../blocks/insight/reveal.ts";
import { focusSectionHeading } from "../containers/section-jump.ts";

/** A closed ancestor mounts nothing, so only the section's own toggle is left to read. */
function isDrawnOpen(frame: Element): boolean {
  const toggle = frame.querySelector("h2, h3, h4, h5, h6")?.querySelector(":scope > button");
  return toggle?.getAttribute("aria-expanded") !== "false";
}

/**
 * Waits for the section frame `domId` in `root` (the document or shadow root of the pressed button) and
 * focuses its heading. `onEnd` runs when the wait ends by itself. Returns the function that cancels it.
 */
export function jumpWhenOpen(
  root: Pick<Document, "getElementById">,
  domId: string,
  onEnd: () => void,
): () => void {
  let request = 0;
  const attempt = (framesLeft: number): void => {
    const frame = root.getElementById(domId);
    if (frame && isDrawnOpen(frame)) focusSectionHeading(frame);
    else if (framesLeft > 0) {
      request = requestAnimationFrame(() => attempt(framesLeft - 1));
      return;
    }
    onEnd();
  };
  // From the next frame: a synchronous host has committed the opening by then.
  request = requestAnimationFrame(() => attempt(MAX_REVEAL_FRAMES));
  return () => cancelAnimationFrame(request);
}
