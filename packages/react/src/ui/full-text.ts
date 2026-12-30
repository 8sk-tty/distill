// A touch or pen press on a text cut with "…" in a table or a table card opens a small box with the whole
// of it (design v1/m8.md 3.10). On paper the text wraps instead, and a mouse has the `title`.
//
// One set of listeners per renderer root, none per cell, and one box at a time. The box is built by hand:
// it is plain text, hidden from screen readers (they read the whole cell already), it takes no focus, and
// it is in the top layer (`popover`), so no scroll region clips it. It is the root's last child, where it
// has the root's tokens, direction and styles, in a shadow root too.

import { useEffect, type RefObject } from "react";

import { composingKey } from "../internal/composing.ts";
import { CONTROLS } from "./activation.ts";

/** Space between the text and the box, and between the box and the viewport's edge, in px. */
const GAP = 4;
const MARGIN = 8;
/** A press that moved farther than this is a drag, not a press. */
const SLOP = 10;

const BOX_CLASS =
  "ds:fixed ds:z-50 ds:m-0 ds:box-border ds:w-max ds:overflow-auto ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:p-2 ds:text-sm ds:font-normal ds:text-start ds:text-(color:--ds-card-fg) ds:wrap-anywhere";

/** The parts of a table block that have texts to cut. */
const SCOPE =
  "[data-distill-table], [data-distill-card], [data-distill-total-card], [data-distill-group-heading]";

