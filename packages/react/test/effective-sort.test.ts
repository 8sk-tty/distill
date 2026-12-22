/** R4 (rev 3 M1): the one owner of a table's effective sort, including the group prefix. */
import { describe, expect, test } from "bun:test";
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { joinEffectiveSort, resolveEffectiveSort } from "../src/data/sort.ts";
import { nextSort } from "../src/blocks/table/logic.ts";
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
    const explicit = table({ columns: ["month"] }, { transform: { pick: ["region", "month"] } });
    expect(
      resolveEffectiveSort(explicit, cols, [asc("amount"), asc("region"), asc("month")], "inline")
        .user,
    ).toEqual([asc("month")]);
    expect(resolveEffectiveSort(table(), cols, [asc("note")], "inline").user).toEqual([
      asc("note"),
    ]);
    // an empty `columns` / `pick` array does not hide everything
    expect(
      resolveEffectiveSort(table({ columns: [] }), cols, [asc("note")], "inline").user,
    ).toEqual([asc("note")]);
  });
});

// The schema parser applies the same rule to the table's displayed columns (parse.ts, table case):
// base = non-empty `transform.pick`, else every dataset key; `props.columns` keys outside the
// base are dropped; nothing left of `props.columns` means the base is displayed.
describe("resolveEffectiveSort: props.columns is checked against transform.pick", () => {
  const pick = { transform: { pick: ["region", "month"] } };

  test("a column that pick hides is dropped from state.sort, even when props.columns names it", () => {
    const block = table({ columns: ["amount", "month"] }, pick);
    expect(resolveEffectiveSort(block, cols, [asc("amount"), asc("month")], "inline").user).toEqual(
      [asc("month")],
    );
    // `region` is picked but `props.columns` does not show it
    expect(resolveEffectiveSort(block, cols, [asc("region")], "inline").user).toEqual([]);
  });

  test("a column that pick hides is dropped from defaultSort, like the parser does", () => {
    const block = table({ defaultSort: [asc("amount"), desc("region")] }, pick);
    expect(resolveEffectiveSort(block, cols, undefined, "inline").user).toEqual([desc("region")]);
  });

  test("when nothing of props.columns survives, the picked columns are displayed (not all)", () => {
    const block = table({ columns: ["amount", "note"] }, pick);
    expect(
      resolveEffectiveSort(block, cols, [asc("amount"), asc("month"), asc("region")], "inline")
        .user,
    ).toEqual([asc("month"), asc("region")]);
  });

  test("with no pick, a props.columns key that is not a dataset column is dropped too", () => {
    const some = table({ columns: ["bogus", "amount"] });
    expect(
      resolveEffectiveSort(some, cols, [asc("bogus"), asc("amount"), asc("note")], "inline").user,
    ).toEqual([asc("amount")]);
    // none of them is a dataset column: every column is displayed
    const none = table({ columns: ["bogus"] });
    expect(resolveEffectiveSort(none, cols, [asc("note")], "inline").user).toEqual([asc("note")]);
  });

  test("an empty pick is no pick", () => {
    const block = table({}, { transform: { pick: [] } });
    expect(resolveEffectiveSort(block, cols, [asc("note")], "inline").user).toEqual([asc("note")]);
  });

  test("ref / url datasets ignore pick for props.columns as well", () => {
    const block = table({ columns: ["amount", "note"] }, pick);
    expect(resolveEffectiveSort(block, cols, [asc("amount"), asc("month")], "ref").user).toEqual([
      asc("amount"),
    ]);
    // a url dataset declares no columns: props.columns is taken as given
    expect(resolveEffectiveSort(block, [], [asc("amount"), asc("month")], "url").user).toEqual([
      asc("amount"),
    ]);
  });
});

