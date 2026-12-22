/**
 * The wait of a table of contents jump: scroll to and focus a section's heading once the section is
 * drawn open. It looks once per animation frame. A controlled host may apply the opening late, or never, so
 * the wait is bounded by elapsed time: `DEFAULT_READY_TIMEOUT_MS` after the press it gives up, and no later
 * change moves the page. The host's `readyTimeout` is not used: 0 would give up on every late host.
 */
import { focusSectionHeading } from "../containers/section-jump.ts";
import { DEFAULT_READY_TIMEOUT_MS } from "../internal/constants.ts";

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
  const deadline = performance.now() + DEFAULT_READY_TIMEOUT_MS;
  const attempt = (): void => {
    // Time first: frames stop in a background tab, and the first one back may be long after.
    if (performance.now() < deadline) {
      const frame = root.getElementById(domId);
      if (!frame || !isDrawnOpen(frame)) {
        request = requestAnimationFrame(attempt);
        return;
      }
      focusSectionHeading(frame);
    }
    onEnd();
  };
  // From the next frame: a synchronous host has committed the opening by then.
  request = requestAnimationFrame(attempt);
  return () => cancelAnimationFrame(request);
}
