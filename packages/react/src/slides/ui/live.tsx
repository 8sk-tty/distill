import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRenderContext } from "../../renderer/context.ts";
import { interpolate } from "../../i18n/index.ts";
import { useSlidesDeck } from "../context.ts";
import { slideTitle } from "../titles.ts";

/**
 * Says where a move arrived, politely. Empty until the first move. When the deck changes under the
 * reader (a filter hides blocks), what was said is cleared once it no longer holds; a slide that
 * stays is not announced again, even under another number.
 */
export function LiveRegion({ index }: { index: number }): ReactNode {
  const { messages } = useRenderContext();
  const { plan, count, numbers } = useSlidesDeck();
  const slide = plan.slides[index]!;
  const title = slideTitle(slide, numbers, messages);
  // What the slide starts with: it stays when slides before it go and its number changes.
  const first = slide.items[0];
  const id = `${slide.section?.path}|${first?.node.path}|${first?.table?.start}`;
  const values = { n: index + 1, total: count, title: title ?? "" };
  const message = interpolate(
    title ? messages.slideAnnouncement : messages.slideLabelUntitled,
    values,
  );
  const [text, setText] = useState("");
  const shown = useRef({ index, id, message });
  useEffect(() => {
    const before = shown.current;
    shown.current = { index, id, message };
    if (before.id !== id && before.index !== index) setText(message);
    else if (before.message !== message) setText("");
  }, [index, id, message]);
  return (
    <div className="ds:sr-only" aria-live="polite" data-distill-slides-live="">
      {text}
    </div>
  );
}
