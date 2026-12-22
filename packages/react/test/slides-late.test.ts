// What the deck knows about blocks that settle after their wait.
import { describe, expect, test } from "bun:test";
import { ReadinessCore, type ReadinessEnv } from "../src/ready/controller.ts";
import { applyLate, newKept, unsettledLog } from "../src/slides/late.ts";

function fakeEnv() {
  let timer: (() => void) | undefined;
  const deferred: (() => void)[] = [];
  const env: ReadinessEnv = {
    now: () => 0,
    defer: (fn) => void deferred.push(fn),
    setTimeout: (fn) => (timer = fn),
    clearTimeout: () => (timer = undefined),
    afterPaint: () => () => {},
  };
  return {
    env,
    expire: () => timer?.(),
    flush: () => {
      for (const fn of deferred.splice(0)) fn();
    },
  };
}

describe("unsettledLog", () => {
  test("keeps the blocks of an earlier timeout when a later one is reported", () => {
    const { env, expire, flush } = fakeEnv();
    const log = unsettledLog();
    const core = new ReadinessCore({
      env,
      timeout: () => 10,
      onReady: () => {},
      onTimeout: (keys) => log.add(keys),
      onStateChange: () => {},
    });
    core.register("root.a");
    core.start(1);
    flush();
    expire();
    core.register("root.b.c");
    flush();
    expect(log.covers("root.a")).toBe(true);
    expect(log.covers("root.b")).toBe(true);
    expect(log.covers("root.bb")).toBe(false);
    log.reset();
    expect(log.covers("root.a")).toBe(false);
  });
});

describe("applyLate", () => {
  const kept = () => {
    const out = newKept(0, undefined, undefined);
    out.provisional.set("a", 20).set("b", 30);
    return out;
  };

  test("asks for no new plan when the heights are the ones planned with", () => {
    const k = kept();
    expect(applyLate(k, new Map([["a", 20]]))).toBe(false);
    expect([...k.provisional.keys()]).toEqual(["b"]);
    expect(k.values.get("a")).toBe(20);
  });

  test("asks for one new plan for a batch with a changed height", () => {
    const k = kept();
    expect(
      applyLate(
        k,
        new Map([
          ["a", 20],
          ["b", 400],
        ]),
      ),
    ).toBe(true);
    expect(k.provisional.size).toBe(0);
    expect(k.values.get("b")).toBe(400);
  });
});
