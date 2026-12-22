import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRenderContext } from "../../renderer/context.ts";
import { interpolate } from "../../i18n/index.ts";
import { useSlidesDeck } from "../context.ts";
import { slideTitle } from "../titles.ts";

/** Says where a move arrived, politely. Empty until the first move. */
export function LiveRegion({ index }: { index: number }): ReactNode {
  const { messages } = useRenderContext();
  const { plan, count, numbers } = useSlidesDeck();
  const title = slideTitle(plan.slides[index]!, numbers, messages);
  const [text, setText] = useState("");
  const shown = useRef(index);
  useEffect(() => {
    if (shown.current === index) return;
    shown.current = index;
    const values = { n: index + 1, total: count, title: title ?? "" };
    setText(interpolate(title ? messages.slideAnnouncement : messages.slideLabelUntitled, values));
  }, [index, count, title, messages]);
  return (
    <div className="ds:sr-only" aria-live="polite" data-distill-slides-live="">
      {text}
    </div>
  );
}
