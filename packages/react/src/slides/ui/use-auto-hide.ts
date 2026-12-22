import { useEffect, useRef, useState, type RefObject } from "react";

const HIDE_AFTER_MS = 3000;

/**
 * While presenting the controls show for 3 s after the pointer moves or taps, and stay while one of
 * them has keyboard focus. Otherwise they always show.
 */
export function useAutoHide(presenting: boolean, controls: RefObject<HTMLElement | null>) {
  const [shown, setShown] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [show] = useState(() => () => {
    setShown(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      // A button focused by the mouse or a finger does not match, so it does not hold them.
      if (!controls.current?.querySelector(":focus-visible")) setShown(false);
    }, HIDE_AFTER_MS);
  });
  useEffect(() => {
    if (!presenting) return;
    show();
    document.addEventListener("pointermove", show);
    document.addEventListener("pointerdown", show);
    return () => {
      document.removeEventListener("pointermove", show);
      document.removeEventListener("pointerdown", show);
      clearTimeout(timer.current);
    };
  }, [presenting, show]);
  return { hidden: presenting && !shown, show };
}
