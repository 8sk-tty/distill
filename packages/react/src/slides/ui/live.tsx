import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRenderContext } from "../../renderer/context.ts";
import { interpolate } from "../../i18n/index.ts";
import { useSlidesDeck } from "../context.ts";
import { slideTitle } from "../titles.ts";

/**
 * Says where a move arrived, politely. Empty until the first move. When the deck changes under the
 * reader (a filter hides blocks), what was said is cleared once it no longer holds; a slide that
 * stays is not announced again, even under another number. While the deck is still following the
 * reader's slide (a stale plan, or a new one at the old number) nothing is compared.
 */
export function LiveRegion({ index }: { index: number }): ReactNode {
  const { messages } = useRenderContext();
  const { plan, stale, count, numbers } = useSlidesDeck();
  const slide = plan.slides[index]!;
  const title = slideTitle(slide, numbers, messages);
  // What the slide starts with: it stays when slides before it go and its number changes.
  const first = slide.items[0];
  const id = `${slide.section?.path}|${first?.node.path}|${(first?.table ?? first?.replicas)?.start}`;
  const values = { n: index + 1, total: count, title: title ?? "" };
  const message = interpolate(
    title ? messages.slideAnnouncement : messages.slideLabelUntitled,
    values,
  );
  const [text, setText] = useState("");
  /** The slide last settled on. */
  const shown = useRef({ index, id, message });
  const drawn = useRef({ plan, index });
  useEffect(() => {
    const last = drawn.current;
    drawn.current = { plan, index };
    // Over a stale plan only the reader's own move arrives anywhere.
    if (stale && (last.plan !== plan || last.index === index)) {
      if (shown.current.message !== message) setText("");
      return;
    }
    // A new plan is drawn at the old number before the deck moves to the reader's slide: the move
    // renders again within this task, and takes this comparison's place.
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      const before = shown.current;
      shown.current = { index, id, message };
      if (before.id !== id && before.index !== index) setText(message);
      else if (before.message !== message) setText("");
    });
    return () => {
      live = false;
    };
  }, [plan, stale, index, id, message]);
  return (
    <div className="ds:sr-only" aria-live="polite" data-distill-slides-live="">
      {text}
    </div>
  );
}
