import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ATTR } from "../src/internal/contracts.ts";
import { attachPrintSnapshot, type PrintWindow } from "../src/print/fallback/controller.ts";
import { armReturnFallback } from "../src/print/pipeline/return-gate.ts";
import { useBrowserPrintSnapshot } from "../src/print/fallback/index.ts";

/** A window with just the surface the controller uses: events, the <html> attribute, and a matchMedia("print") that the controller must NOT use (kept to prove it). */
function fakeWindow() {
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const mqlListeners = new Set<(event: { matches: boolean }) => void>();
  const html = new Set<string>();
  const win: PrintWindow & { matchMedia(query: string): { addEventListener(type: "change", l: (event: { matches: boolean }) => void): void; removeEventListener(type: "change", l: (event: { matches: boolean }) => void): void } } = {
    addEventListener: (type, l) => void (listeners.get(type) ?? listeners.set(type, new Set()).get(type)!).add(l),
    removeEventListener: (type, l) => void listeners.get(type)?.delete(l),
    document: { documentElement: { hasAttribute: (name: string) => html.has(name) } },
    matchMedia: () => ({
      addEventListener: (_t, l) => void mqlListeners.add(l),
      removeEventListener: (_t, l) => void mqlListeners.delete(l),
    }),
  };
  return {
    win,
    fire: (type: string) => listeners.get(type)?.forEach((l) => l({ type })),
    mediaChange: (matches: boolean) => mqlListeners.forEach((l) => l({ matches })),
    mediaListeners: () => mqlListeners.size,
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

  test("the print media query turning off (Chrome fires it right after beforeprint) does not restore; only afterprint does", () => {
    const f = fakeWindow();
    const r = recorder();
    attachPrintSnapshot(f.win, r.set, r.flush);
    expect(f.mediaListeners(), "the controller does not listen to the print media query at all").toBe(0);
    f.fire("beforeprint");
    f.mediaChange(false); // Chrome: matches=false ~50ms after beforeprint, while the dialog is still open
    f.mediaChange(true);
    f.mediaChange(false);
    expect(r.calls).toEqual([true]);
    f.fire("afterprint");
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

  test("no window (SSR) attaches nothing", () => {
    const r = recorder();
    const detach = attachPrintSnapshot(undefined, r.set, r.flush, () => {
      throw new Error("must not arm a return fallback without a window");
    });
    expect(detach()).toBeUndefined();
    expect(r.calls).toEqual([]);
  });

  test("a fake window: beforeprint attaches work, and detach() removes every listener (count back to 0)", () => {
    const f = fakeWindow();
    const r = recorder();
    const ret = returnGate(10);
    const detach = attachPrintSnapshot(f.win, r.set, r.flush, ret.arm);
    expect(f.count()).toBe(2); // beforeprint + afterprint
    f.fire("beforeprint");
    expect(ret.listening()).toBe(1);
    detach();
    expect(f.count()).toBe(0);
    expect(ret.listening(), "detach disposes the armed return fallback").toBe(0);
  });
});

/** The real `armReturnFallback` over a controllable "user is back" event, visibility, and a short grace. */
function returnGate(graceMs: number) {
  let visible = true;
  const handlers = new Set<() => void>();
  let armed = 0;
  return {
    arm: (cb: () => void) => {
      armed++;
      return armReturnFallback(cb, {
        graceMs,
        isVisible: () => visible,
        listen: (h) => {
          handlers.add(h);
          return () => void handlers.delete(h);
        },
      });
    },
    back: () => [...handlers].forEach((h) => h()),
    hide: () => (visible = false),
    show: () => (visible = true),
    listening: () => handlers.size,
    armed: () => armed,
  };
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("attachPrintSnapshot: the 'user is back' fallback for when afterprint never comes (iOS Safari / Android)", () => {
  function chromeOrderThenBack(f: ReturnType<typeof fakeWindow>) {
    f.fire("beforeprint");
    f.mediaChange(false); // Chrome: ~50ms after beforeprint, dialog still open
    f.mediaChange(true);
    f.mediaChange(false);
  }

  test("(a) Chrome order, then a return event inside the grace: still active", async () => {
    const f = fakeWindow();
    const r = recorder();
    const ret = returnGate(40);
    attachPrintSnapshot(f.win, r.set, r.flush, ret.arm);
    chromeOrderThenBack(f);
    ret.back(); // the dialog opening / first focus: dropped
    expect(r.calls).toEqual([true]);
    await wait(60);
    expect(r.calls, "the dropped in-grace event is not latched").toEqual([true]);
  });

  test("(b) no afterprint: a visible return event after the grace restores", async () => {
    const f = fakeWindow();
    const r = recorder();
    const ret = returnGate(10);
    attachPrintSnapshot(f.win, r.set, r.flush, ret.arm);
    chromeOrderThenBack(f);
    await wait(25);
    ret.back();
    expect(r.calls).toEqual([true, false]);
    expect(r.flushed, "the restore went through flush").toEqual([0, 1]);
    expect(ret.listening(), "firing disposes the fallback").toBe(0);
    // a later afterprint is a no-op (already restored)
    f.fire("afterprint");
    expect(r.calls).toEqual([true, false]);
  });

  test("(c) a return event while hidden, after the grace, does not restore", async () => {
    const f = fakeWindow();
    const r = recorder();
    const ret = returnGate(10);
    attachPrintSnapshot(f.win, r.set, r.flush, ret.arm);
    chromeOrderThenBack(f);
    await wait(25);
    ret.hide();
    ret.back();
    expect(r.calls).toEqual([true]);
    ret.show();
    ret.back();
    expect(r.calls, "once visible again it does").toEqual([true, false]);
  });

  test("(d) afterprint restores at once and disposes the fallback: a later return event changes nothing", async () => {
    const f = fakeWindow();
    const r = recorder();
    const ret = returnGate(10);
    attachPrintSnapshot(f.win, r.set, r.flush, ret.arm);
    f.fire("beforeprint");
    expect(ret.listening()).toBe(1);
    f.fire("afterprint");
    expect(r.calls).toEqual([true, false]);
    expect(ret.listening(), "afterprint disposes the fallback").toBe(0);
    await wait(25);
    ret.back();
    expect(r.calls, "no double change").toEqual([true, false]);
  });

  test("a new beforeprint re-arms: the old fallback is disposed, only one is live", async () => {
    const f = fakeWindow();
    const r = recorder();
    const ret = returnGate(10);
    attachPrintSnapshot(f.win, r.set, r.flush, ret.arm);
    f.fire("beforeprint");
    f.fire("beforeprint"); // a second Ctrl+P before any afterprint
    expect(ret.armed()).toBe(2);
    expect(ret.listening(), "the first one was disposed").toBe(1);
    await wait(25);
    ret.back();
    expect(r.calls).toEqual([true, false]);
  });

  test("a beforeprint ignored because the button print owns the page arms nothing", () => {
    const f = fakeWindow();
    const r = recorder();
    const ret = returnGate(10);
    attachPrintSnapshot(f.win, r.set, r.flush, ret.arm);
    f.setMarker(true);
    f.fire("beforeprint");
    expect(ret.armed()).toBe(0);
    expect(r.calls).toEqual([]);
  });

  test("the print media query still does not restore, with the fallback armed", () => {
    const f = fakeWindow();
    const r = recorder();
    const ret = returnGate(10);
    attachPrintSnapshot(f.win, r.set, r.flush, ret.arm);
    chromeOrderThenBack(f);
    expect(f.mediaListeners()).toBe(0);
    expect(r.calls).toEqual([true]);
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
