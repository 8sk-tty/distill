// mode="slides": what outlives the slide on screen — the current index (part of the Renderer's state),
// presenting and the two panels (never part of it).
import { createContext, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useIsomorphicLayoutEffect } from "../layout/tier.ts";
import { clampSlide } from "../slides/plan/slide-index.ts";
import { holdDraft } from "../slides/ui/draft-guard.ts";
import { scopeOf } from "../slides/ui/focus-scope.ts";

export type SlidesPanel = "overview" | "notes";

export interface SlidesController {
  readonly presenting: boolean;
  readonly slide: number;
  readonly panels: Readonly<Record<SlidesPanel, boolean>>;
  /** The Renderer's root: keys count only while focus is inside it, and it is what goes fullscreen. */
  readonly rootRef: RefObject<HTMLElement | null>;
  /** Fullscreen where the browser has it; otherwise the fixed overlay the stage draws either way. */
  startPresenting(): Promise<void>;
  stopPresenting(): void;
  goToSlide(index: number): void;
  setPanel(panel: SlidesPanel, open: boolean): void;
  setSlideCount(count: number): void;
  /**
   * The host's `startPresenting` and `goToSlide`: an unsaved draft holds them like the deck's own
   * controls, which ask before they call the methods above.
   */
  readonly handle: Pick<SlidesController, "startPresenting" | "goToSlide">;
}

export interface SlidesControllerArgs {
  /** Whether moves and presenting can start: false unless mode="slides" is drawn for the screen. */
  enabled: boolean;
  /**
   * Whether the Renderer still shows slides on screen, also while the browser's print dialog has the print
   * tree drawn (`enabled` is false then). Presenting stops when this turns false.
   */
  onScreen: boolean;
  rootRef: RefObject<HTMLElement | null>;
  slide: number | undefined;
  setSlide(index: number): void;
  onPresentingChange?: ((presenting: boolean) => void) | undefined;
}

/** The index in the state as given: the deck clamps it to its own count. */
export function currentSlide(slide: number | undefined): number {
  return Number.isInteger(slide) && slide! >= 0 ? slide! : 0;
}

const CLOSED = { overview: false, notes: false };

export function useSlidesController(args: SlidesControllerArgs): SlidesController {
  const slide = currentSlide(args.slide);
  const latest = useRef(args);
  latest.current = args;
  // Whether a move has been passed on since this render: `latest.current.slide` is behind it then.
  const moved = useRef(false);
  moved.current = false;
  const count = useRef(0);
  const [presenting, setPresenting] = useState(false);
  const [panels, setPanels] = useState(CLOSED);
  const openPanels = useRef(panels);
  openPanels.current = panels;
  // Whether presenting, readable before React has rendered it.
  const active = useRef(false);
  // Whether the browser took the root fullscreen for the talk that is on.
  const fullscreen = useRef(false);
  const restore = useRef<HTMLElement | null>(null);

  const [{ methods, handle }] = useState(() => {
    const report = (next: boolean) => {
      active.current = next;
      setPresenting(next);
      latest.current.onPresentingChange?.(next);
    };
    const exitFullscreen = () => {
      const root = latest.current.rootRef.current;
      if (root && scopeOf(root).fullscreenElement === root) {
        void document.exitFullscreen?.()?.catch(() => {});
      }
    };
    const stopPresenting = () => {
      if (!active.current) return;
      exitFullscreen();
      // The browser tells of this exit later, maybe after the next start: it must not end that talk.
      fullscreen.current = false;
      report(false);
    };
    const clamped = (index: number) =>
      count.current > 0 ? clampSlide(index, count.current) : Math.max(0, index);
    const methods = {
      startPresenting(): Promise<void> {
        const { enabled, rootRef } = latest.current;
        const root = rootRef.current;
        if (!enabled || !root || active.current) return Promise.resolve();
        // Null there when what has the focus is outside the root's tree (a button of the host page).
        restore.current = (scopeOf(root).activeElement ??
          document.activeElement) as HTMLElement | null;
        // Asked for before anything else: the browser wants it inside the user's gesture.
        let request: Promise<void> | undefined;
        try {
          request = root.requestFullscreen?.();
        } catch {
          request = undefined;
        }
        report(true);
        return Promise.resolve(request).then(
          () => {
            if (!active.current) exitFullscreen();
          },
          () => {},
        );
      },
      stopPresenting,
      goToSlide(index: number) {
        if (!latest.current.enabled || !Number.isInteger(index)) return;
        const next = clamped(index);
        // Focus on something of the slide would leave with it: the stage keeps it. A move to the
        // slide already drawn takes nothing away (the deck follows a switch that way).
        const stage = latest.current.rootRef.current?.querySelector<HTMLElement>(
          "[data-distill-slide-box]",
        );
        const drawn = stage?.querySelector("[data-distill-slide]");
        if (stage && drawn?.getAttribute("data-distill-slide") !== `${next}`) {
          const focused = scopeOf(stage).activeElement;
          if (focused !== stage && stage.contains(focused)) stage.focus({ preventScroll: true });
        }
        // A move to where the state already is reports nothing, also when the state names no slide.
        // After a move in the same render, the state itself has to tell.
        if (!moved.current && next === currentSlide(latest.current.slide)) return;
        moved.current = true;
        latest.current.setSlide(next);
      },
      setPanel(panel: SlidesPanel, open: boolean) {
        setPanels((now) => (now[panel] === open ? now : { ...now, [panel]: open }));
      },
      setSlideCount(next: number) {
        count.current = next;
      },
    };
    const handle = {
      startPresenting(): Promise<void> {
        const { enabled, rootRef } = latest.current;
        if (enabled && !active.current && holdDraft(rootRef.current)) return Promise.resolve();
        return methods.startPresenting();
      },
      goToSlide(index: number) {
        const { enabled, rootRef, slide: shown } = latest.current;
        if (!enabled || !Number.isInteger(index)) return;
        // The slide already shown takes nothing away.
        if (clamped(index) !== clamped(currentSlide(shown)) && holdDraft(rootRef.current)) return;
        methods.goToSlide(index);
      },
    };
    return { methods, handle };
  });

  // The browser leaves fullscreen on Esc without a key event: an open panel closes first and
  // presenting goes on in the overlay, otherwise presenting ends.
  useEffect(() => {
    const onChange = () => {
      const root = latest.current.rootRef.current;
      const was = fullscreen.current;
      fullscreen.current = root !== null && scopeOf(root).fullscreenElement === root;
      if (!was || fullscreen.current || !active.current) return;
      if (openPanels.current.overview || openPanels.current.notes) setPanels(CLOSED);
      else methods.stopPresenting();
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [methods]);

  // Not `enabled`: Ctrl+P during a talk prints, and the talk goes on after the dialog.
  const onScreen = args.onScreen;
  useEffect(() => {
    if (!onScreen) methods.stopPresenting();
  }, [onScreen, methods]);
  useEffect(() => () => methods.stopPresenting(), [methods]);

  // Focus goes back to where it was before presenting.
  const wasPresenting = useRef(false);
  useIsomorphicLayoutEffect(() => {
    if (wasPresenting.current && !presenting) {
      const target = restore.current;
      if (target?.isConnected && target !== document.body) target.focus({ preventScroll: true });
    }
    wasPresenting.current = presenting;
  }, [presenting]);

  return useMemo(
    () => ({ ...methods, handle, presenting, panels, slide, rootRef: args.rootRef }),
    [methods, handle, presenting, panels, slide, args.rootRef],
  );
}

export const SlidesControllerContext = createContext<SlidesController | undefined>(undefined);
