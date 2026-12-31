import { describe, expect, test } from "bun:test";
import { createLazyPart, PartLoadError } from "../src/lazy/lazy-part.ts";

/** A part whose reads are answered by hand, in order. */
function manual() {
  const reads: { ok(): void; fail(): void }[] = [];
  const part = createLazyPart(
    "test part",
    () =>
      new Promise<string>((resolve, reject) => {
        reads.push({ ok: () => resolve("part"), fail: () => reject(new Error("404")) });
      }),
  );
  return { part, reads };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createLazyPart", () => {
  test("reads nothing until asked, and tells listeners when the part is there", async () => {
    const { part, reads } = manual();
    let calls = 0;
    part.subscribe(() => calls++);
    expect(part.getState().status).toBe("idle");
    expect(reads.length).toBe(0);
    part.load();
    await settle();
    expect(part.getState().status).toBe("loading");
    reads[0]!.ok();
    await settle();
    expect(part.getState()).toMatchObject({ status: "loaded", part: "part", recovered: 0 });
    expect(calls).toBe(2);
  });

  test("the state is the same object until something changes", async () => {
    const { part, reads } = manual();
    expect(part.getState()).toBe(part.getState());
    part.load();
    const loading = part.getState();
    part.load();
    expect(part.getState()).toBe(loading);
    await settle();
    reads[0]!.ok();
    await settle();
    const loaded = part.getState();
    part.load();
    expect(part.getState()).toBe(loaded);
  });

  test("joins the running attempt", async () => {
    const { part, reads } = manual();
    expect([part.load(), part.load()]).toEqual([1, 1]);
    await settle();
    expect(reads.length).toBe(1);
  });

  test("one attempt reads a second time by itself, and only then fails", async () => {
    const { part, reads } = manual();
    part.load();
    await settle();
    reads[0]!.fail();
    await settle();
    expect(part.getState().status).toBe("loading");
    expect(reads.length).toBe(2);
    reads[1]!.fail();
    await settle();
    const state = part.getState();
    expect(state.status).toBe("failed");
    if (state.status !== "failed") return;
    expect(state.error).toBeInstanceOf(PartLoadError);
    expect((state.error.cause as Error).message).toBe("404");
    expect(reads.length).toBe(2);
  });

  test("a success of the automatic second read is no recovery: nothing had failed for a reader", async () => {
    const { part, reads } = manual();
    part.load();
    await settle();
    reads[0]!.fail();
    await settle();
    reads[1]!.ok();
    await settle();
    expect(part.getState()).toMatchObject({ status: "loaded", attempt: 1, recovered: 0 });
  });

  test("asking after a failure starts another attempt without the old failure", async () => {
    const { part, reads } = manual();
    part.load();
    for (const i of [0, 1]) {
      await settle();
      reads[i]!.fail();
    }
    await settle();
    expect(part.getState()).toMatchObject({ status: "failed", recovered: 0 });
    expect(part.load()).toBe(2);
    expect(part.getState()).toMatchObject({ status: "loading", attempt: 2, recovered: 0 });
    expect("error" in part.getState()).toBe(false);
    await settle();
    reads[2]!.ok();
    await settle();
    expect(part.getState()).toMatchObject({ status: "loaded", attempt: 2, recovered: 1 });
  });

  test("a read that throws at once is a failed read", async () => {
    const part = createLazyPart("test part", () => {
      throw new Error("no import here");
    });
    part.load();
    await settle();
    expect(part.getState().status).toBe("failed");
  });

  test("a server render and a hydration see the untouched state on a page that has read the part", async () => {
    const { part, reads } = manual();
    part.load();
    await settle();
    reads[0]!.ok();
    await settle();
    expect(part.getServerState()).toMatchObject({ status: "idle", attempt: 0, recovered: 0 });
  });
});
