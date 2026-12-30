// Work that looks at the rows of a dataset is bounded by its cells, not by cells x blocks. Cell reads
// are counted through getters, so that the bounds do not depend on the load of the machine.
import { describe, expect, test } from "bun:test";
import type { RepeatBlock } from "../src/blocks/schemas.ts";
import { checkClaims, checkClaimsWith } from "../src/claims.ts";
import type { Dataset } from "../src/dataset.ts";
import { filtersWithOptions, hasMoreChoicesThan } from "../src/filter-choices.ts";
import type { ParsedDocument } from "../src/parse.ts";
import { expandRepeat } from "../src/repeat.ts";

// oxlint-disable-next-line typescript/no-explicit-any
type Json = any;

const ROWS = 1_000;

function counted(rows: Record<string, unknown>[]) {
  const counter = { reads: 0 };
  const proxied = rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row))
      Object.defineProperty(out, key, {
        enumerable: true,
        get: () => {
          counter.reads++;
          return value;
        },
      });
    return out;
  });
  return { rows: proxied, counter };
}

const columns = [
  { key: "region", type: "string" },
  { key: "shop", type: "number" },
  { key: "sales", type: "number" },
] as const;

const data = () =>
  counted(
    Array.from({ length: ROWS }, (_, i) => ({ region: `r${i % 40}`, shop: i, sales: i * 2 })),
  );

const inline = (rows: Record<string, unknown>[]) =>
  ({ type: "inline", columns, rows }) as unknown as Dataset;

const repeat = (props: Json): RepeatBlock =>
  ({ id: "rep", type: "repeat", dataset: "d", props }) as RepeatBlock;

describe("repeats", () => {
  test("read a column once however many there are, and count what max leaves out", () => {
    const { rows, counter } = data();
    const dataset = inline(rows);
    for (let i = 0; i < 200; i++) {
      const r = expandRepeat(repeat({ by: "region", max: 1 + (i % 3) }), dataset) as Json;
      expect(r.replicas.length).toBe(1 + (i % 3));
      expect(r.omitted).toBe(40 - r.replicas.length);
      expect(r.replicas[0].value).toBe("r0");
    }
    expect((expandRepeat(repeat({ by: "shop" }), dataset) as Json).omitted).toBe(ROWS - 24);
    expect((expandRepeat(repeat({ by: "shop" }), dataset) as Json).omitted).toBe(ROWS - 24);
    expect(counter.reads).toBeLessThanOrEqual(2 * ROWS);
  });

  test("read rows that are handed in every time, since the host may reuse the array", () => {
    const rows = [{ region: "a" }];
    const dataset = { type: "url", columns } as unknown as Dataset;
    const of = () =>
      (expandRepeat(repeat({ by: "region" }), dataset, rows) as Json).replicas.length;
    expect(of()).toBe(1);
    rows.push({ region: "b" });
    expect(of()).toBe(2);
  });

  test("tell apart one column typed two ways", () => {
    const rows = [{ day: "2026-01-01" }];
    const typed = (type: string) =>
      ({ type: "inline", columns: [{ key: "day", type }], rows }) as unknown as Dataset;
    const of = (type: string) =>
      (expandRepeat(repeat({ by: "day" }), typed(type)) as Json).replicas.length;
    expect(of("string")).toBe(1);
    expect(of("number")).toBe(0);
    expect(of("date")).toBe(1);
  });
});

const documentWith = (dataset: Json, claims: Json[] = [], filters: Json[] = []) =>
  ({
    datasets: { d: { status: "ok", dataset } },
    filters,
    root: {
      status: "ok",
      children: [],
      block: { id: "i", type: "insight", props: { summary: "s", claims } },
    },
  }) as unknown as ParsedDocument;

