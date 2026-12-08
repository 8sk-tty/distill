import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ATTR } from "../src/internal/contracts.ts";
import { attachPrintSnapshot, type PrintWindow } from "../src/print/fallback/controller.ts";
import { useBrowserPrintSnapshot } from "../src/print/fallback/index.ts";

/** A window with just the surface the controller uses: events, the <html> attribute and matchMedia("print"). */
function fakeWindow() {
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const mqlListeners = new Set<(event: { matches: boolean }) => void>();
  const html = new Set<string>();
  const win: PrintWindow = {
    addEventListener: (type, l) => void (listeners.get(type) ?? listeners.set(type, new Set()).get(type)!).add(l),
    removeEventListener: (type, l) => void listeners.get(type)?.delete(l),
    document: { documentElement: { hasAttribute: (name: string) => html.has(name) } },
    matchMedia: () => ({
      addEventListener: (_t: "change", l: (event: { matches: boolean }) => void) => void mqlListeners.add(l),
      removeEventListener: (_t: "change", l: (event: { matches: boolean }) => void) => void mqlListeners.delete(l),
    }),
  };
  return {
    win,
    fire: (type: string) => listeners.get(type)?.forEach((l) => l({ type })),
    mediaChange: (matches: boolean) => mqlListeners.forEach((l) => l({ matches })),
    count: () => [...listeners.values()].reduce((n, s) => n + s.size, 0) + mqlListeners.size,
    setMarker: (on: boolean) => void (on ? html.add(ATTR.printing) : html.delete(ATTR.printing)),
  };
}

function recorder() {
  const calls: boolean[] = [];
  const flushed: number[] = [];
  return {
    calls,
    flushed,
    set: (v: boolean) => void calls.push(v),
    // Records that every state change happens inside the synchronous flush.
    flush: (fn: () => void) => {
      flushed.push(calls.length);
      fn();
    },
  };
}

describe("attachPrintSnapshot (Ctrl+P fallback controller)", () => {
  test("true on beforeprint, false on afterprint, each change flushed synchronously", () => {
    const f = fakeWindow();
    const r = recorder();
    attachPrintSnapshot(f.win, r.set, r.flush);
    f.fire("beforeprint");
    expect(r.calls).toEqual([true]);
    f.fire("afterprint");
    expect(r.calls).toEqual([true, false]);
    // flush() wrapped both changes (it ran before each set call).
    expect(r.flushed).toEqual([0, 1]);
  });

  test("ignores beforeprint while html[data-distill-printing] is set (button print / target=print own the print)", () => {
    const f = fakeWindow();
    const r = recorder();
    attachPrintSnapshot(f.win, r.set, r.flush);
    f.setMarker(true);
    f.fire("beforeprint");
    expect(r.calls).toEqual([]);
    f.setMarker(false);
    f.fire("beforeprint");
    expect(r.calls).toEqual([true]);
  });

  test("afterprint always resets, even when the marker came up in between", () => {
    const f = fakeWindow();
    const r = recorder();
    attachPrintSnapshot(f.win, r.set, r.flush);
    f.fire("beforeprint");
    f.setMarker(true);
    f.fire("afterprint");
    expect(r.calls).toEqual([true, false]);
  });

  test("falls back to the print media query turning off when afterprint never arrives", () => {
    const f = fakeWindow();
    const r = recorder();
    attachPrintSnapshot(f.win, r.set, r.flush);
    f.mediaChange(false); // nothing to restore yet
    expect(r.calls).toEqual([]);
    f.fire("beforeprint");
    f.mediaChange(true); // the media query turning on is not a trigger
    expect(r.calls).toEqual([true]);
    f.mediaChange(false);
    expect(r.calls).toEqual([true, false]);
    f.mediaChange(false); // already restored: no second reset
    expect(r.calls).toEqual([true, false]);
  });

  test("cleanup removes every listener, so nothing fires after unmount", () => {
    const f = fakeWindow();
    const r = recorder();
    const detach = attachPrintSnapshot(f.win, r.set, r.flush);
    expect(f.count()).toBeGreaterThan(0);
    detach();
    expect(f.count()).toBe(0);
    f.fire("beforeprint");
    expect(r.calls).toEqual([]);
  });

  test("a window without matchMedia (or without a window) is fine", () => {
    const f = fakeWindow();
    const { matchMedia: _drop, ...bare } = f.win;
    const r = recorder();
    const detach = attachPrintSnapshot(bare as PrintWindow, r.set, r.flush);
    f.fire("beforeprint");
    detach();
    expect(attachPrintSnapshot(undefined, r.set, r.flush)()).toBeUndefined();
  });
});

describe("useBrowserPrintSnapshot", () => {
  test("is false on the server and does not touch window (SSR-safe)", () => {
    expect("window" in globalThis).toBe(false);
    function Probe() {
      return <span>{String(useBrowserPrintSnapshot())}</span>;
    }
    expect(renderToStaticMarkup(<Probe />)).toBe("<span>false</span>");
  });
});
