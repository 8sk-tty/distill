// The Playground's `urlHandler` (src/mock-url.ts): generated rows for the document's url datasets, no network.
import { describe, expect, test } from "bun:test";
import { MOCK_URL_PREFIX, mockUrlProps } from "../src/mock-url.ts";

const url = "https://example.com/sales.json";
const region = { key: "region", label: "Region", type: "string" };
const sales = { key: "sales", label: "Sales", type: "number" };
const dataset = (columns: unknown[], at = url) => ({ type: "url", url: at, columns });
const request = (at: string) => ({
  url: at,
  format: "json" as const,
  datasetKey: "a",
  purpose: "screen" as const,
  signal: new AbortController().signal,
});

describe("mockUrlProps", () => {
  test("allows only https://example.com/", () => {
    expect(MOCK_URL_PREFIX).toBe("https://example.com/");
    expect(mockUrlProps({}).allowedUrls).toEqual([MOCK_URL_PREFIX]);
  });

  test("rows have the columns of the datasets with that url, the same every time", async () => {
    const doc = { datasets: { a: dataset([region]), b: dataset([sales]) } };
    const first = await mockUrlProps(doc).urlHandler(request(url));
    expect(first.rows.length).toBeGreaterThan(0);
    expect(Object.keys(first.rows[0]!)).toEqual(["region", "sales"]);
    expect(typeof first.rows[0]!.sales).toBe("number");
    expect(await mockUrlProps(doc).urlHandler(request(url))).toEqual(first);
  });

  test("the url is compared as the parser writes it", async () => {
    const doc = { datasets: { a: dataset([region], "HTTPS://Example.com:443/sales.json") } };
    const { rows } = await mockUrlProps(doc).urlHandler(request(url));
    expect(rows.length).toBeGreaterThan(0);
  });

  test("a url no dataset has rejects, and a broken document does not throw early", async () => {
    for (const doc of [null, {}, { datasets: { a: null, b: { type: "url", url: "not a url" } } }])
      await expect(mockUrlProps(doc).urlHandler(request(url))).rejects.toThrow();
  });
});
