import { useEffect, useRef } from "react";
import type { SlidesController } from "../../renderer/slides-controller.ts";
import { useSlidesDeck } from "../context.ts";
import { clampSlide } from "../plan/index.ts";
import { keyAction } from "./keys.ts";

const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const INTERACTIVE = 'button, a[href], summary, [role="button"], [role="menuitem"], [role="radio"]';

/**
 * Keys count while focus is inside the Renderer. Listened on the document, so that handlers inside
 * the tree (an edit menu closing on Esc) have run first and can claim the key.
 */
export function useSlideKeys(controller: SlidesController | undefined): void {
  const { count } = useSlidesDeck();
  const latest = useRef({ controller, count });
  latest.current = { controller, count };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const { controller: now, count: total } = latest.current;
      const root = now?.rootRef.current;
      const path = event.composedPath();
      if (!now || !root || !path.includes(root)) return;
      const element = path[0] instanceof Element ? path[0] : null;
      const action = keyAction(event, {
        editable: element?.closest(EDITABLE) != null,
        interactive: element?.closest(INTERACTIVE) != null,
      });
      if (!action) return;
      const index = clampSlide(now.slide, total);
      switch (action) {
        case "next":
          now.goToSlide(index + 1);
          break;
        case "prev":
          now.goToSlide(index - 1);
          break;
        case "first":
          now.goToSlide(0);
          break;
        case "last":
          now.goToSlide(total - 1);
          break;
        case "present":
          if (now.presenting) now.stopPresenting();
          else void now.startPresenting();
          break;
        case "overview":
          now.setPanel("overview", !now.panels.overview);
          break;
        case "notes":
          now.setPanel("notes", !now.panels.notes);
          break;
        case "escape":
          if (now.panels.overview) now.setPanel("overview", false);
          else if (now.panels.notes) now.setPanel("notes", false);
          else if (now.presenting) now.stopPresenting();
          else return;
          break;
      }
      event.preventDefault();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
}
