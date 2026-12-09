import { describe, expect, test } from "bun:test";
import {
  PrintController,
  type PrintEnv,
  type PrintTimings,
} from "../src/print/pipeline/controller.ts";
import { acquirePrintingMarker, type MarkerTarget } from "../src/print/pipeline/marker.ts";
import { waitForSettledCopy, type CopyProbe } from "../src/print/pipeline/ready-wait.ts";
import { armReturnFallback } from "../src/print/pipeline/return-gate.ts";

// A fake environment: every effect the controller has is recorded, every wait is released by hand.
function setup(timings?: Partial<PrintTimings>) {
  const log: string[] = [];
  const afterprint = new Set<() => void>();
  const returned = new Set<() => void>();
  let markerHeld = 0;
  let mountedNow = false;
  let readyResolve: (() => void) | undefined;
  let readyReleased = false;
  let printThrows = false;
  let renderable = true;
  let readyResult = true;
  const container = {} as HTMLElement;
  const env: PrintEnv = {
    canPrint: () => renderable,
    setMounted: (on) => {
      mountedNow = on;
      log.push(`mounted:${on}`);
    },
    acquireMarker: () => {
      markerHeld++;
      log.push("marker:on");
      let released = false;
      return () => {
        if (released) return;
        released = true;
        markerHeld--;
        log.push("marker:off");
      };
    },
    waitReady: () =>
      new Promise<boolean>((resolve) =>
        readyReleased ? resolve(readyResult) : (readyResolve = () => resolve(readyResult)),
      ),
    print: () => {
      log.push("print");
      if (printThrows) throw new Error("print failed");
    },
    onAfterPrint: (cb) => {
      afterprint.add(cb);
      return () => afterprint.delete(cb);
    },
    onReturn: (cb) => {
      returned.add(cb);
      return () => returned.delete(cb);
    },
  };
  const controller = new PrintController(env, {
    containerWaitMs: 30,
    lastResortMs: 60,
    ...timings,
  });
  return {
    controller,
    log,
    container,
    fireAfterPrint: () => [...afterprint].forEach((cb) => cb()),
    fireReturn: () => [...returned].forEach((cb) => cb()),
    listeners: () => afterprint.size + returned.size,
    releaseReady: () => {
      readyReleased = true;
      readyResolve?.();
    },
    markerHeld: () => markerHeld,
    mounted: () => mountedNow,
    failPrint: () => (printThrows = true),
    setRenderable: (on: boolean) => (renderable = on),
    setReadyResult: (ok: boolean) => (readyResult = ok),
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("PrintController state machine", () => {
  test("idle → mount + marker → wait ready → print → afterprint cleans up", async () => {
    const t = setup();
    t.controller.attach();
    const done = t.controller.print();
    expect(t.log).toEqual(["marker:on", "mounted:true"]);
    expect(t.controller.running).toBe(true);
    t.controller.setContainer(t.container);
    await tick();
    // ready not reached yet: no print call
    expect(t.log).not.toContain("print");
    t.releaseReady();
    await tick();
    expect(t.log).toEqual(["marker:on", "mounted:true", "print"]);
    expect(t.markerHeld()).toBe(1);
    t.fireAfterPrint();
    await done;
    expect(t.log).toEqual(["marker:on", "mounted:true", "print", "mounted:false", "marker:off"]);
    expect(t.controller.running).toBe(false);
    expect(t.listeners()).toBe(0);
  });

  test("the marker is on before window.print()", async () => {
    const t = setup();
    t.controller.attach();
    const done = t.controller.print();
    t.controller.setContainer(t.container);
    t.releaseReady();
    await tick();
    expect(t.log.indexOf("marker:on")).toBeLessThan(t.log.indexOf("print"));
    t.fireAfterPrint();
    await done;
  });

  test("a second call while running returns the same promise and prints once", async () => {
    const t = setup();
    t.controller.attach();
    const a = t.controller.print();
    const b = t.controller.print();
    expect(b).toBe(a);
    t.controller.setContainer(t.container);
    t.releaseReady();
    await tick();
    t.fireAfterPrint();
    await a;
    expect(t.log.filter((l) => l === "print")).toHaveLength(1);
    expect(t.log.filter((l) => l === "marker:on")).toHaveLength(1);
  });

  test("can print again after a finished run", async () => {
    const t = setup();
    t.controller.attach();
    for (let i = 0; i < 2; i++) {
      const done = t.controller.print();
      t.controller.setContainer(t.container);
      t.releaseReady();
      await tick();
      t.fireAfterPrint();
      await done;
    }
    expect(t.log.filter((l) => l === "print")).toHaveLength(2);
    expect(t.markerHeld()).toBe(0);
  });

  test("a return (focus / visible) cleans up when afterprint never comes", async () => {
    const t = setup();
    t.controller.attach();
    const done = t.controller.print();
    t.controller.setContainer(t.container);
    t.releaseReady();
    await tick();
    t.fireReturn();
    await done;
    expect(t.mounted()).toBe(false);
    expect(t.markerHeld()).toBe(0);
    expect(t.listeners()).toBe(0);
  });

  test("the return fallback is armed only after window.print() returned", async () => {
    const t = setup();
    t.controller.attach();
    const done = t.controller.print();
    t.controller.setContainer(t.container);
    await tick();
    // still preparing: a focus event must not cancel the run
    t.fireReturn();
    expect(t.controller.running).toBe(true);
    t.releaseReady();
    await tick();
    t.fireAfterPrint();
    await done;
  });

  test("window.print() throwing cleans up and rejects nothing", async () => {
    const t = setup();
    t.failPrint();
    t.controller.attach();
    const done = t.controller.print();
    t.controller.setContainer(t.container);
    t.releaseReady();
    await done;
    expect(t.mounted()).toBe(false);
    expect(t.markerHeld()).toBe(0);
    expect(t.listeners()).toBe(0);
  });

  test("detach (unmount) during preparing cancels: no print, mount and marker released", async () => {
    const t = setup();
    const detach = t.controller.attach();
    const done = t.controller.print();
    t.controller.setContainer(t.container);
    detach();
    await done;
    t.releaseReady();
    await tick();
    expect(t.log).not.toContain("print");
    expect(t.markerHeld()).toBe(0);
    expect(t.mounted()).toBe(false);
  });

  test("detach (unmount) while the dialog is open removes listeners and the marker", async () => {
    const t = setup();
    const detach = t.controller.attach();
    const done = t.controller.print();
    t.controller.setContainer(t.container);
    t.releaseReady();
    await tick();
    expect(t.listeners()).toBeGreaterThan(0);
    detach();
    await done;
    expect(t.listeners()).toBe(0);
    expect(t.markerHeld()).toBe(0);
  });

  test("print() after detach resolves without doing anything", async () => {
    const t = setup();
    const detach = t.controller.attach();
    detach();
    await t.controller.print();
    expect(t.log).toEqual([]);
  });

  test("StrictMode: attach → detach → attach leaves the controller usable", async () => {
    const t = setup();
    const first = t.controller.attach();
    first();
    t.controller.attach();
    const done = t.controller.print();
    t.controller.setContainer(t.container);
    t.releaseReady();
    await tick();
    t.fireAfterPrint();
    await done;
    expect(t.log).toContain("print");
  });
});

// Invariant of the next three groups: window.print() never runs with the marker set unless a print
// copy exists in the attached container (the print CSS hides the whole body). After each of these
// ends: marker cleared, mount released, and the next print() works.
describe("runs that must end without printing", () => {
  async function nextRunPrints(t: ReturnType<typeof setup>) {
    t.setRenderable(true);
    t.setReadyResult(true);
    t.releaseReady();
    const done = t.controller.print();
    t.controller.setContainer(t.container);
    await tick();
    expect(t.log.filter((l) => l === "print")).toHaveLength(1);
    t.fireAfterPrint();
    await done;
  }

  test("an unreadable document (no print tree) resolves at once: no marker, no mount, no dialog", async () => {
    const t = setup();
    t.controller.attach();
    t.setRenderable(false);
    await t.controller.print();
    expect(t.log).toEqual([]);
    expect(t.controller.running).toBe(false);
    await nextRunPrints(t);
  });

  test("the portal container never appears: the run ends after the wait, without printing", async () => {
    const t = setup({ containerWaitMs: 20 });
    t.controller.attach();
    const done = t.controller.print();
    expect(t.controller.running).toBe(true);
    await done;
    expect(t.log).toEqual(["marker:on", "mounted:true", "mounted:false", "marker:off"]);
    expect(t.markerHeld()).toBe(0);
    expect(t.controller.running).toBe(false);
    await nextRunPrints(t);
  });

  test("the container holds no print copy (waitReady says no): no dialog, cleaned up", async () => {
    const t = setup();
    t.controller.attach();
    t.setReadyResult(false);
    const done = t.controller.print();
    t.controller.setContainer(t.container);
    t.releaseReady();
    await done;
    expect(t.log).not.toContain("print");
    expect(t.markerHeld()).toBe(0);
    expect(t.mounted()).toBe(false);
    expect(t.listeners()).toBe(0);
    await nextRunPrints(t);
  });
});

describe("a run that would never end", () => {
  test("a last-resort cap ends it when neither afterprint nor a return arrives (no-op print())", async () => {
    const t = setup({ lastResortMs: 40 });
    t.controller.attach();
    const done = t.controller.print();
    t.controller.setContainer(t.container);
    t.releaseReady();
    await tick();
    // print() returned, but that alone does not end the run (Safari / iOS return before the dialog closes)
    expect(t.log).toContain("print");
    expect(t.controller.running).toBe(true);
    await done;
    expect(t.controller.running).toBe(false);
    expect(t.markerHeld()).toBe(0);
    expect(t.mounted()).toBe(false);
    expect(t.listeners()).toBe(0);
  });
});

describe("the portal unmounts during a run", () => {
  test("while waiting for readiness: no print afterwards, marker cleared", async () => {
    const t = setup();
    t.controller.attach();
    const done = t.controller.print();
    t.controller.setContainer(t.container);
    await tick();
    t.controller.setContainer(null);
    await done;
    t.releaseReady(); // the readiness wait ends much later (its cap is 60 s in the browser)
    await tick();
    expect(t.log).not.toContain("print");
    expect(t.markerHeld()).toBe(0);
    expect(t.mounted()).toBe(false);
  });

  test("while the dialog is open: finishes like afterprint", async () => {
    const t = setup();
    t.controller.attach();
    const done = t.controller.print();
    t.controller.setContainer(t.container);
    t.releaseReady();
    await tick();
    t.controller.setContainer(null);
    await done;
    expect(t.markerHeld()).toBe(0);
    expect(t.listeners()).toBe(0);
  });

  test("a ref cycle (null then the element again, as StrictMode does) does not end the run", async () => {
    const t = setup();
    t.controller.attach();
    const done = t.controller.print();
    t.controller.setContainer(t.container);
    t.controller.setContainer(null);
    t.controller.setContainer(t.container);
    await tick();
    expect(t.controller.running).toBe(true);
    t.releaseReady();
    await tick();
    expect(t.log).toContain("print");
    t.fireAfterPrint();
    await done;
  });

  test("with no run, clearing the container does nothing", async () => {
    const t = setup();
    t.controller.attach();
    t.controller.setContainer(t.container);
    t.controller.setContainer(null);
    await tick();
    expect(t.log).toEqual([]);
  });
});

describe("print() before attach()", () => {
  test("is queued and starts on attach; the promise resolves with the run", async () => {
    const t = setup();
    const early = t.controller.print();
    expect(t.log).toEqual([]);
    expect(t.controller.print()).toBe(early);
    t.controller.attach();
    expect(t.log).toEqual(["marker:on", "mounted:true"]);
    t.controller.setContainer(t.container);
    t.releaseReady();
    await tick();
    expect(t.log).toContain("print");
    t.fireAfterPrint();
    await early;
    expect(t.markerHeld()).toBe(0);
  });

  test("an early call on an unreadable document resolves once attached, without a run", async () => {
    const t = setup();
    t.setRenderable(false);
    const early = t.controller.print();
    t.controller.attach();
    await early;
    expect(t.log).toEqual([]);
  });
});

// React StrictMode (dev) runs effects as mount → simulated unmount → mount, all synchronously.
// With a layout-phase caller the order is: print() (early), attach, detach, print(), attach.
describe("StrictMode: an early print() survives the simulated unmount", () => {
  test("print → attach → detach → print → attach: exactly one window.print(), both promises settle with that run", async () => {
    const t = setup();
    const first = t.controller.print(); // layout-phase call, before the passive attach
    const detach = t.controller.attach();
    detach(); // simulated unmount
    const second = t.controller.print(); // the re-run layout effect
    t.controller.attach(); // the re-run passive effect
    t.controller.setContainer(t.container);
    t.releaseReady();
    await tick();
    expect(t.log.filter((l) => l === "print")).toHaveLength(1);
    expect(t.log.filter((l) => l === "marker:on")).toHaveLength(1);
    expect(t.controller.running).toBe(true);
    t.fireAfterPrint();
    await Promise.all([first, second]);
    expect(t.markerHeld()).toBe(0);
    expect(t.mounted()).toBe(false);
  });

  test("detach with no re-attach still cleans up: no print, marker released, promise resolved", async () => {
    const t = setup();
    const detach = t.controller.attach();
    const done = t.controller.print();
    t.controller.setContainer(t.container);
    detach();
    await done;
    expect(t.controller.running).toBe(false);
    expect(t.markerHeld()).toBe(0);
    expect(t.mounted()).toBe(false);
    t.releaseReady();
    await tick();
    expect(t.log).not.toContain("print");
    // and the unmounted controller stays inert
    await t.controller.print();
    expect(t.log.filter((l) => l === "marker:on")).toHaveLength(1);
  });

  test("detach after window.print() was called finishes at once (no deferral)", async () => {
    const t = setup();
    const detach = t.controller.attach();
    const done = t.controller.print();
    t.controller.setContainer(t.container);
    t.releaseReady();
    await tick();
    expect(t.log).toContain("print");
    detach();
    expect(t.controller.running).toBe(false);
    expect(t.markerHeld()).toBe(0);
    await done;
  });
});

describe("waitForSettledCopy (readiness re-checked before printing, one overall cap)", () => {
  // A scripted probe: time only moves when the test says so.
  function fakeProbe() {
    const s = {
      copy: true,
      ready: false,
      now: 0,
      waits: [] as number[],
      settles: 0,
      onSettle: () => {},
    };
    let wake: (() => void) | undefined;
    const probe: CopyProbe = {
      hasCopy: () => s.copy,
      isReady: () => s.ready,
      now: () => s.now,
      waitChange: (ms) => {
        s.waits.push(ms);
        return new Promise<void>((resolve) => (wake = resolve));
      },
      settle: async () => {
        s.settles++;
        s.onSettle();
      },
    };
    return {
      s,
      probe,
      change: () => wake?.(),
      /** The last wait ran out of time. */
      timeout: () => {
        s.now += s.waits.at(-1) ?? 0;
        wake?.();
      },
    };
  }
  const signal = () => new AbortController().signal;

  test("ready → fonts / frames → true", async () => {
    const f = fakeProbe();
    f.s.ready = true;
    expect(await waitForSettledCopy(f.probe, signal(), 60_000)).toBe(true);
    expect(f.s.settles).toBe(1);
  });

  test("waits for the ready attribute to turn true", async () => {
    const f = fakeProbe();
    const result = waitForSettledCopy(f.probe, signal(), 60_000);
    await tick();
    expect(f.s.waits).toEqual([60_000]);
    f.s.ready = true;
    f.change();
    expect(await result).toBe(true);
  });

  test("ready flipping back to false during the frames is waited for again", async () => {
    const f = fakeProbe();
    f.s.ready = true;
    f.s.onSettle = () => {
      f.s.onSettle = () => {};
      f.s.ready = false; // the copy started loading something while fonts / frames passed
    };
    const result = waitForSettledCopy(f.probe, signal(), 60_000);
    await tick();
    expect(f.s.settles).toBe(1);
    expect(f.s.waits).toHaveLength(1); // not printed yet: waiting again
    f.s.ready = true;
    f.change();
    expect(await result).toBe(true);
    expect(f.s.settles).toBe(2);
  });

  test("the re-wait shares the same cap: it gets the time that is left, not a fresh 60 s", async () => {
    const f = fakeProbe();
    const result = waitForSettledCopy(f.probe, signal(), 60_000);
    await tick();
    f.s.now = 40_000;
    f.s.ready = true;
    f.s.onSettle = () => {
      f.s.onSettle = () => {};
      f.s.ready = false;
    };
    f.change();
    await tick();
    expect(f.s.waits).toEqual([60_000, 20_000]);
    f.timeout();
    // the cap is spent and the copy exists: print anyway (as before), after one more settle
    expect(await result).toBe(true);
  });

  test("never ready: the cap ends the wait and the copy is printed as it is", async () => {
    const f = fakeProbe();
    const result = waitForSettledCopy(f.probe, signal(), 60_000);
    await tick();
    f.timeout();
    expect(await result).toBe(true);
    expect(f.s.waits).toEqual([60_000]);
  });

  test("no copy in the container → false (do not print)", async () => {
    const f = fakeProbe();
    f.s.copy = false;
    expect(await waitForSettledCopy(f.probe, signal(), 60_000)).toBe(false);
    expect(f.s.settles).toBe(0);
  });

  test("the copy disappearing during the frames → false", async () => {
    const f = fakeProbe();
    f.s.ready = true;
    f.s.onSettle = () => {
      f.s.copy = false;
    };
    expect(await waitForSettledCopy(f.probe, signal(), 60_000)).toBe(false);
  });

  test("an abort → false", async () => {
    const f = fakeProbe();
    const abort = new AbortController();
    const result = waitForSettledCopy(f.probe, abort.signal, 60_000);
    await tick();
    abort.abort();
    f.change();
    expect(await result).toBe(false);
  });
});

describe("armReturnFallback (the user is back: focus / page visible)", () => {
  function gate(graceMs: number) {
    let visible = true;
    let handler: (() => void) | undefined;
    let unlistened = false;
    let calls = 0;
    const dispose = armReturnFallback(() => calls++, {
      graceMs,
      isVisible: () => visible,
      listen: (h) => {
        handler = h;
        return () => (unlistened = true);
      },
    });
    return {
      dispose,
      event: () => handler?.(),
      hide: () => (visible = false),
      show: () => (visible = true),
      calls: () => calls,
      unlistened: () => unlistened,
    };
  }
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  test("an event after the grace period counts at once", async () => {
    const g = gate(10);
    await wait(25);
    g.event();
    expect(g.calls()).toBe(1);
    g.dispose();
  });

  // Browsers whose print() returns before the dialog closes (Safari, iOS, Android) fire focus /
  // visibility right after it: ending the run then would pull the copy out from under an open dialog.
  test("an event inside the grace period is dropped: it does not fire when the grace ends", async () => {
    const g = gate(20);
    g.event();
    expect(g.calls()).toBe(0);
    await wait(40);
    expect(g.calls()).toBe(0);
    g.dispose();
  });

  test("after a dropped in-grace event, a later visible event still ends the run", async () => {
    const g = gate(20);
    g.event();
    await wait(40);
    expect(g.calls()).toBe(0);
    g.event();
    expect(g.calls()).toBe(1);
    g.dispose();
  });

  test("an event while hidden is ignored", async () => {
    const g = gate(10);
    g.hide();
    g.event();
    await wait(25);
    g.event();
    expect(g.calls()).toBe(0);
    g.dispose();
  });

  test("no event, no call; dispose clears the timer and the listener", async () => {
    const g = gate(10);
    g.dispose();
    await wait(25);
    expect(g.calls()).toBe(0);
    expect(g.unlistened()).toBe(true);
  });

  test("dispose before the grace ends: nothing fires afterwards", async () => {
    const g = gate(20);
    g.event();
    g.dispose();
    await wait(40);
    expect(g.calls()).toBe(0);
  });
});

describe("printing marker (ref-counted)", () => {
  function fakeRoot(): MarkerTarget & { has(): boolean } {
    const attrs = new Set<string>();
    return {
      setAttribute: (n: string) => void attrs.add(n),
      removeAttribute: (n: string) => void attrs.delete(n),
      has: () => attrs.has("data-distill-printing"),
    };
  }

  test("sets on the first holder and clears on the last release", () => {
    const root = fakeRoot();
    const a = acquirePrintingMarker(root);
    const b = acquirePrintingMarker(root);
    expect(root.has()).toBe(true);
    a();
    expect(root.has()).toBe(true);
    b();
    expect(root.has()).toBe(false);
  });

  test("releasing twice does not steal another holder's count", () => {
    const root = fakeRoot();
    const a = acquirePrintingMarker(root);
    const b = acquirePrintingMarker(root);
    a();
    a();
    expect(root.has()).toBe(true);
    b();
    expect(root.has()).toBe(false);
  });
});
