// T2.2: Ctrl+P fallback. True between `beforeprint` and `afterprint`; the renderer then draws the print tree
// (target print, data purpose "snapshot") from the screen tree's own store, in the same turn.
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import type { UseBrowserPrintSnapshot } from "../../internal/contracts.ts";
import { armBrowserReturn } from "../pipeline/env.ts";
import { attachPrintSnapshot, type PrintWindow } from "./controller.ts";

export const useBrowserPrintSnapshot: UseBrowserPrintSnapshot = () => {
  const [active, setActive] = useState(false);
  useEffect(() => {
    // flushSync: the browser lays the page out right after the `beforeprint` listeners return,
    // so the snapshot must already be in the DOM then, not in a later task or microtask.
    const detach = attachPrintSnapshot(window as unknown as PrintWindow, setActive, flushSync, armBrowserReturn);
    return () => {
      detach();
      setActive(false);
    };
  }, []);
  return active;
};
