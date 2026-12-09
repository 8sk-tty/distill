// Print pipeline seams (T2.1): the renderer calls these (PrintSeams). The state machine is in
// `controller.ts`, the DOM parts in `env.ts`; this file is the React wrapper.
import { createElement, useCallback, useEffect, useMemo, useRef, useState, version } from "react";
import { createPortal } from "react-dom";
import type { UsePrintingMarker, UsePrintPipeline } from "../../internal/contracts.ts";
import { PrintController } from "./controller.ts";
import { createBrowserEnv } from "./env.ts";
import { acquirePrintingMarker } from "./marker.ts";
import { OFFSCREEN, OFFSCREEN_PAGE, PRINT_PORTAL_ATTR } from "./offscreen.ts";

// React 19 takes `inert` as a boolean; React 18 passes the attribute through only as a string.
const INERT = Number.parseInt(version, 10) >= 19 ? true : "";

/**
 * Button print: `print()` mounts the offscreen report / print copy as `portal` (the renderer places
 * it inside its provider tree, so it shares the screen tree's state and data store), waits for the
 * copy's own readiness, calls `window.print()` and tears everything down on `afterprint` or when
 * the user returns. Calling `print()` while a run is active returns the same promise.
 */
export const usePrintPipeline: UsePrintPipeline = ({ renderPrintTree }) => {
  const [mounted, setMounted] = useState(false);
  // The env asks the latest `renderPrintTree`: `null` means there is nothing to print (unreadable document).
  const renderRef = useRef(renderPrintTree);
  renderRef.current = renderPrintTree;
  const [controller] = useState(
    () =>
      new PrintController(
        createBrowserEnv(
          (on) => setMounted(on),
          () => {
            const tree = renderRef.current();
            return tree !== null && tree !== undefined && tree !== false;
          },
        ),
      ),
  );
  // Attach is a passive effect: a `print()` that arrives earlier (a layout-phase caller) is queued
  // by the controller and starts on attach.
  useEffect(() => controller.attach(), [controller]);
  const print = useCallback(() => controller.print(), [controller]);
  const containerRef = useCallback(
    (el: HTMLElement | null) => controller.setContainer(el),
    [controller],
  );

  const portal =
    mounted && typeof document !== "undefined"
      ? createPortal(
          createElement(
            "div",
            {
              ref: containerRef,
              [PRINT_PORTAL_ATTR]: "",
              inert: INERT,
              "aria-hidden": "true",
              style: OFFSCREEN,
            },
            createElement("div", { style: OFFSCREEN_PAGE }, renderPrintTree()),
          ),
          document.body,
        )
      : null;
  return useMemo(() => ({ print, portal }), [print, portal]);
};

/** Direct `target="print"` mount: `html[data-distill-printing]` stays set while `active`. */
export const usePrintingMarker: UsePrintingMarker = (active) => {
  useEffect(() => {
    if (!active) return;
    return acquirePrintingMarker(document.documentElement);
  }, [active]);
};