describe("resolveEffectiveSort: ref / url blocks ignore transform.pick", () => {
  test("a ref table with pick still sorts by any column it shows", () => {
    // `pick` is ignored by a ref dataset: every column is shown, so a click on `month` counts
    const block = table({}, { transform: { pick: ["region"] } });
    expect(resolveEffectiveSort(block, cols, [asc("month")], "ref").user).toEqual([asc("month")]);
    expect(resolveEffectiveSort(block, cols, [asc("month")], "url").user).toEqual([asc("month")]);
  });

  test("an inline table with pick limits the sort to the picked columns", () => {
    const block = table({}, { transform: { pick: ["region"] } });
    expect(resolveEffectiveSort(block, cols, [asc("month")], "inline").user).toEqual([]);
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

describe("resolveEffectiveSort: sorting by the group column", () => {
  const grouped = table({ groupBy: { field: "region" } });

  test("the user's direction on the group field wins for the prefix", () => {
    const r = resolveEffectiveSort(grouped, cols, [desc("region")], "inline");
    expect(r.prefix).toEqual([desc("region")]);
    // the user part keeps the click: the header arrow and the next click read it
    expect(r.user).toEqual([desc("region")]);
  });

  test("the user's direction wins over groupBy.dir", () => {
    const block = table({ groupBy: { field: "region", dir: "desc" } });
    expect(resolveEffectiveSort(block, cols, [asc("region")], "inline").prefix).toEqual([
      asc("region"),
    ]);
  });

  test("a sort by another field leaves the prefix alone", () => {
    const block = table({ groupBy: { field: "region", dir: "desc" } });
    expect(resolveEffectiveSort(block, cols, [asc("month")], "inline").prefix).toEqual([
      desc("region"),
    ]);
  });

  test("only the first sort field counts: a later group field does not change the prefix", () => {
    const r = resolveEffectiveSort(grouped, cols, [asc("month"), desc("region")], "inline");
    expect(r.prefix).toEqual([asc("region")]);
  });

  test("clicks on the group header go asc, desc, none, and the rows follow", () => {
    let state: SortSpec[] | undefined = undefined;
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      const before = resolveEffectiveSort(grouped, cols, state, "inline");
      state = nextSort(before.user, "region");
      const after = resolveEffectiveSort(grouped, cols, state, "inline");
      seen.push(`${after.prefix[0]?.dir}|${after.user[0]?.dir ?? "none"}`);
    }
    // click 3 clears the user sort: the group falls back to groupBy.dir (asc)
    expect(seen).toEqual(["asc|asc", "desc|desc", "asc|none"]);
  });
});

describe("joinEffectiveSort", () => {
  test("prefix first, then the user part without a field the prefix already has", () => {
    expect(joinEffectiveSort([desc("region")], [desc("region"), asc("month")])).toEqual([
      desc("region"),
      asc("month"),
    ]);
    expect(joinEffectiveSort([asc("region")], [asc("month")])).toEqual([
      asc("region"),
      asc("month"),
    ]);
  });

  test("with no prefix the user part is returned as it is", () => {
    expect(joinEffectiveSort([], [asc("month")])).toEqual([asc("month")]);
    expect(joinEffectiveSort(undefined, [])).toEqual([]);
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

describe("resolveEffectiveSort: sparkline sources are hidden columns", () => {
  const spark = { key: "trend", columns: ["month", "amount"] };
  const sorted = (props: Record<string, unknown>, kind: "inline" | "url" = "inline") =>
    resolveEffectiveSort(
      table({ sparklines: [spark], ...props }),
      kind === "url" ? [] : cols,
      [asc("amount"), asc("trend"), asc("region")],
      kind,
    ).user;

  test("without props.columns a source column takes no sort", () => {
    expect(sorted({})).toEqual([asc("region")]);
  });
  test("props.columns that empties falls back to the same columns", () => {
    expect(sorted({ columns: ["nope"] })).toEqual([asc("region")]);
  });
  test("a source column that props.columns lists is shown and sortable", () => {
    expect(sorted({ columns: ["amount", "trend"] })).toEqual([asc("amount")]);
  });
  test("props.columns with sparklines only leaves nothing to sort", () => {
    expect(sorted({ columns: ["trend"] })).toEqual([]);
  });
  test("a sparkline of a url dataset takes no sort", () => {
    expect(sorted({ columns: ["region", "trend"] }, "url")).toEqual([asc("region")]);
  });
});
