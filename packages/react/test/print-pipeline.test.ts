import { describe, expect, test } from "bun:test";
import { PrintController, type PrintEnv } from "../src/print/pipeline/controller.ts";
import { acquirePrintingMarker, type MarkerTarget } from "../src/print/pipeline/marker.ts";

// A fake environment: every effect the controller has is recorded, every wait is released by hand.
function setup() {
  const log: string[] = [];
  const afterprint = new Set<() => void>();
  const returned = new Set<() => void>();
  let markerHeld = 0;
  let mountedNow = false;
  let readyResolve: (() => void) | undefined;
  let readyReleased = false;
  let printThrows = false;
  const container = {} as HTMLElement;
  const env: PrintEnv = {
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
    waitReady: () => new Promise<void>((resolve) => (readyReleased ? resolve() : (readyResolve = resolve))),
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
  const controller = new PrintController(env);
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
