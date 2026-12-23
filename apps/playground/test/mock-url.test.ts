// The Playground's `urlHandler` (src/mock-url.ts): generated rows for the document's url datasets, no network.
import { describe, expect, test } from "bun:test";
import sample from "../../../samples/clean/m5-url-dataset.json";
import { MOCK_URL_PREFIX, mockUrlProps } from "../src/mock-url.ts";

const url = "https://example.com/sales.json";
const dataset = (columns: unknown[]) => ({ type: "url", url, columns });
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
    const columns = [
      { key: "region", type: "string" },
      { key: "sales", type: "number" },
    ];
    const doc = { datasets: { a: dataset(columns) } };
    const first = await rowsOf(doc, "a");
    expect(first).toHaveLength(12);
    expect(Object.keys(first[0]!)).toEqual(["region", "sales"]);
    expect(await rowsOf(doc, "a")).toEqual(first);
  });

  test("two datasets at one url each get their own column types", async () => {
    const doc = {
      datasets: {
        a: dataset([{ key: "code", type: "number" }]),
        b: dataset([{ key: "code", type: "string" }]),
      },
    };
    expect(typeof (await rowsOf(doc, "a"))[0]!.code).toBe("number");
    expect(typeof (await rowsOf(doc, "b"))[0]!.code).toBe("string");
  });

  test("the sample's rows hold the values its filter offers (from the inline dataset), once each", async () => {
    const offered = [...new Set(sample.datasets.sales.rows.map((r) => r.region))];
    expect((await rowsOf(sample, "remote")).map((r) => r.region)).toEqual(offered);
  });

  test("an unknown dataset rejects, and a broken document does not throw early", async () => {
    const inline = { type: "inline", rows: [null, 1, { region: 2 }] };
    for (const doc of [null, {}, { datasets: { a: null } }, { datasets: { a: { type: "url" } } }])
      await expect(rowsOf(doc, "a")).rejects.toThrow();
    const doc = { datasets: { i: inline, a: dataset([{ key: "region", type: "string" }]) } };
    expect(await rowsOf(doc, "a")).toHaveLength(12);
  });
});
