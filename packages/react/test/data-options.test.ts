import { describe, expect, test } from "bun:test";
import type { RefDatasetState, RendererDiagnostic } from "../src/types.ts";
import { harness, refEntry, request, tick } from "./data-helpers.ts";

const ref = (s: unknown) => s as RefDatasetState;

describe("options read through a latest-ref (R1, seam decisions 2 and 3)", () => {
  test("replacing resolvers / onResolverError / report causes no extra resolver call and keeps the state", async () => {
    const h = harness();
    const c = h.store.createConsumer(request());
    c.subscribe(() => {});
    h.fake.calls[0]?.resolve();
    await tick();
    const state = c.read();
    const callsBefore = h.fake.calls.length;
    for (let i = 0; i < 3; i++) {
      h.store.setOptions({
        datasets: h.options().datasets,
        resolvers: { orders: (q) => h.fake.resolver(q) },
        onResolverError: () => {},
        report: () => {},
      });
    }
    h.scheduler.flush();
    expect(h.fake.calls.length).toBe(callsBefore);
    expect(c.read()).toBe(state);
  });

  test("a failure after setOptions goes to the NEW onResolverError, the next page uses the NEW resolver", async () => {
    const h = harness({ total: 1000 });
    const c = h.store.createConsumer(request({ blockId: "t" }));
    c.subscribe(() => {});
    h.fake.calls[0]?.resolve();
    await tick();
    ref(c.read()).ensureRange(100, 140);
    const fresh: [string, string, unknown][] = [];
    const newCalls: number[] = [];
    h.store.setOptions({
      datasets: h.options().datasets,
      resolvers: { orders: async (q) => (newCalls.push(q.page), { rows: [], total: 1000 }) },
      onResolverError: (b, s, e) => void fresh.push([b, s, e]),
      report: () => {},
    });
    const err = new Error("late");
    h.fake.calls[1]?.reject(err);
    await tick();
    expect(fresh).toEqual([["t", "orders", err]]);
    expect(h.onResolverError.mock.calls.length).toBe(0);
    ref(c.read()).ensureRange(200, 240);
    expect(newCalls).toEqual([2]);
  });
});

describe("missing resolver safety net (seam decision 4)", () => {
  test("never throws: an error-status state, one resolver_missing report from the subscribe callback, no onResolverError", () => {
    const h = harness({ resolvers: {} });
    const c = h.store.createConsumer(request({ blockId: "tbl" }));
    const s0 = ref(c.read());
    expect(s0.status).toBe("loading"); // rendering is pure: nothing reported yet
    expect(h.report.mock.calls.length).toBe(0);
    c.subscribe(() => {});
    const s = ref(c.read());
    expect(s.status).toBe("error");
    expect(s.error).toBeInstanceOf(Error);
    const reports = h.reports();
    expect(reports.length).toBe(1);
    expect(reports[0]).toMatchObject({
      code: "resolver_missing",
      severity: "error",
      path: ["datasets", "orders", "sourceKey"],
      blockId: "tbl",
    });
    expect(h.onResolverError.mock.calls.length).toBe(0);
  });

  test("the report is deduplicated (another block, another subscription)", () => {
    const h = harness({ resolvers: {} });
    for (const id of ["a", "b"])
      h.store.createConsumer(request({ blockId: id })).subscribe(() => {});
    const again = h.store.createConsumer(request({ blockId: "c", purpose: "print" }));
    again.subscribe(() => {});
    expect(
      h.reports().filter((d: RendererDiagnostic) => d.code === "resolver_missing").length,
    ).toBe(1);
  });

  test("print purpose: an error state, not a throw", () => {
    const h = harness({ resolvers: {} });
    const c = h.store.createConsumer(request({ purpose: "print", maxRows: 10 }));
    c.subscribe(() => {});
    expect(c.read()).toMatchObject({ kind: "print", status: "error" });
  });

  test("the fallback follows the CURRENT availability: when the resolver appears the block loads", async () => {
    const h = harness({ resolvers: {}, total: 300 });
    const c = h.store.createConsumer(request());
    c.subscribe(() => {});
    expect(ref(c.read()).status).toBe("error");
    expect(h.fake.calls.length).toBe(0);
    h.store.setOptions({
      datasets: h.options().datasets,
      resolvers: { orders: h.fake.resolver },
      onResolverError: () => {},
      report: () => {},
    });
    expect(h.fake.calls.length).toBe(1);
    expect(ref(c.read()).status).toBe("loading");
    h.fake.calls[0]?.resolve();
    await tick();
    expect(ref(c.read()).status).toBe("ready");
  });
});

describe("a source key that names a built-in object property", () => {
  const resolvers = { orders: async () => ({ rows: [], total: 0 }) };

  test.each(["constructor", "toString", "__proto__", "hasOwnProperty"])(
    "%s has no resolver unless the app registered one",
    async (sourceKey) => {
      const h = harness({ datasets: { orders: refEntry(sourceKey) }, resolvers });
      const c = h.store.createConsumer(request({ blockId: "tbl" }));
      c.subscribe(() => {});
      expect(ref(c.read()).status).toBe("error");
      expect(h.reports().map((r) => r.code)).toEqual(["resolver_missing"]);
      h.store.setOptions(h.options());
      expect(ref(c.read()).status).toBe("error");
      await expect(h.store.collectRows("orders", { cap: 100 })).rejects.toThrow();
    },
  );
});