describe("claims", () => {
  const claim = (where: Json, value: number) => ({
    text: "t",
    dataset: "d",
    field: "sales",
    where,
    value,
  });

  test("read a where column once however many claims name it", () => {
    const { rows, counter } = data();
    const claims = Array.from({ length: 200 }, (_, i) => claim({ shop: i }, i * 2));
    expect(checkClaims(documentWith(inline(rows), claims))).toEqual([]);
    expect(counter.reads).toBeLessThanOrEqual(ROWS + claims.length);
  });

  test("read each column once even when every claim names another set of them", () => {
    const names = ["a", "b", "c", "d", "e", "f", "g"];
    const own = counted(
      Array.from({ length: ROWS }, (_, i) =>
        Object.fromEntries([...names.map((k) => [k, i % 3]), ["sales", i]]),
      ),
    );
    const typed = [...names, "sales"].map((key) => ({ key, type: "number" }));
    // Every non-empty set of the seven columns, each matching a third of the rows.
    const claims = Array.from({ length: 127 }, (_, n) =>
      claim(
        Object.fromEntries(names.filter((_, bit) => ((n + 1) >> bit) & 1).map((k) => [k, 0])),
        0,
      ),
    );
    const document = documentWith({ type: "inline", columns: typed, rows: own.rows }, claims);
    expect(checkClaims(document).every((d) => d.code === "claim_row_not_found")).toBe(true);
    expect(own.counter.reads).toBeLessThanOrEqual(names.length * ROWS);
  });

  test("count and find rows as a scan of every row would", () => {
    const names = ["flag", "few", "many"];
    const rows = Array.from({ length: ROWS }, (_, i) => ({
      flag: i % 2 === 0,
      few: i % 5 === 4 ? null : i % 5,
      many: i % 97,
      sales: i,
    }));
    const typed = [...names, "sales"].map((key) => ({ key, type: "number" }));
    const pools: Json[][] = [
      [true, false],
      [0, 3, null, 9],
      [0, 96, 42],
    ];
    const claims: Json[] = [];
    for (let mask = 1; mask < 8; mask++)
      for (let pick = 0; pick < 12; pick++) {
        const where = names.flatMap((name, c) =>
          (mask >> c) & 1 ? [[name, pools[c]![pick % pools[c]!.length]]] : [],
        );
        claims.push(claim(Object.fromEntries(where), -1));
      }
    const expected = claims.map((c) => {
      const found = rows.filter((row: Json) =>
        Object.entries(c.where).every(([k, v]) => row[k] === v),
      );
      if (found.length === 1) return `the data says ${found[0]!.sales} `;
      return found.length === 0 ? "No row has " : `${found.length} rows have `;
    });
    const messages = checkClaims(
      documentWith({ type: "inline", columns: typed, rows }, claims),
    ).map((d) => d.message);
    expect(messages.length).toBe(claims.length);
    messages.forEach((m, i) => expect(m).toContain(expected[i]!));
  });

  test("find the same rows whatever order the columns are written in", () => {
    const { rows, counter } = data();
    const claims = [
      claim({ region: "r1", shop: 1 }, 2),
      claim({ shop: 41, region: "r1" }, 82),
      claim({ shop: 41, region: "r2" }, 82),
      claim({ region: "r1" }, 2),
      claim({ shop: "1" }, 2),
      claim({ region: "r1", shop: 1 }, 3),
    ];
    const found = checkClaims(documentWith({ type: "url", columns }, claims), {
      d: rows as Record<string, number>[],
    });
    expect(found.map((d) => `${d.code} ${d.path.at(-1)}`)).toEqual([
      "claim_row_not_found 2",
      "claim_row_not_found 3",
      "claim_row_not_found 4",
      "claim_mismatch 5",
    ]);
    expect(found[1]?.message).toContain("25 rows have");
    // The two where columns, and the field of each claim that has its row.
    expect(counter.reads).toBeLessThanOrEqual(4 * ROWS + claims.length);
  });

  test("read the rows once over many checks that share an index, and anew without one", () => {
    const claims = [claim({ region: "r1" }, 2)];
    const reads = (check: (document: ParsedDocument) => unknown, times: number) => {
      const { rows, counter } = data();
      const document = documentWith(inline(rows), claims);
      for (let i = 0; i < times; i++) check(document);
      return counter.reads;
    };
    const sharing = () => {
      const index = new Map();
      return (document: ParsedDocument) => checkClaimsWith(index, document);
    };
    // Each check still reads the field of the row it found.
    expect(reads(sharing(), 10)).toBeLessThanOrEqual(reads(sharing(), 1) + 9);
    expect(reads(checkClaims, 10)).toBe(10 * reads(checkClaims, 1));
  });

  test("keep a null, a missing cell and the text of them apart", () => {
    const rows = [
      { region: null, sales: 1 },
      { region: "null", sales: 2 },
      { sales: 3 },
      { region: undefined, sales: 4 },
    ];
    const claims = [claim({ region: "null" }, 2), claim({ region: null }, 1)];
    const found = checkClaims(documentWith(inline(rows), claims));
    // The null and the missing cell are both null; an undefined one is neither.
    expect(found.map((d) => d.message)).toEqual([
      'Insight "i": 2 rows have region = null; exactly one is needed',
    ]);
  });
});

describe("filter choices", () => {
  const select = (bindings: number, field: string): Json => ({
    id: field,
    type: "multi_select",
    bindings: Array.from({ length: bindings }, () => ({ dataset: "d", field })),
  });

  test("read a column once however many bindings name it", () => {
    const { rows, counter } = data();
    const filters = [select(200, "region"), select(200, "region")];
    const document = documentWith(inline(rows), [], filters);
    for (const filter of filters)
      expect(hasMoreChoicesThan(filter, document.datasets, 1_000)).toBe(false);
    expect((filtersWithOptions(document) as Json)[1].options.length).toBe(40);
    expect(counter.reads).toBeLessThanOrEqual(ROWS);
  });

  test("still say when there are too many", () => {
    const { rows } = data();
    const document = documentWith(inline(rows), [], []);
    expect(hasMoreChoicesThan(select(1, "region"), document.datasets, 39)).toBe(true);
    expect(hasMoreChoicesThan(select(1, "region"), document.datasets, 40)).toBe(false);
  });
});