interface Area {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Where a box of `size` goes: under `anchor`, or above it when there is no room, from the anchor's start
 * edge, and inside `view` in any case.
 */
export function placeBox(
  anchor: { left: number; right: number; top: number; bottom: number },
  size: { width: number; height: number },
  view: Area,
  dir: "ltr" | "rtl",
): { left: number; top: number } {
  const within = (value: number, start: number, room: number) =>
    Math.max(start + MARGIN, Math.min(value, start + room - MARGIN));
  let top = anchor.bottom + GAP;
  if (top + size.height > view.top + view.height - MARGIN) top = anchor.top - GAP - size.height;
  return {
    left: within(
      dir === "rtl" ? anchor.right - size.width : anchor.left,
      view.left,
      view.width - size.width,
    ),
    top: within(top, view.top, view.height - size.height),
  };
}

const isCut = (el: Element) =>
  el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === "ellipsis";

/** The cut text a press on `target` is about: the target or one around it, else one in its cell. */
function cutText(target: Element, scope: Element): HTMLElement | null {
  for (let el: Element | null = target; el && scope.contains(el); el = el.parentElement)
    if (isCut(el)) return el as HTMLElement;
  // a cell with its text in a span (group heading, detail toggle)
  for (const el of target.closest("td, th")?.querySelectorAll<HTMLElement>("*") ?? [])
    if (!el.closest(CONTROLS) && isCut(el)) return el;
  return null;
}

/** Whether `node` holds `inner`, through shadow roots. */
function holds(node: EventTarget | null, inner: Node): boolean {
  for (let n: Node | null = inner; n; n = n.parentNode ?? (n as ShadowRoot).host ?? null)
    if (n === node) return true;
  return false;
}

/** Puts the box up for `anchor`. Returns what takes it down again. */
function openBox(root: HTMLElement, anchor: HTMLElement, close: () => void) {
  const document = root.ownerDocument;
  const view = document.defaultView!;
  const text = anchor.textContent ?? "";
  const box = document.createElement("div");
  box.className = BOX_CLASS;
  box.setAttribute("data-distill-full-text", "");
  box.setAttribute("aria-hidden", "true");
  box.setAttribute("popover", "manual");
  const words = box.appendChild(document.createElement("bdi"));
  const own = anchor.childNodes.length === 1 ? anchor.querySelector(":scope > bdi[dir]") : null;
  words.dir = own?.getAttribute("dir") ?? "auto";
  words.textContent = text;
  // What is visible: less than the layout viewport (`vh`) on a zoomed page or under a phone's toolbars.
  const viewport = view.visualViewport;
  const visible: Area = viewport
    ? {
        left: viewport.offsetLeft,
        top: viewport.offsetTop,
        width: viewport.width,
        height: viewport.height,
      }
    : {
        left: 0,
        top: 0,
        width: document.documentElement.clientWidth,
        height: document.documentElement.clientHeight,
      };
  box.style.maxWidth = `min(20rem, ${visible.width - 2 * MARGIN}px)`;
  box.style.maxHeight = `${visible.height - 2 * MARGIN}px`;
  box.style.inset = "auto";
  box.style.left = box.style.top = "0px";
  root.appendChild(box);
  box.showPopover?.();

  const rect = anchor.getBoundingClientRect();
  // Without the top layer (no `popover`) a container around the box can be what `fixed` counts from (the
  // screen root's `container-type` in some browsers): where 0, 0 really is.
  const origin = box.getBoundingClientRect();
  const at = placeBox(
    rect,
    { width: box.offsetWidth, height: box.offsetHeight },
    visible,
    getComputedStyle(root).direction === "rtl" ? "rtl" : "ltr",
  );
  box.style.left = `${at.left - origin.left}px`;
  box.style.top = `${at.top - origin.top}px`;

  const listening = new AbortController();
  const options = { capture: true, signal: listening.signal } as const;
  // Events from inside a shadow root look like the host's from outside it, and its scrolls do not
  // leave it: listen on the anchor's root and on each one around it.
  let inside: Node[] = [box, anchor.closest("td, th") ?? anchor];
  for (let node = anchor.getRootNode(); ;) {
    const here = inside;
    node.addEventListener(
      "pointerdown",
      (e) => {
        if (!e.composedPath().some((n) => here.includes(n as Node))) close();
      },
      options,
    );
    node.addEventListener(
      "scroll",
      (e) => {
        if (holds(e.target, anchor)) close();
      },
      options,
    );
    const host = (node as ShadowRoot).host;
    if (!host) break;
    inside = [host];
    node = host.getRootNode();
  }
  view.addEventListener(
    "keydown",
    (e) => {
      // A prevented key is taken: an open claim detail listens here too, and one Esc closes one thing.
      if (e.key !== "Escape" || composingKey(e) || e.defaultPrevented) return;
      // the box's own Esc: not the host's dialog, not the slide show's
      e.preventDefault();
      e.stopPropagation();
      close();
    },
    options,
  );
  view.addEventListener("resize", close, options);
  view.addEventListener("beforeprint", close, options);

  // The row is gone or hidden, the text is another, or the layout moved it. Looked at once a frame: what
  // moves it can be outside the root (a banner, a loaded image, a sidebar) and tells nothing inside it.
  let frame = view.requestAnimationFrame(function check() {
    const now = anchor.getBoundingClientRect();
    if (
      !anchor.isConnected ||
      anchor.textContent !== text ||
      anchor.getClientRects().length === 0 ||
      now.left !== rect.left ||
      now.top !== rect.top
    )
      close();
    else frame = view.requestAnimationFrame(check);
  });

  return {
    anchor,
    box,
    remove() {
      view.cancelAnimationFrame(frame);
      listening.abort();
      box.remove();
    },
  };
}

function listen(root: HTMLElement): () => void {
  let open: ReturnType<typeof openBox> | null = null;
  let press: { type: string; x: number; y: number } | null = null;
  const close = () => {
    open?.remove();
    open = null;
  };
  const down = (e: PointerEvent) => {
    press = { type: e.pointerType, x: e.clientX, y: e.clientY };
  };
  const click = (e: MouseEvent) => {
    const from = press;
    press = null;
    if (!from || (from.type !== "touch" && from.type !== "pen") || e.defaultPrevented) return;
    if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > SLOP) return;
    if (root.getAttribute("data-distill-target") !== "screen") return;
    if (root.getAttribute("data-distill-mode") === "slides") return;
    const target = e.composedPath()[0] as Element;
    if (open?.box.contains(target)) return;
    // What answers a press keeps its own action: links, buttons, and rows and cards of `onBlockClick` (tab
    // stops). `tabindex="-1"` is what a container gets to take the focus after a retry or a jump.
    const own = target.closest(
      `:is(${CONTROLS}, [tabindex]:not([tabindex="-1"])):not([data-distill-table-scroller])`,
    );
    const scope = target.closest(SCOPE);
    if ((own && own !== root && root.contains(own)) || !scope || !root.contains(scope)) return;
    const anchor = cutText(target, scope);
    const again = anchor !== null && anchor === open?.anchor;
    close();
    if (anchor && !again) open = openBox(root, anchor, close);
  };
  root.addEventListener("pointerdown", down, true);
  root.addEventListener("click", click);
  return () => {
    close();
    root.removeEventListener("pointerdown", down, true);
    root.removeEventListener("click", click);
  };
}

const roots = new WeakMap<HTMLElement, { users: number; stop: () => void }>();

/** Makes the cut texts of the renderer around `ref` readable by a touch or pen press. */
export function useFullText(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = ref.current?.closest<HTMLElement>("[data-distill-root]");
    if (!root) return;
    const entry = roots.get(root) ?? { users: 0, stop: listen(root) };
    entry.users += 1;
    roots.set(root, entry);
    return () => {
      entry.users -= 1;
      if (entry.users > 0) return;
      entry.stop();
      roots.delete(root);
    };
  }, [ref]);
}
