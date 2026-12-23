import { useEffect, useRef } from "react";
import type { SlidesController } from "../../renderer/slides-controller.ts";
import { useSlidesDeck } from "../context.ts";
import { clampSlide } from "../plan/index.ts";
import { keyAction, keyContext } from "./keys.ts";

/**
 * Keys count while focus is inside the Renderer, and while it presents also when the focus has fallen
 * to the body (a click on the black, or a Safari click on a button). Listened on the document, so that
 * handlers inside the tree (an edit menu closing on Esc) have run first and can claim the key.
 */
export function useSlideKeys(
  controller: SlidesController | undefined,
  holdDraft: () => boolean,
): void {
  const { count } = useSlidesDeck();
  const latest = useRef({ controller, count });
  latest.current = { controller, count };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const { controller: now, count: total } = latest.current;
      const root = now?.rootRef.current;
      const path = event.composedPath();
      if (!now || !root) return;
      if (!path.includes(root) && !(now.presenting && path[0] === document.body)) return;
      const element = path[0] instanceof Element ? path[0] : null;
      const action = keyAction(event, keyContext(element));
      if (!action) return;
      const index = clampSlide(now.slide, total);
      // A move that stays where it is takes no form away.
      const move = (to: number) => {
        if (clampSlide(to, total) === index || !holdDraft()) now.goToSlide(to);
      };
      switch (action) {
        case "next":
          move(index + 1);
          break;
        case "prev":
          move(index - 1);
          break;
        case "first":
          move(0);
          break;
        case "last":
          move(total - 1);
          break;
        case "present":
          if (now.presenting) now.stopPresenting();
          else if (!holdDraft()) void now.startPresenting();
          break;
        case "overview":
          now.setPanel("overview", !now.panels.overview);
          break;
        case "notes":
          if (!now.panels.notes || !holdDraft()) now.setPanel("notes", !now.panels.notes);
          break;
        case "escape":
          if (now.panels.overview) now.setPanel("overview", false);
          else if (now.panels.notes) {
            if (!holdDraft()) now.setPanel("notes", false);
          } else if (now.presenting) now.stopPresenting();
          else return;
          break;
      }
      event.preventDefault();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [holdDraft]);
}
