import { useEffect, useRef, useState, type MouseEvent, type RefObject } from "react";

const HIDE_AFTER_MS = 3000;

/**
 * While presenting the controls show for 3 s after the pointer moves or taps, and stay while one of
 * them has keyboard focus. Otherwise they always show.
 *
 * A finger's tap on hidden controls only shows them: its click is hit-tested when they are back, so
 * `swallow` (for the controls' click capture) stops it. Keys click hidden controls as usual.
 */
export function useAutoHide(presenting: boolean, controls: RefObject<HTMLElement | null>) {
  const [shown, setShown] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // `shown` as of now, not as of the last render, and what it was when the pointer went down.
  const visible = useRef(true);
  const revealing = useRef(false);
  const [show] = useState(() => () => {
    visible.current = true;
    setShown(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      // A button focused by the mouse or a finger does not match, so it does not hold them.
      if (controls.current?.querySelector(":focus-visible")) return;
      visible.current = false;
      setShown(false);
    }, HIDE_AFTER_MS);
  });
  const [press] = useState(() => () => {
    revealing.current = !visible.current;
    show();
  });
  const [swallow] = useState(() => (event: MouseEvent) => {
    // `detail` is 0 for a click made with the keyboard.
    if (!revealing.current || event.detail === 0) return;
    revealing.current = false;
    event.preventDefault();
    event.stopPropagation();
  });
  useEffect(() => {
    if (!presenting) return;
    show();
    document.addEventListener("pointermove", show);
    document.addEventListener("pointerdown", press);
    return () => {
      document.removeEventListener("pointermove", show);
      document.removeEventListener("pointerdown", press);
      clearTimeout(timer.current);
      revealing.current = false;
    };
  }, [presenting, show, press]);
  return { hidden: presenting && !shown, show, swallow };
}
