// The hold a watched late block takes on readiness: it ends by itself, and is never counted as an error.
import { describe, expect, test } from "bun:test";
import { ReadinessCore, type ReadinessEnv } from "../src/ready/controller.ts";
import { HOLD_BOUND_MS, holdEnd, releaseAt } from "../src/slides/watch.tsx";

function setup(timeout: number) {
  let now = 0;
  let nextId = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let deferred: (() => void)[] = [];
  let paints: (() => void)[] = [];
  const env: ReadinessEnv = {
    now: () => now,
    setTimeout(fn, ms) {
      timers.set(++nextId, { at: now + ms, fn });
      return nextId;
    },
    clearTimeout: (handle) => void timers.delete(handle as number),
    defer: (fn) => void deferred.push(fn),
    afterPaint(done) {
      paints.push(done);
      return () => {};
    },
  };
  const seen = { ready: false, timedOut: [] as string[][] };
  const core = new ReadinessCore({
    env,
    timeout: () => timeout,
    onReady: () => {
      seen.ready = true;
    },
    onTimeout: (keys) => seen.timedOut.push(keys),
    onStateChange: () => {},
  });
  core.start(1);
  const settle = () => {
    for (const run of deferred.splice(0)) run();
    for (const run of paints.splice(0)) run();
  };
  return {
    core,
    env,
    seen,
    settle,
    advance(ms: number) {
      now += ms;
      for (const [id, t] of Array.from(timers).sort((a, b) => a[1].at - b[1].at)) {
        if (t.at <= now && timers.delete(id)) t.fn();
      }
      settle();
    },
  };
}

/** A hold as `Watch` takes it, with no height ever arriving. */
function take(s: ReturnType<typeof setup>, holdBefore: number) {
  const until = holdEnd(s.env.now(), holdBefore)!;
  const release = s.core.hold("slides:plan");
  return releaseAt(until, release, s.env);
}

describe("the hold on a watched block", () => {
  test("ends after its bound, with no error, when no height arrives", () => {
    const s = setup(30_000);
    take(s, 27_000);
    s.settle();
    s.advance(HOLD_BOUND_MS - 1);
    expect(s.seen.ready).toBe(false);
    s.advance(1);
    s.settle();
    expect(s.seen).toEqual({ ready: true, timedOut: [] });
  });

  test("ends ahead of the ready timeout when that is nearer than the bound", () => {
    const s = setup(10_000);
    take(s, 1500);
    s.settle();
    s.advance(1499);
    expect(s.seen.ready).toBe(false);
    s.advance(1);
    s.advance(10_000);
    expect(s.seen).toEqual({ ready: true, timedOut: [] });
  });

  test("is not taken once its last moment has passed", () => {
    expect(holdEnd(9000, 9000)).toBeUndefined();
    expect(holdEnd(100, 9000)).toBe(100 + HOLD_BOUND_MS);
  });
});
