import { describe, expect, test } from "bun:test";
import {
  BlockBinding,
  ReadinessCore,
  sameInputs,
  type ReadinessEnv,
} from "../src/ready/controller.ts";
import type { ReadyInfo } from "../src/types.ts";

/** Manual clock + paint gate: nothing happens unless the test says so. */
function fakeEnv() {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const paints = new Set<{ done: () => void }>();
  const delays: number[] = [];
  let deferred: (() => void)[] = [];
  const env: ReadinessEnv = {
    now: () => now,
    setTimeout(fn, ms) {
      const id = nextId++;
      delays.push(ms);
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    defer(fn) {
      deferred.push(fn);
    },
    clearTimeout(handle) {
      timers.delete(handle as number);
    },
    afterPaint(done) {
      const entry = { done };
      paints.add(entry);
      return () => {
        paints.delete(entry);
      };
    },
  };
  return {
    env,
    /** Advance the clock and fire due timers. */
    advance(ms: number) {
      now += ms;
      // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: the collection can be changed while it is iterated (callbacks unsubscribe, the loop body deletes)
      for (const [id, t] of [...timers]) {
        if (t.at <= now && timers.has(id)) {
          timers.delete(id);
          t.fn();
        }
      }
    },
    /** Fire every pending "fonts + 2 frames" wait. */
    paint() {
      // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: the collection can be changed while it is iterated (callbacks unsubscribe, the loop body deletes)
      for (const p of [...paints]) {
        paints.delete(p);
        p.done();
      }
    },
    /** Runs the deferred re-checks (what a microtask does after the commit's effects). */
    flush() {
      const run = deferred;
      deferred = [];
      for (const fn of run) fn();
    },
    delays,
    pendingTimers: () => timers.size,
    pendingPaints: () => paints.size,
  };
}

function setup(timeout: number | (() => number) = 10_000) {
  const fake = fakeEnv();
  const ready: ReadyInfo[] = [];
  const timeouts: string[][] = [];
  const states: { ready: boolean; errors: number }[] = [];
  const core = new ReadinessCore({
    env: fake.env,
    timeout: typeof timeout === "function" ? timeout : () => timeout,
    onReady: (info) => ready.push(info),
    onTimeout: (keys) => timeouts.push(keys),
    onStateChange: (s) => states.push(s),
  });
  return { core, fake, ready, timeouts, states };
}

describe("ready = every block settled, then fonts, then two frames", () => {
  test("a hold keeps ready back; releasing it waits for a block registered in the same step", () => {
    const { core, fake, ready } = setup();
    const plan = core.hold("plan");
    core.start("k1");
    fake.paint();
    expect(ready).toEqual([]);
    const block = core.register("a");
    plan.release();
    fake.flush();
    fake.paint();
    expect(ready).toEqual([]);
    block.settle("success");
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("waits for blocks, then for the paint gate; onReady fires once", () => {
    const { core, fake, ready } = setup();
    const a = core.register("a");
    const b = core.register("b");
    core.start("k1");
    expect(ready).toEqual([]);
    a.settle("success");
    expect(fake.pendingPaints()).toBe(0); // b is still pending: the gate is not even armed
    b.settle("empty");
    expect(fake.pendingPaints()).toBe(1);
    expect(ready).toEqual([]); // settled, but fonts + frames not done
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("zero blocks: ready after the paint gate only", () => {
    const { core, fake, ready } = setup();
    core.start("k1");
    expect(ready).toEqual([]);
    expect(fake.pendingPaints()).toBe(1);
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("state mirror: not ready while pending, then ready with the error count", () => {
    const { core, fake, states } = setup();
    const a = core.register("a");
    core.start("k1");
    expect(states).toEqual([{ ready: false, errors: 0 }]);
    a.settle("error");
    fake.paint();
    expect(states).toEqual([
      { ready: false, errors: 0 },
      { ready: true, errors: 1 },
    ]);
  });

  test('"error" counts as one error; "empty" and "success" do not', () => {
    const { core, fake, ready } = setup();
    core.register("a").settle("error");
    core.register("b").settle("empty");
    core.register("c").settle("success");
    core.register("d").settle("error");
    core.start("k1");
    fake.paint();
    expect(ready).toEqual([{ errors: 2 }]);
  });

  test("a block registered before start() and settled before start() is not lost", () => {
    const { core, fake, ready } = setup();
    core.register("a").settle("success");
    core.start("k1");
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("the first status wins; a repeated settle is idempotent", () => {
    const { core, fake, ready } = setup();
    const a = core.register("a");
    core.start("k1");
    a.settle("success");
    a.settle("error");
    a.settle("success");
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("a block that registers during the paint gate delays ready (re-check after the gate)", () => {
    const { core, fake, ready } = setup();
    core.start("k1");
    expect(fake.pendingPaints()).toBe(1);
    const late = core.register("late");
    expect(fake.pendingPaints()).toBe(0); // the open gate was interrupted by the new pending block
    fake.paint();
    expect(ready).toEqual([]);
    late.settle("success");
    expect(fake.pendingPaints()).toBe(1);
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("inputs changing during the paint gate (before ready) delay ready", () => {
    const { core, fake, ready } = setup();
    const a = core.register("a", [1]);
    core.start("k1");
    a.settle("success");
    expect(fake.pendingPaints()).toBe(1);
    a.update([2]);
    fake.paint();
    expect(ready).toEqual([]);
    a.settle("success");
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });
});

describe("generations", () => {
  test("a new key (Object.is) starts a generation; the same key does not", () => {
    const { core, fake, ready } = setup();
    expect(core.generation).toBe(0);
    core.start("k1");
    expect(core.generation).toBe(1);
    core.start("k1");
    expect(core.generation).toBe(1);
    fake.paint();
    expect(ready).toHaveLength(1);
    core.start("k2");
    expect(core.generation).toBe(2);
    fake.paint();
    expect(ready).toHaveLength(2);
  });

  test("keys are compared with Object.is, never deeply: an equal-looking array is a new generation", () => {
    const { core } = setup();
    core.start(["a"]);
    core.start(["a"]);
    expect(core.generation).toBe(2);
    const same = ["a"];
    core.start(same);
    core.start(same);
    expect(core.generation).toBe(3);
  });

  test("onReady fires once per generation, not for the one that was replaced while pending", () => {
    const { core, fake, ready } = setup();
    const a = core.register("a");
    core.start("k1");
    core.start("k2"); // k1 never completed
    a.settle("success");
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]); // exactly one: generation 2
  });

  test("registrations persist across generations: a block still drawing settles in the next one", () => {
    const { core, fake, ready } = setup();
    const chart = core.register("chart", ["props", 1]);
    core.start("k1");
    core.start("k2"); // e.g. a switch change; the chart's inputs did not change and its effect does not re-run
    expect(ready).toEqual([]);
    chart.handle.settle("success"); // the handle obtained in generation 1
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
    expect(core.generation).toBe(2);
  });

  test("a stale handle (unregistered block) never throws and changes nothing", () => {
    const { core, fake, ready } = setup();
    const a = core.register("a");
    const stale = a.handle;
    core.start("k1");
    a.unregister();
    expect(() => stale.settle("error")).not.toThrow();
    expect(() => stale.unregister()).not.toThrow();
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("unregister removes the block from the pending set", () => {
    const { core, fake, ready } = setup();
    const a = core.register("a");
    core.start("k1");
    expect(fake.pendingPaints()).toBe(0);
    a.unregister();
    expect(fake.pendingPaints()).toBe(1);
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("two cores side by side do not share anything; keys may repeat across registrations", () => {
    const one = setup();
    const two = setup();
    const a1 = one.core.register("same");
    const a2 = one.core.register("same");
    const b = two.core.register("same");
    one.core.start("k");
    two.core.start("k");
    a1.settle("error");
    expect(one.fake.pendingPaints()).toBe(0); // a2 still pending
    a2.settle("success");
    one.fake.paint();
    expect(one.ready).toEqual([{ errors: 1 }]);
    expect(two.ready).toEqual([]);
    b.settle("success");
    two.fake.paint();
    expect(two.ready).toEqual([{ errors: 0 }]);
  });
});

describe("carry-over and inputs", () => {
  test("unchanged inputs: the last status is carried into the next generation", () => {
    const { core, fake, ready } = setup();
    const chart = core.register("chart", ["p"]);
    core.start("k1");
    chart.settle("success");
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
    core.start("k2");
    expect(fake.pendingPaints()).toBe(1); // nothing to wait for: straight to the gate
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }, { errors: 0 }]);
  });

  test("a carried-over error counts again in the new generation", () => {
    const { core, fake, ready } = setup();
    const chart = core.register("chart", ["p"]);
    core.start("k1");
    chart.settle("error");
    fake.paint();
    core.start("k2");
    fake.paint();
    expect(ready).toEqual([{ errors: 1 }, { errors: 1 }]);
  });

  test("changed inputs reset the block to unsettled", () => {
    const { core, fake, ready } = setup();
    const chart = core.register("chart", ["p", 1]);
    core.start("k1");
    chart.settle("success");
    fake.paint();
    chart.update(["p", 2]);
    core.start("k2");
    expect(fake.pendingPaints()).toBe(0);
    expect(ready).toHaveLength(1);
    chart.settle("success");
    fake.paint();
    expect(ready).toHaveLength(2);
  });

  test("a never-settled block does not carry over: it still has to settle", () => {
    const { core, fake, ready } = setup();
    const chart = core.register("chart", ["p"]);
    core.start("k1");
    core.start("k2");
    expect(fake.pendingPaints()).toBe(0);
    chart.settle("success");
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("inputs are compared element by element with Object.is", () => {
    const obj = { a: 1 };
    expect(sameInputs([1, "x", obj], [1, "x", obj])).toBe(true);
    expect(sameInputs([1, "x", obj], [1, "x", { a: 1 }])).toBe(false);
    expect(sameInputs([1], [1, 2])).toBe(false);
    expect(sameInputs([NaN], [NaN])).toBe(true);
    expect(sameInputs([], [])).toBe(true);
  });

  test("update() with equal inputs changes nothing (the status stays)", () => {
    const { core, fake, ready } = setup();
    const a = core.register("a", [1, "x"]);
    core.start("k1");
    a.settle("success");
    a.update([1, "x"]);
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });
});

describe("epochs: stale and changed inputs", () => {
  test("a handle from an older epoch is ignored", () => {
    const { core, fake, ready } = setup();
    const a = core.register("a", [1]);
    const old = a.handle;
    core.start("k1");
    a.update([2]);
    old.settle("success"); // stale
    expect(fake.pendingPaints()).toBe(0);
    a.handle.settle("success");
    expect(fake.pendingPaints()).toBe(1);
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("changed inputs BEFORE ready delay ready until the block settles again", () => {
    const { core, fake, ready } = setup();
    const a = core.register("a", [1]);
    core.start("k1");
    a.settle("success");
    a.update([2]);
    expect(fake.pendingPaints()).toBe(0); // the gate was interrupted
    expect(ready).toEqual([]);
    a.settle("success");
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("an error that belonged to the old inputs is forgotten when the inputs change before ready", () => {
    const { core, fake, ready } = setup();
    const a = core.register("a", [1]);
    core.start("k1");
    a.settle("error");
    a.update([2]);
    a.settle("success");
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("changed inputs AFTER ready never flip the root back and never change that generation's errors", () => {
    const { core, fake, ready, states } = setup();
    const a = core.register("a", [1]);
    core.start("k1");
    a.settle("success");
    fake.paint();
    expect(states.at(-1)).toEqual({ ready: true, errors: 0 });
    const before = states.length;
    a.update([2]);
    a.settle("error");
    fake.paint();
    expect(states).toHaveLength(before);
    expect(ready).toEqual([{ errors: 0 }]);
    // the next generation starts from the new key and sees the new status (error)
    core.start("k2");
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }, { errors: 1 }]);
  });

  test("unmount + remount with the same key gets a fresh registration", () => {
    const { core, fake, ready } = setup();
    const first = core.register("a", [1]);
    core.start("k1");
    first.settle("error");
    first.unregister();
    const second = core.register("a", [1]);
    expect(second.status).toBeUndefined(); // no carry-over from the dead registration
    first.handle.settle("success"); // stale: must not settle the new one
    expect(second.status).toBeUndefined();
    second.settle("success");
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });
});

describe("readyTimeout", () => {
  test("unsettled blocks count as errors, onTimeout fires once with their keys, then fonts + frames", () => {
    const { core, fake, ready, timeouts } = setup(10_000);
    const a = core.register("a");
    core.register("b");
    core.register("c");
    core.start("k1");
    a.settle("success");
    fake.advance(9_999);
    expect(timeouts).toEqual([]);
    fake.advance(1);
    expect(timeouts).toEqual([["b", "c"]]);
    expect(ready).toEqual([]); // still needs fonts + 2 frames
    fake.paint();
    expect(ready).toEqual([{ errors: 2 }]);
    fake.advance(60_000);
    expect(timeouts).toHaveLength(1);
  });

  test("errors = blocks that settled with error + timed-out blocks", () => {
    const { core, fake, ready } = setup(1_000);
    core.register("a").settle("error");
    core.register("b");
    core.start("k1");
    fake.advance(1_000);
    fake.paint();
    expect(ready).toEqual([{ errors: 2 }]);
  });

  test("late settles after the timeout never change the result", () => {
    const { core, fake, ready } = setup(1_000);
    const b = core.register("b");
    core.start("k1");
    fake.advance(1_000);
    b.settle("success");
    fake.paint();
    expect(ready).toEqual([{ errors: 1 }]);
    const c = core.register("c");
    c.settle("error");
    fake.paint();
    expect(ready).toEqual([{ errors: 1 }]);
  });

  test("a late settle of a timed-out block that reports error is not counted twice", () => {
    const { core, fake, ready } = setup(1_000);
    const b = core.register("b");
    core.start("k1");
    fake.advance(1_000);
    b.settle("error");
    fake.paint();
    expect(ready).toEqual([{ errors: 1 }]);
  });

  test("duplicate keys are passed to onTimeout once, but each registration is an error", () => {
    const { core, fake, ready, timeouts } = setup(1_000);
    core.register("dup");
    core.register("dup");
    core.start("k1");
    fake.advance(1_000);
    fake.paint();
    expect(timeouts).toEqual([["dup"]]);
    expect(ready).toEqual([{ errors: 2 }]);
  });

  test("no timeout when everything settled in time; the timer is gone after ready", () => {
    const { core, fake, timeouts } = setup(1_000);
    const a = core.register("a");
    core.start("k1");
    a.settle("success");
    fake.paint();
    expect(fake.pendingTimers()).toBe(0);
    fake.advance(5_000);
    expect(timeouts).toEqual([]);
  });

  test("a new generation clears the old timer and starts its own", () => {
    const { core, fake, timeouts } = setup(1_000);
    core.register("a");
    core.start("k1");
    fake.advance(600);
    core.start("k2");
    expect(fake.pendingTimers()).toBe(1);
    fake.advance(600); // 1200 since k1, but only 600 since k2
    expect(timeouts).toEqual([]);
    fake.advance(400);
    expect(timeouts).toEqual([["a"]]);
  });

  test("the timer firing while the gate is open (nothing pending) does not skip fonts + frames", () => {
    const { core, fake, ready, timeouts } = setup(1_000);
    core.start("k1");
    expect(fake.pendingPaints()).toBe(1);
    fake.advance(1_000);
    expect(ready).toEqual([]); // still waiting for fonts + 2 frames
    expect(timeouts).toEqual([]);
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("after expiry a late registration is NOT expired at once: it is re-checked after the commit's effects", () => {
    const { core, fake, ready, timeouts } = setup(1_000);
    core.register("early").settle("success");
    core.start("k1");
    fake.advance(1_000); // gate open, nothing pending
    const late = core.register("late"); // never settles
    expect(timeouts).toEqual([]);
    expect(fake.pendingPaints()).toBe(0); // the open gate was interrupted
    fake.flush(); // the re-check: still unsettled -> timed out
    expect(timeouts).toEqual([["late"]]);
    expect(fake.pendingPaints()).toBe(1);
    expect(ready).toEqual([]);
    fake.paint();
    expect(ready).toEqual([{ errors: 1 }]);
    late.settle("success");
    expect(ready).toEqual([{ errors: 1 }]);
  });

  test("after expiry a synchronous block that registers and settles in the same commit is not an error", () => {
    const { core, fake, ready, timeouts } = setup(1_000);
    core.start("k1");
    fake.advance(1_000);
    const sync = core.register("sync");
    sync.settle("success"); // the commit's effect, before the re-check
    fake.flush();
    expect(timeouts).toEqual([]);
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("after expiry, changed inputs that settle in the same commit are not an error; unsettled ones time out", () => {
    const { core, fake, ready, timeouts } = setup(1_000);
    const a = core.register("a", [1]);
    const b = core.register("b", [1]);
    core.start("k1");
    a.settle("success");
    b.settle("success");
    fake.advance(1_000);
    a.update([2]);
    a.settle("success"); // synchronous block
    b.update([2]); // async block that never reports
    fake.flush();
    expect(timeouts).toEqual([["b"]]);
    fake.paint();
    expect(ready).toEqual([{ errors: 1 }]);
  });

  test("one re-check per commit: many registrations schedule one deferred call", () => {
    const { core, fake, timeouts } = setup(1_000);
    core.start("k1");
    fake.advance(1_000);
    core.register("x");
    core.register("y");
    fake.flush();
    expect(timeouts).toEqual([["x", "y"]]);
  });

  test("a deferred re-check of a replaced or finished generation does nothing", () => {
    const { core, fake, timeouts } = setup(1_000);
    core.start("k1");
    fake.advance(1_000);
    core.register("x");
    core.start("k2"); // replaces the expired generation before the re-check runs
    fake.flush();
    expect(timeouts).toEqual([]);
  });

  test("a carried-over, still-unsettled block times out again in the next generation", () => {
    const { core, fake, ready, timeouts } = setup(1_000);
    core.register("slow");
    core.start("k1");
    fake.advance(1_000);
    fake.paint();
    core.start("k2");
    fake.advance(1_000);
    fake.paint();
    expect(timeouts).toEqual([["slow"], ["slow"]]);
    expect(ready).toEqual([{ errors: 1 }, { errors: 1 }]);
  });
});

describe("timeout value", () => {
  test("is clamped to the setTimeout maximum so a huge value never fires at once", () => {
    const { core, fake } = setup(Number.MAX_SAFE_INTEGER);
    core.start("k1");
    expect(fake.delays).toEqual([2_147_483_647]);
  });

  test("a negative or NaN value is treated as 0 instead of throwing", () => {
    const one = setup(-5);
    one.core.start("k1");
    expect(one.fake.delays).toEqual([0]);
    const two = setup(Number.NaN);
    two.core.start("k1");
    expect(two.fake.delays).toEqual([0]);
  });
});

describe("deadline across stop() / start()", () => {
  test("resume keeps the original deadline instead of restarting the full timeout", () => {
    const { core, fake, timeouts } = setup(1_000);
    core.register("a");
    core.start("k1");
    fake.advance(600);
    core.stop();
    core.start("k1");
    expect(fake.delays).toEqual([1_000, 400]);
    fake.advance(399);
    expect(timeouts).toEqual([]);
    fake.advance(1);
    expect(timeouts).toEqual([["a"]]);
  });

  test("time spent while stopped counts: a passed deadline fires right after resume", () => {
    const { core, fake, timeouts } = setup(1_000);
    core.register("a");
    core.start("k1");
    core.stop();
    fake.advance(5_000); // nothing fires while stopped
    expect(timeouts).toEqual([]);
    core.start("k1");
    expect(fake.delays.at(-1)).toBe(0);
    fake.advance(0);
    expect(timeouts).toEqual([["a"]]);
  });

  test("an already expired generation stays expired and arms no new timer", () => {
    const { core, fake, timeouts } = setup(1_000);
    core.register("a");
    core.start("k1");
    fake.advance(1_000);
    expect(timeouts).toEqual([["a"]]);
    core.stop();
    core.start("k1");
    expect(fake.pendingTimers()).toBe(0);
    fake.paint();
    fake.advance(10_000);
    expect(timeouts).toEqual([["a"]]);
  });
});

describe("callbacks are read at call time (the provider refreshes them before children's effects)", () => {
  test("onReady / onTimeout / timeout set after construction and before start are the ones used", () => {
    const fake = fakeEnv();
    const calls: string[] = [];
    let latest = {
      timeout: 5_000,
      onReady: (_info: ReadyInfo) => calls.push("old-ready"),
      onTimeout: (_pending: string[]) => calls.push("old-timeout"),
    };
    const core = new ReadinessCore({
      env: fake.env,
      timeout: () => latest.timeout,
      onReady: (i) => latest.onReady(i),
      onTimeout: (k) => latest.onTimeout(k),
      onStateChange: () => {},
    });
    const a = core.register("a");
    latest = {
      timeout: 100,
      onReady: () => calls.push("new-ready"),
      onTimeout: () => calls.push("new-timeout"),
    };
    core.start("k1");
    expect(fake.delays).toEqual([100]);
    fake.advance(100);
    expect(calls).toEqual(["new-timeout"]);
    a.settle("success");
    fake.paint();
    expect(calls).toEqual(["new-timeout", "new-ready"]);
  });
});

describe("lifecycle (StrictMode safe)", () => {
  test("start / stop / start with the same key is one generation and one onReady", () => {
    const { core, fake, ready } = setup();
    const a = core.register("a");
    core.start("k1");
    core.stop();
    core.start("k1");
    expect(core.generation).toBe(1);
    a.settle("success");
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
    expect(fake.pendingTimers()).toBe(0);
    expect(fake.pendingPaints()).toBe(0);
  });

  test("stop() leaks no timers and no paint waits; it is idempotent", () => {
    const { core, fake } = setup();
    core.register("a").settle("success");
    core.start("k1");
    expect(fake.pendingTimers()).toBe(1);
    expect(fake.pendingPaints()).toBe(1);
    core.stop();
    core.stop();
    expect(fake.pendingTimers()).toBe(0);
    expect(fake.pendingPaints()).toBe(0);
  });

  test("a stopped core ignores settles' side effects (no onReady after stop)", () => {
    const { core, fake, ready } = setup();
    const a = core.register("a");
    core.start("k1");
    core.stop();
    a.settle("success");
    fake.paint();
    expect(ready).toEqual([]);
  });

  test("restart of an already-ready generation re-applies the state without calling onReady again", () => {
    const { core, fake, ready, states } = setup();
    core.start("k1");
    fake.paint();
    core.stop();
    core.start("k1");
    expect(ready).toHaveLength(1);
    expect(states.at(-1)).toEqual({ ready: true, errors: 0 });
  });

  test("start / stop / start with the same key keeps the timeout armed", () => {
    const { core, fake, timeouts } = setup(1_000);
    core.register("a");
    core.start("k1");
    core.stop();
    core.start("k1");
    fake.advance(1_000);
    expect(timeouts).toEqual([["a"]]);
  });
});

describe("BlockBinding (what useBlockSettle does, without React)", () => {
  test("async = false: settles success after the first commit, never needs reportSettled", () => {
    const { core, fake, ready } = setup();
    const binding = new BlockBinding();
    const inputs = [1];
    binding.reporter("a", inputs);
    binding.attach(core, "a", inputs);
    core.start("k1");
    expect(fake.pendingPaints()).toBe(0); // still pending until the commit effect ran
    binding.commit(inputs, false);
    expect(fake.pendingPaints()).toBe(1);
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("async = true: a report made by the child BEFORE the parent registered is not lost", () => {
    const { core, fake, ready } = setup();
    const binding = new BlockBinding();
    const inputs = [1];
    const report = binding.reporter("chart", inputs);
    report("success"); // child effect runs first
    binding.attach(core, "chart", inputs);
    binding.commit(inputs, true);
    core.start("k1");
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("StrictMode: attach, detach, attach re-applies the last report to the new registration", () => {
    const { core, fake, ready } = setup();
    const binding = new BlockBinding();
    const inputs = [1];
    const report = binding.reporter("chart", inputs);
    report("success"); // child effect, first pass
    binding.attach(core, "chart", inputs);
    binding.commit(inputs, true);
    binding.detach();
    binding.attach(core, "chart", inputs); // second pass; the child did not report again
    binding.commit(inputs, true);
    core.start("k1");
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("a report for old inputs is ignored; a report for the new inputs settles after the commit", () => {
    const { core, fake, ready } = setup();
    const binding = new BlockBinding();
    const a = [1];
    const reportA = binding.reporter("chart", a);
    binding.attach(core, "chart", a);
    binding.commit(a, true);
    core.start("k1");
    reportA("success");
    fake.paint();
    expect(ready).toHaveLength(1);

    const b = [2];
    const reportB = binding.reporter("chart", b);
    expect(reportB).not.toBe(reportA);
    reportB("error"); // child effect of the new render, before the parent's commit effect
    binding.commit(b, true);
    core.start("k2");
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }, { errors: 1 }]);

    reportA("success"); // late stale report: ignored, and does not overwrite anything
    expect(core.generation).toBe(2);
  });

  test("going back to old inputs (A → B → A) needs a fresh report", () => {
    const { core, fake } = setup();
    const binding = new BlockBinding();
    const a1 = [1];
    const reportA = binding.reporter("chart", a1);
    binding.attach(core, "chart", a1);
    binding.commit(a1, true);
    core.start("k1");
    reportA("success");
    fake.paint();

    const b = [2];
    binding.reporter("chart", b);
    binding.commit(b, true);

    const a2 = [1];
    binding.reporter("chart", a2);
    binding.commit(a2, true);
    core.start("k2");
    expect(fake.pendingPaints()).toBe(0); // unsettled until the chart reports again
  });

  test("reporter identity is stable after a commit while key and inputs are element-wise equal", () => {
    const { core } = setup();
    const binding = new BlockBinding();
    const first = [1, "x"];
    const r0 = binding.reporter("a", first);
    binding.attach(core, "a", first);
    binding.commit(first, true, r0);
    const r1 = binding.reporter("a", [1, "x"]);
    const r2 = binding.reporter("a", [1, "x"]);
    const r3 = binding.reporter("a", [2, "x"]);
    const r4 = binding.reporter("b", [1, "x"]);
    expect(r1).toBe(r0);
    expect(r2).toBe(r0);
    expect(r3).not.toBe(r0);
    expect(r4).not.toBe(r0);
  });

  test("render passes: a report through the pass-1 function is applied after commit with the equal pass-2 inputs", () => {
    const { core, fake, ready } = setup();
    const binding = new BlockBinding();
    const a = [1];
    const reportA = binding.reporter("chart", a);
    binding.attach(core, "chart", a);
    binding.commit(a, true, reportA);
    core.start("k1");
    reportA("success");
    fake.paint();

    const i1 = [2]; // StrictMode: two render passes build equal arrays with different identity
    const i2 = [2];
    const pass1 = binding.reporter("chart", i1);
    binding.reporter("chart", i2);
    binding.commit(i2, true);
    pass1("error"); // the child holds the pass-1 function
    core.start("k2");
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }, { errors: 1 }]);
  });

  test("render passes: a report made BEFORE the commit through the pass-1 function survives the commit", () => {
    const { core, fake, ready } = setup();
    const binding = new BlockBinding();
    const a = [1];
    const reportA = binding.reporter("chart", a);
    binding.attach(core, "chart", a);
    binding.commit(a, true, reportA);
    core.start("k1");
    reportA("success");
    fake.paint();

    const i1 = [2];
    const i2 = [2];
    const pass1 = binding.reporter("chart", i1);
    binding.reporter("chart", i2);
    pass1("success"); // child effect, before the frame's commit effect
    binding.commit(i2, true);
    core.start("k2");
    expect(fake.pendingPaints()).toBe(1); // settled: straight to the gate
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }, { errors: 0 }]);
  });

  test("a discarded render with other inputs does not replace the committed function", () => {
    const { core } = setup();
    const binding = new BlockBinding();
    const a = [1];
    const committed = binding.reporter("chart", a);
    binding.attach(core, "chart", a);
    binding.commit(a, true, committed);
    const discarded = binding.reporter("chart", [2]); // rendered, never committed
    expect(discarded).not.toBe(committed);
    expect(binding.reporter("chart", [1])).toBe(committed); // back to the committed values
  });

  test("a report made before an earlier commit is not reused when the inputs return (A, B, A)", () => {
    const { core, fake } = setup();
    const binding = new BlockBinding();
    const a1 = [1];
    const reportA = binding.reporter("chart", a1);
    binding.attach(core, "chart", a1);
    binding.commit(a1, true, reportA);
    core.start("k1");
    reportA("success");
    fake.paint();
    binding.commit([2], true);
    binding.commit([1], true); // back to A: nobody reported for this commit
    core.start("k2");
    expect(fake.pendingPaints()).toBe(0);
  });

  test("a changed key re-registers; the old registration is gone", () => {
    const { core, fake, ready } = setup();
    const binding = new BlockBinding();
    const inputs = [1];
    binding.reporter("a", inputs);
    binding.attach(core, "a", inputs);
    binding.commit(inputs, false);
    binding.detach();
    binding.reporter("b", inputs);
    binding.attach(core, "b", inputs);
    core.start("k1");
    expect(fake.pendingPaints()).toBe(0); // "b" has not committed yet
    binding.commit(inputs, false);
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("async flips from true to false: an unsettled block settles by itself", () => {
    const { core, fake, ready } = setup();
    const binding = new BlockBinding();
    const inputs = [1];
    binding.reporter("a", inputs);
    binding.attach(core, "a", inputs);
    binding.commit(inputs, true);
    core.start("k1");
    expect(fake.pendingPaints()).toBe(0);
    binding.commit(inputs, false);
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("detach unregisters: the block leaves the pending set", () => {
    const { core, fake, ready } = setup();
    const binding = new BlockBinding();
    binding.reporter("a", []);
    binding.attach(core, "a", []);
    binding.commit([], true);
    core.start("k1");
    expect(fake.pendingPaints()).toBe(0);
    binding.detach();
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });
});

describe("a child tree (the page preview's copy) joins the root", () => {
  /** Root and copy on one clock; the copy hands its error keys to the root when it is ready. */
  function pair(timeout = 10_000) {
    const fake = fakeEnv();
    const ready: ReadyInfo[] = [];
    const timeouts: string[][] = [];
    const make = (
      onReady: (info: ReadyInfo, errorKeys: string[]) => void,
      onErrorKeysChange?: (errorKeys: string[]) => void,
    ) =>
      new ReadinessCore({
        env: fake.env,
        timeout: () => timeout,
        onReady,
        onErrorKeysChange,
        onTimeout: (keys) => timeouts.push(keys),
        onStateChange: () => {},
      });
    const root = make((info) => ready.push(info));
    const joined = root.join();
    const copy = make(
      (_, errorKeys) => joined.settle(errorKeys),
      (errorKeys) => joined.update(errorKeys),
    );
    /** Ends every "fonts + 2 frames" wait, the copy's before the root's. */
    const paintAll = () => {
      for (let i = 0; i < 3; i++) fake.paint();
    };
    return { root, copy, joined, fake, ready, timeouts, paintAll };
  }

  test("the root waits for the child to settle, past its own deadline, without counting it", () => {
    const { root, copy, fake, ready, timeouts, paintAll } = pair();
    root.register("a").settle("success");
    root.start("k1");
    fake.advance(10);
    const late = copy.register("a");
    copy.start("copy");
    paintAll();
    fake.advance(9_995);
    expect(ready).toEqual([]);
    late.settle("success");
    paintAll();
    expect(ready).toEqual([{ errors: 0 }]);
    expect(timeouts).toEqual([]);
  });

  test("a block that never settles in either tree is one error, and the root still becomes ready", () => {
    const { root, copy, fake, ready, timeouts, paintAll } = pair();
    root.register("stuck");
    root.start("k1");
    fake.advance(10);
    copy.register("stuck");
    copy.start("copy");
    fake.advance(9_990); // the root's deadline; the child has 10 ms left
    paintAll();
    expect(ready).toEqual([]);
    fake.advance(10);
    paintAll();
    expect(ready).toEqual([{ errors: 1 }]);
    expect(timeouts).toEqual([["stuck"], ["stuck"]]);
  });

  test("a block that fails in both trees counts once, one that fails in the child only counts too", () => {
    const { root, copy, ready, paintAll } = pair();
    root.register("both").settle("error");
    copy.register("both").settle("error");
    copy.register("copy-only").settle("error");
    copy.start("copy");
    root.start("k1");
    paintAll();
    expect(ready).toEqual([{ errors: 2 }]);
  });

  test("the child's errors are still counted in a later generation of the root", () => {
    const { root, copy, ready, paintAll } = pair();
    copy.register("copy-only").settle("error");
    copy.start("copy");
    root.start("k1");
    paintAll();
    root.start("k2"); // a tier change: the copy does not start again
    paintAll();
    expect(ready).toEqual([{ errors: 1 }, { errors: 1 }]);
  });

  test("a child that reopens delays ready, and one that leaves takes its errors with it", () => {
    const { root, copy, joined, ready, paintAll } = pair();
    copy.register("copy-only").settle("error");
    copy.start("copy");
    root.start("k1");
    paintAll();
    joined.reopen();
    root.start("k2");
    paintAll();
    expect(ready).toEqual([{ errors: 1 }]);
    joined.leave();
    paintAll();
    expect(ready).toEqual([{ errors: 1 }, { errors: 0 }]);
  });

  /** Another generation of the root alone (a tier change). */
  function tierChange({ root, paintAll }: ReturnType<typeof pair>) {
    root.start("k2");
    paintAll();
  }

  test("a timed-out block that loads later is not counted in the root's next generation", () => {
    const trees = pair(1_000);
    const { root, copy, fake, ready, paintAll } = trees;
    const own = root.register("slow");
    const copied = copy.register("slow");
    root.start("k1");
    copy.start("copy");
    fake.advance(1_000);
    paintAll();
    own.settle("success");
    copied.settle("success");
    tierChange(trees);
    expect(ready).toEqual([{ errors: 1 }, { errors: 0 }]);
  });

  test("a timed-out block that loads before the copy is painted is not counted afterwards", () => {
    const trees = pair(1_000);
    const { root, copy, fake, ready, paintAll } = trees;
    const copied = copy.register("slow");
    copy.start("copy");
    root.start("k1");
    fake.advance(1_000);
    copied.settle("success"); // the copy's "fonts + 2 frames" wait is still open
    paintAll();
    tierChange(trees);
    expect(ready.at(-1)).toEqual({ errors: 0 });
    expect(root.generation).toBe(2);
  });

  test("an error that recovers with new inputs (a resolver supplied later) is dropped", () => {
    const trees = pair();
    const { root, copy, ready, paintAll } = trees;
    const copied = copy.register("table", ["no resolver"]);
    copied.settle("error");
    copy.start("copy");
    root.start("k1");
    paintAll();
    copied.update(["resolver"]);
    copied.settle("success");
    tierChange(trees);
    expect(ready).toEqual([{ errors: 1 }, { errors: 0 }]);
  });

  test("an error of a fallback replaced by a new registration (a resolver supplied later) is dropped", () => {
    const trees = pair();
    const { root, copy, ready, paintAll } = trees;
    const fallback = root.register("table");
    const copiedFallback = copy.register("table");
    fallback.settle("error");
    copiedFallback.settle("error");
    copy.start("copy");
    root.start("k1");
    paintAll();
    // The fallback unmounts and the block it stood for registers under the same key.
    fallback.unregister();
    copiedFallback.unregister();
    root.register("table").settle("success");
    copy.register("table").settle("success");
    tierChange(trees);
    expect(ready).toEqual([{ errors: 1 }, { errors: 0 }]);
  });

  test("a failed block with new inputs stays counted until it settles, and one that goes away does not", () => {
    const trees = pair();
    const { root, copy, ready, paintAll } = trees;
    const retried = copy.register("retried", [1]);
    const removed = copy.register("removed");
    retried.settle("error");
    removed.settle("error");
    copy.start("copy");
    root.start("k1");
    paintAll();
    retried.update([2]);
    removed.unregister();
    tierChange(trees);
    expect(ready).toEqual([{ errors: 2 }, { errors: 1 }]);
  });

  test("changed error keys of a child that has not settled do not release the root", () => {
    const { root, joined, ready, paintAll } = pair();
    root.start("k1");
    joined.update([]);
    paintAll();
    expect(ready).toEqual([]);
  });
});

describe("a hold for something that blocks wait for as well", () => {
  test("times out as one error when no block waits for it", () => {
    const { core, fake, ready, timeouts } = setup();
    core.hold("code");
    core.start("k1");
    fake.advance(10_000);
    fake.paint();
    expect(timeouts).toEqual([["code"]]);
    expect(ready).toEqual([{ errors: 1 }]);
  });

  test("falls silent at the timeout when blocks wait for it: they are the errors", () => {
    const { core, fake, ready, timeouts } = setup();
    core.hold("code");
    for (const key of ["a", "b"]) {
      core.register(key);
      core.standIn("code", true);
    }
    core.start("k1");
    fake.advance(10_000);
    fake.paint();
    expect(timeouts).toEqual([["a", "b"]]);
    expect(ready).toEqual([{ errors: 2 }]);
  });

  test("a block that waits for something else, or no longer waits, does not silence it", () => {
    const { core, fake, timeouts } = setup();
    core.hold("code");
    core.standIn("other", true);
    core.standIn("code", false);
    core.standIn("code", true)();
    core.start("k1");
    fake.advance(10_000);
    expect(timeouts).toEqual([["code"]]);
  });

  test("a failure that no block shows is one error, told once and not as a timeout", () => {
    const { core, fake, ready, timeouts } = setup();
    let told = 0;
    const code = core.hold("code");
    core.start("k1");
    code.fail(() => told++);
    fake.flush();
    fake.paint();
    fake.advance(10_000);
    expect([told, ready, timeouts]).toEqual([1, [{ errors: 1 }], []]);
  });

  test("a failure that a block shows is that block's error alone", () => {
    const { core, fake, ready } = setup();
    let told = 0;
    const code = core.hold("code");
    const chart = core.register("a");
    core.start("k1");
    code.fail(() => told++);
    // React shows the fallback in a later commit: the chart leaves, then its fallback registers
    chart.unregister();
    core.register("a").settle("error");
    core.standIn("code", false);
    fake.flush();
    fake.paint();
    expect([told, ready]).toEqual([0, [{ errors: 1 }]]);
  });

  test("a failure waits for the other pending registrations before it is told", () => {
    const { core, fake, ready } = setup();
    let told = 0;
    const plan = core.hold("plan");
    core.hold("code").fail(() => told++);
    core.start("k1");
    fake.flush();
    expect(told).toBe(0);
    plan.release();
    core.register("a"); // the slides are planned: their blocks appear
    fake.flush();
    expect(told).toBe(0);
    fake.advance(10_000);
    fake.flush();
    fake.paint();
    expect([told, ready]).toEqual([1, [{ errors: 2 }]]);
  });

  test("another attempt makes it pending again, and its success leaves no error", () => {
    const { core, fake, ready } = setup();
    let told = 0;
    const code = core.hold("code");
    core.start("k1");
    const again = code.fail(() => told++);
    again();
    fake.flush();
    fake.paint();
    expect([told, ready]).toEqual([0, []]);
    code.release();
    fake.paint();
    expect(ready).toEqual([{ errors: 0 }]);
  });

  test("a failure after its timeout is not counted a second time", () => {
    const { core, fake, ready } = setup();
    let told = 0;
    const code = core.hold("code");
    core.start("k1");
    fake.advance(10_000);
    code.fail(() => told++);
    fake.flush();
    fake.paint();
    expect([told, ready]).toEqual([0, [{ errors: 1 }]]);
  });
});
