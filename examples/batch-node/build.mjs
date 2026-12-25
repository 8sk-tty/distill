// Aggregated CSV + saved insight text → a Distill document, validated in strict mode.
// The --out file of an earlier run is removed first, so a failed run leaves no document.
// node build.mjs [--csv <file>] [--insight <file>] [--claims <file>] [--out <file>]
// examples/batch-python/build.py writes the same document; change both together.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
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
/** A month is written as its first day. */
const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])-01$/;
const CLAIM_KEYS = ["text", "month", "field", "value", "tolerance"];

/** Enough for this sample: no value contains a comma, and there are no quotes. */
function readCsv(file) {
  const lines = readFileSync(file, "utf8")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/);
  if (lines[0] !== HEADER.join(",")) throw new Error(`${file}: expected ${HEADER.join(",")}`);
  let last = "";
  return lines.slice(1).flatMap((line, i) => {
    if (line === "") return [];
    const values = line.split(",");
    if (values.length !== HEADER.length) {
      throw new Error(`${file}: line ${i + 2} has ${values.length} values, not ${HEADER.length}`);
    }
    const row = HEADER.map((key, n) => [key, cell(`${file}: line ${i + 2}`, key, values[n])]);
    const month = row[0][1];
    if (month <= last) throw new Error(`${file}: line ${i + 2}: month is not after the one above`);
    last = month;
    return [Object.fromEntries(row)];
  });
}

/** Checked here: validation does not compare the cells of a dataset with its column types. */
function cell(where, key, text) {
  if (key === "month") {
    if (!MONTH.test(text)) throw new Error(`${where}: month is not YYYY-MM-01`);
    return text;
  }
  if (text === "") return null;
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

/** The claims as the insight block takes them; a mistyped key must not be dropped silently. */
function readClaims(file) {
  const claims = readJson(file);
  if (!Array.isArray(claims)) throw new Error(`${file}: expected a list of claims`);
  return claims.map((claim, i) => {
    const where = `${file}: claim ${i + 1}`;
    if (claim === null || typeof claim !== "object" || Array.isArray(claim)) {
      throw new Error(`${where} is not an object`);
    }
    const unknown = Object.keys(claim).find((key) => !CLAIM_KEYS.includes(key));
    if (unknown !== undefined) throw new Error(`${where} has an unknown key "${unknown}"`);
    const missing = ["month", "field", "value"].find((key) => !Object.hasOwn(claim, key));
    if (missing !== undefined) throw new Error(`${where} lacks "${missing}"`);
    const { month, ...rest } = claim;
    return { ...rest, dataset: "sales", where: { month } };
  });
}

/** Counts months, so that the month before is one less. */
const monthNumber = (date) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));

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
  const [before, latest] = [rows.at(-2), rows.at(-1)];
  const current = total(latest);
  // Only the calendar month before is compared with: a month may be missing.
  const adjacent = before && monthNumber(latest.month) - monthNumber(before.month) === 1;
  const previous = adjacent ? total(before) : null;
  const item = { label: "今月の売上", value: current, format: YEN };
  if (current !== null && previous > 0) {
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
          props: { ...insight, reviewStatus: "ai", claims },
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
  rmSync(values.out, { force: true });
  const document = buildDocument(
    readCsv(values.csv),
    readJson(values.insight),
    readClaims(values.claims),
  );
  // An invalid document is not written, so that the next step of a batch cannot pick it up.
  if (check(document)) {
    mkdirSync(dirname(values.out), { recursive: true });
    // Renamed into place, so that nobody reads a half-written document.
    const draft = `${values.out}.tmp`;
    try {
      writeFileSync(draft, `${JSON.stringify(document, null, 2)}\n`);
      renameSync(draft, values.out);
    } finally {
      rmSync(draft, { force: true });
    }
    console.log(`OK ${values.out}`);
  } else {
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
