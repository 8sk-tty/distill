/** R4 (rev 3 M1): the one owner of a table's effective sort, including the group prefix. */
import { describe, expect, test } from "bun:test";
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { resolveEffectiveSort } from "../src/data/sort.ts";
import type { SortSpec } from "../src/types.ts";

type AnyBlock = OkBlockNode["block"];

const cols = ["region", "month", "amount", "note"].map((key) => ({ key }));

const table = (props: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  ({ id: "t", type: "table", dataset: "d", props, ...extra }) as unknown as AnyBlock;

const asc = (field: string): SortSpec => ({ field, dir: "asc" });
const desc = (field: string): SortSpec => ({ field, dir: "desc" });

describe("resolveEffectiveSort: user part", () => {
  test("state wins over defaultSort, defaultSort over transform.sort", () => {
    const block = table({ defaultSort: [asc("month")] }, { transform: { sort: [asc("note")] } });
    expect(resolveEffectiveSort(block, cols, [desc("amount")], "inline").user).toEqual([
      desc("amount"),
    ]);
    expect(resolveEffectiveSort(block, cols, undefined, "inline").user).toEqual([asc("month")]);
    const onlyTransform = table({}, { transform: { sort: [asc("note")] } });
    expect(resolveEffectiveSort(onlyTransform, cols, undefined, "inline").user).toEqual([
      asc("note"),
    ]);
  });

  test("an empty state array is a choice: it wins over defaultSort (existing semantics)", () => {
    const block = table({ defaultSort: [asc("month")] });
    expect(resolveEffectiveSort(block, cols, [], "inline").user).toEqual([]);
  });

  test("the transform.sort tail applies to inline datasets only", () => {
    const block = table({}, { transform: { sort: [asc("note")] } });
    expect(resolveEffectiveSort(block, cols, undefined, "ref").user).toEqual([]);
    expect(resolveEffectiveSort(block, cols, undefined, "url").user).toEqual([]);
    expect(resolveEffectiveSort(block, cols, undefined, "inline").user).toEqual([asc("note")]);
  });

  test("the user part is sanitized against the displayed columns", () => {
    const block = table({ columns: ["region", "amount"] });
    expect(
      resolveEffectiveSort(block, cols, [asc("note"), desc("amount"), asc("amount")], "inline")
        .user,
    ).toEqual([desc("amount")]);
  });

  test("displayed columns: props.columns, else transform.pick, else every column", () => {
    const picked = table({}, { transform: { pick: ["region", "month"] } });
    expect(
      resolveEffectiveSort(picked, cols, [asc("amount"), asc("month")], "inline").user,
    ).toEqual([asc("month")]);
    const explicit = table({ columns: ["amount"] }, { transform: { pick: ["region", "month"] } });
    expect(
      resolveEffectiveSort(explicit, cols, [asc("amount"), asc("month")], "inline").user,
    ).toEqual([asc("amount")]);
    expect(resolveEffectiveSort(table(), cols, [asc("note")], "inline").user).toEqual([
      asc("note"),
    ]);
    // an empty `columns` / `pick` array does not hide everything
    expect(
      resolveEffectiveSort(table({ columns: [] }), cols, [asc("note")], "inline").user,
    ).toEqual([asc("note")]);
  });
});

describe("resolveEffectiveSort: group prefix", () => {
  test("groupBy gives the prefix; dir defaults to asc", () => {
    const g = resolveEffectiveSort(
      table({ groupBy: { field: "region" } }),
      cols,
      undefined,
      "inline",
    );
    expect(g.prefix).toEqual([asc("region")]);
    expect(g.user).toEqual([]);
    const d = resolveEffectiveSort(
      table({ groupBy: { field: "region", dir: "desc" } }),
      cols,
      undefined,
      "inline",
    );
    expect(d.prefix).toEqual([desc("region")]);
  });

  test("the group field may be a column that is not displayed", () => {
    const block = table({ columns: ["month", "amount"], groupBy: { field: "region" } });
    expect(resolveEffectiveSort(block, cols, [asc("amount")], "inline")).toEqual({
      prefix: [asc("region")],
      user: [asc("amount")],
    });
  });

  test("a group field that is not a dataset column gives no prefix", () => {
    const block = table({ groupBy: { field: "nope" } });
    expect(resolveEffectiveSort(block, cols, undefined, "inline").prefix).toEqual([]);
  });

  test("the prefix applies to ref datasets too, and does not change the user part", () => {
    const block = table({ groupBy: { field: "region" }, defaultSort: [desc("amount")] });
    expect(resolveEffectiveSort(block, cols, undefined, "ref")).toEqual({
      prefix: [asc("region")],
      user: [desc("amount")],
    });
  });
});

describe("resolveEffectiveSort: other blocks and defaults", () => {
  test("non-table blocks have no sort and no prefix", () => {
    const chart = { id: "c", type: "chart", dataset: "d", props: {} } as unknown as AnyBlock;
    expect(resolveEffectiveSort(chart, cols, [asc("month")], "inline")).toEqual({
      prefix: [],
      user: [],
    });
  });

  test("an omitted dataset kind is treated like inline (block-only computation)", () => {
    const block = table({}, { transform: { sort: [asc("note")] } });
    expect(resolveEffectiveSort(block, cols, undefined).user).toEqual([asc("note")]);
  });

  test("the input state array is not mutated", () => {
    const state = [asc("note"), asc("amount")];
    resolveEffectiveSort(table({ columns: ["amount"] }), cols, state, "inline");
    expect(state).toEqual([asc("note"), asc("amount")]);
  });
});
