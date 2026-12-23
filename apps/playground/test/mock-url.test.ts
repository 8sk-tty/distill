// The Playground's `urlHandler` (src/mock-url.ts): generated rows for the document's url datasets, no network.
import { describe, expect, test } from "bun:test";
import sample from "../../../samples/clean/m5-url-dataset.json";
import { MOCK_URL_PREFIX, mockUrlProps } from "../src/mock-url.ts";

const url = "https://example.com/sales.json";
const str = (key: string) => ({ key, label: key, type: "string" });
const num = (key: string) => ({ key, label: key, type: "number" });
const remote = (...columns: unknown[]) => ({ type: "url", url, columns });
const docOf = (datasets: Record<string, unknown>, filters: unknown[] = []) => ({
  version: "1",
  meta: { title: "t" },
  datasets,
  filters,
  root: { id: "root", type: "grid", children: [] },
});
const filter = (id: string, field: string, rest: object = {}) => ({
  id,
  type: "select",
  bindings: [{ dataset: "a", field }],
  ...rest,
});
const rowsOf = async (doc: unknown, datasetKey: string) =>
  (
    await mockUrlProps(doc).urlHandler({
      url,
      format: "json",
      datasetKey,
      purpose: "screen",
      signal: new AbortController().signal,
    })
  ).rows;

describe("mockUrlProps", () => {
  test("allows only https://example.com/", () => {
    expect(MOCK_URL_PREFIX).toBe("https://example.com/");
    expect(mockUrlProps({}).allowedUrls).toEqual([MOCK_URL_PREFIX]);
  });

  test("rows have the dataset's columns, the same every time", async () => {
    const doc = docOf({ a: remote(str("region"), num("sales")) });
    const first = await rowsOf(doc, "a");
    expect(first).toHaveLength(12);
    expect(Object.keys(first[0]!)).toEqual(["region", "sales"]);
    expect(await rowsOf(doc, "a")).toEqual(first);
  });

  test("two datasets at one url each get their own column types", async () => {
    const doc = docOf({ a: remote(num("code")), b: remote(str("code")) });
    expect(typeof (await rowsOf(doc, "a"))[0]!.code).toBe("number");
    expect(typeof (await rowsOf(doc, "b"))[0]!.code).toBe("string");
  });

  test("a bound column holds exactly the choices of its filter: written ones, and numbers as numbers", async () => {
    const doc = docOf({ a: remote(str("city"), num("year")) }, [
      filter("city", "city", { options: ["東京", "大阪"] }),
      filter("year", "year", { options: ["2025", "2026"] }),
    ]);
    const rows = await rowsOf(doc, "a");
    expect(new Set(rows.map((r) => r.city))).toEqual(new Set(["東京", "大阪"]));
    expect(new Set(rows.map((r) => r.year))).toEqual(new Set([2025, 2026]));
  });

  test("the sample's rows hold the regions its filter takes from the inline dataset", async () => {
    const offered = new Set(sample.datasets.sales.rows.map((r) => r.region));
    expect(new Set((await rowsOf(sample, "remote")).map((r) => r.region))).toEqual(offered);
  });

  test("an inline dataset no filter binds changes nothing; every choice of a long list has a row", async () => {
    const inline = { type: "inline", columns: [str("city")], rows: [{ city: "東京" }] };
    const plain = await rowsOf(docOf({ a: remote(str("city")), i: inline }), "a");
    expect(new Set(plain.map((r) => r.city)).size).toBe(12);
    const options = Array.from({ length: 20 }, (_, i) => `c${i}`);
    const long = docOf({ a: remote(str("city")) }, [filter("city", "city", { options })]);
    expect((await rowsOf(long, "a")).map((r) => r.city)).toEqual(options);
  });

  test("a broken document or an unknown dataset rejects, and does not throw early", async () => {
    for (const doc of [null, {}, docOf({}), docOf({ a: null })])
      await expect(rowsOf(doc, "a")).rejects.toThrow();
  });
});
