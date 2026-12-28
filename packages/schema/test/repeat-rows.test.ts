import { expect, test } from "bun:test";
import { groupReplicaRows, replicaRows } from "../src/internal.ts";

test("rows grouped once are the rows each replica is drawn from", () => {
  const rows = [{ k: "a" }, { k: 1 }, {}, { k: "a" }, { k: Number.NaN }, { k: -0 }, { k: true }];
  const of = groupReplicaRows<Record<string, unknown>>(rows, "k");
  for (const value of ["a", "b", "1", 1, 0, true, false, Number.NaN])
    expect(of(value)).toEqual(replicaRows<Record<string, unknown>>(rows, "k", value));
  expect(of("a")).toEqual([rows[0], rows[3]] as Record<string, unknown>[]);
});

test("only a row's own value groups it", () => {
  const rows = [Object.create({ k: "a" }) as Record<string, unknown>];
  expect(groupReplicaRows(rows, "k")("a")).toEqual([]);
});
