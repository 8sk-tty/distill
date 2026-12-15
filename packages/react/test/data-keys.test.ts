import { describe, expect, test } from "bun:test";
import { consumerKey, sortKey } from "../src/data/keys.ts";
import { request } from "./data-helpers.ts";

describe("consumer keys are by VALUE (the frame builds a new request, sort array and setSort every render)", () => {
  test("equal values → equal keys, whatever the identities", () => {
    const a = request({ sort: [{ field: "n", dir: "asc" }], setSort: () => {} });
    const b = request({ sort: [{ field: "n", dir: "asc" }], setSort: () => {} });
    expect(consumerKey(a)).toBe(consumerKey(b));
  });

  test("block, dataset and sort change the key; maxRows does only for print", () => {
    const base = request({ sort: [{ field: "n", dir: "asc" }] });
    expect(consumerKey(request({ blockId: "x", sort: base.sort }))).not.toBe(consumerKey(base));
    expect(consumerKey(request({ datasetKey: "x", sort: base.sort }))).not.toBe(consumerKey(base));
    expect(consumerKey(request({ sort: [{ field: "n", dir: "desc" }] }))).not.toBe(
      consumerKey(base),
    );
    expect(consumerKey(request({ sort: base.sort, maxRows: 5 }))).toBe(consumerKey(base));
    expect(consumerKey(request({ sort: base.sort, purpose: "print", maxRows: 5 }))).not.toBe(
      consumerKey(request({ sort: base.sort, purpose: "print", maxRows: 6 })),
    );
  });

  test("the group key (sortPrefix) changes the key: another order is another consumer", () => {
    const base = request({ sort: [{ field: "n", dir: "asc" }] });
    const prefix = (dir: "asc" | "desc") => [{ field: "day", dir }];
    const withPrefix = request({ sort: base.sort, sortPrefix: prefix("asc") });
    expect(consumerKey(withPrefix)).not.toBe(consumerKey(base));
    expect(consumerKey(request({ sort: base.sort, sortPrefix: prefix("desc") }))).not.toBe(
      consumerKey(withPrefix),
    );
    expect(consumerKey(request({ sort: base.sort, sortPrefix: prefix("asc") }))).toBe(
      consumerKey(withPrefix),
    );
    expect(consumerKey(request({ sort: base.sort, sortPrefix: [] }))).toBe(consumerKey(base));
  });

  test("screen and snapshot share one consumer (decision 8); print is another", () => {
    const s = request({ purpose: "screen" });
    expect(consumerKey(request({ purpose: "snapshot" }))).toBe(consumerKey(s));
    expect(consumerKey(request({ purpose: "print" }))).not.toBe(consumerKey(s));
  });

  test("Infinity maxRows makes a stable key", () => {
    const k = (m: number) => consumerKey(request({ purpose: "print", maxRows: m }));
    expect(k(Number.POSITIVE_INFINITY)).toBe(k(Number.POSITIVE_INFINITY));
    expect(k(Number.POSITIVE_INFINITY)).not.toBe(k(500));
  });

  test("sortKey is order-sensitive and unambiguous", () => {
    expect(sortKey([])).toBe("");
    expect(
      sortKey([
        { field: "a", dir: "asc" },
        { field: "b", dir: "desc" },
      ]),
    ).not.toBe(
      sortKey([
        { field: "b", dir: "desc" },
        { field: "a", dir: "asc" },
      ]),
    );
    expect(sortKey([{ field: "a,b", dir: "asc" }])).not.toBe(
      sortKey([
        { field: "a", dir: "asc" },
        { field: "b", dir: "asc" },
      ]),
    );
  });
});
