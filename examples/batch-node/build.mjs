// Aggregated CSV + saved insight text → a Distill document, validated in strict mode.
// node build.mjs [--csv <file>] [--insight <file>] [--claims <file>] [--out <file>]
// examples/batch-python/build.py writes the same document; change both together.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { check } from "./check.mjs";

const HERE = import.meta.dirname;
const REGIONS = [
  ["east", "東日本"],
  ["west", "西日本"],
  ["north", "北日本"],
];
const HEADER = ["month", ...REGIONS.map(([key]) => key)];
const YEN = { style: "currency", maximumFractionDigits: 0 };

/** Enough for this sample: no value contains a comma, and there are no quotes. */
function readCsv(file) {
  const lines = readFileSync(file, "utf8")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/);
  if (lines[0] !== HEADER.join(",")) throw new Error(`${file}: expected ${HEADER.join(",")}`);
  return lines.slice(1).flatMap((line, i) => {
    if (line === "") return [];
    const values = line.split(",");
    if (values.length !== HEADER.length) {
      throw new Error(`${file}: line ${i + 2} has ${values.length} values, not ${HEADER.length}`);
    }
    const row = HEADER.map((key, n) => [key, cell(`${file}: line ${i + 2}`, key, values[n])]);
    return [Object.fromEntries(row)];
  });
}

/** Checked here: validation does not compare the cells of a dataset with its column types. */
function cell(where, key, text) {
  if (text === "") return null;
  if (key === "month") return text;
  if (!/^-?[0-9]+(\.[0-9]+)?$/.test(text)) throw new Error(`${where}: ${key} is not a number`);
  return Number(text);
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${file}: ${error.message}`, { cause: error });
  }
}

/** The sales of all regions in one month; null when a region has no number. */
function total(row) {
  let sum = 0;
  for (const [key] of REGIONS) {
    if (typeof row?.[key] !== "number") return null; // an empty cell, or no row
    sum += row[key];
  }
  return sum;
}

function buildDocument(rows, insight, claims) {
  const current = total(rows.at(-1));
  const previous = total(rows.at(-2));
  const item = { label: "今月の売上", value: current, format: YEN };
  if (current !== null && previous) {
    item.comparisons = [
      {
        label: "前月比",
        value: (current - previous) / previous,
        kind: "relative",
        format: { style: "percent", maximumFractionDigits: 1 },
      },
    ];
  }
  const series = REGIONS.map(([field]) => ({ field }));
  return {
    version: "1",
    minRenderer: "0.6.0",
    meta: {
      title: "地域別の売上",
      locale: "ja-JP",
      currency: "JPY",
      timezone: "Asia/Tokyo",
    },
    datasets: {
      sales: {
        type: "inline",
        columns: [
          { key: "month", label: "月", type: "date" },
          ...REGIONS.map(([key, label]) => ({ key, label, type: "number", format: YEN })),
        ],
        rows,
      },
    },
    root: {
      id: "root",
      type: "grid",
      children: [
        { id: "total", type: "kpi_grid", props: { items: [item] } },
        {
          id: "insight",
          type: "insight",
          // The text is what an LLM wrote; the claims are the numbers it states, checked here
          // against the data.
          props: {
            ...insight,
            reviewStatus: "ai",
            claims: claims.map(({ text, month, field, value }) => ({
              text,
              dataset: "sales",
              where: { month },
              field,
              value,
            })),
          },
        },
        {
          id: "chart",
          type: "chart",
          title: "地域別の売上の推移",
          dataset: "sales",
          props: { chartType: "bar", x: "month", series, stacked: true },
        },
        { id: "table", type: "table", title: "明細", dataset: "sales", props: {} },
      ],
    },
  };
}

try {
  const { values } = parseArgs({
    options: {
      csv: { type: "string", default: join(HERE, "data/sales.csv") },
      insight: { type: "string", default: join(HERE, "data/insight.json") },
      claims: { type: "string", default: join(HERE, "data/claims.json") },
      out: { type: "string", default: join(HERE, "out/document.json") },
    },
  });
  const document = buildDocument(
    readCsv(values.csv),
    readJson(values.insight),
    readJson(values.claims),
  );
  // An invalid document is not written, so that the next step of a batch cannot pick it up.
  if (check(document)) {
    mkdirSync(dirname(values.out), { recursive: true });
    writeFileSync(values.out, `${JSON.stringify(document, null, 2)}\n`);
    console.log(`OK ${values.out}`);
  } else {
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
