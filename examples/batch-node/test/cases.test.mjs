// The rules both samples follow: one table of cases, run against each of them.
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { data, file, NODE_DIR, python, readJson, run, temp } from "./helpers.mjs";

const SAMPLES = [
  ["batch-node", (args) => run("node", [join(NODE_DIR, "build.mjs"), ...args])],
  ["batch-python", python],
];

const CSV = data("sales.csv");
const [HEAD, ...ROWS] = CSV.trimEnd().split("\n");
const CLAIMS = JSON.parse(data("claims.json"));

/** claims.json with the claim on the March sales of the north changed. */
const north = (change) =>
  JSON.stringify(CLAIMS.map((claim, i) => (i === 2 ? { ...claim, ...change } : claim)));
const without = (key) => north({ [key]: undefined });
/** The data differs by 1000 from what the text says. */
const OFF_BY_1000 = CSV.replace("810000", "809000");
const february = (month) => CSV.replace("2026-02-01", month);

const REJECTED = [
  ["a month with slashes", { csv: february("2026/04/01") }, "line 3: month"],
  ["an empty month", { csv: february("") }, "line 3: month"],
  ["a date that does not exist", { csv: february("2026-02-30") }, "line 3: month"],
  ["a month that does not exist", { csv: february("2026-13-01") }, "line 3: month"],
  ["a day other than the first", { csv: february("2026-02-02") }, "line 3: month"],
  [
    "rows with the newest first",
    { csv: `${[HEAD, ...ROWS.toReversed()].join("\n")}\n` },
    "line 3: month is not after",
  ],
  ["a month twice", { csv: `${CSV}${ROWS[2]}\n` }, "line 5: month is not after"],
  [
    "a tolerance that is too small",
    { csv: OFF_BY_1000, claims: north({ tolerance: 999 }) },
    "claim_mismatch",
  ],
  [
    "an unknown claim key",
    { claims: north({ tolerence: 1 }) },
    'claim 3 has an unknown key "tolerence"',
  ],
  ["a claim without month", { claims: without("month") }, 'claim 3 lacks "month"'],
  ["a claim without field", { claims: without("field") }, 'claim 3 lacks "field"'],
  ["a claim without value", { claims: without("value") }, 'claim 3 lacks "value"'],
  ["claims that are not a list", { claims: "{}" }, "expected a list of claims"],
  ["a claim that is not an object", { claims: "[1]" }, "claim 1 is not an object"],
];

/** Inputs that make a run fail after an earlier run has left a document. */
const STALE = [
  ["an invalid cell", { csv: CSV.replace("980000", "n/a") }],
  ["a claim mismatch", { csv: CSV.replace("810000", "800000") }],
  ["an insight file that is not JSON", { insight: "{" }],
  ["a CSV file that does not exist", { csv: null }],
];

/** Whether the KPI has a comparison with the previous month. */
const COMPARED = [
  ["the month before", {}, true],
  [
    "December before January",
    { csv: `${HEAD}\n2025-12-01,1,2,3\n2026-01-01,2,3,4\n`, claims: "[]" },
    true,
  ],
  ["a missing month", { csv: `${CSV}2026-05-01,1,2,3\n` }, false],
  ["a negative previous total", { csv: CSV.replace("1350000", "-9000000") }, false],
  ["a previous total of zero", { csv: CSV.replace("1350000", "-1730000") }, false],
];

/** Writes the changed inputs into `dir`; a null content names a file that does not exist. */
function inputs(dir, changes) {
  const names = { csv: "sales.csv", insight: "insight.json", claims: "claims.json" };
  return Object.entries(changes).flatMap(([option, content]) => [
    `--${option}`,
    content === null ? join(dir, "missing") : file(dir, names[option], content),
  ]);
}

describe.each(SAMPLES)("%s", (_sample, build) => {
  function start(changes, out = join(temp(), "document.json")) {
    return { out, ...build([...inputs(temp(), changes), "--out", out]) };
  }

  test.each(REJECTED)("rejects %s", (_, changes, expected) => {
    const result = start(changes);
    expect(result.output).toContain(expected);
    expect(result.exitCode).toBe(1);
    expect(existsSync(result.out)).toBe(false);
  });

  test.each(STALE)("removes the old document on %s", (_, changes) => {
    const out = file(temp(), "document.json", "old");
    expect(start(changes, out).exitCode).toBe(1);
    expect(existsSync(out)).toBe(false);
  });

  test.each(COMPARED)("compares with the previous month: %s", (_, changes, compared) => {
    const result = start(changes);
    expect(result.exitCode).toBe(0);
    const [kpi] = readJson(result.out).root.children;
    expect("comparisons" in kpi.props.items[0]).toBe(compared);
  });

  test("passes the tolerance of a claim on", () => {
    const result = start({ csv: OFF_BY_1000, claims: north({ tolerance: 1000 }) });
    expect(result.exitCode).toBe(0);
    const { claims } = readJson(result.out).root.children[1].props;
    expect(claims[2].tolerance).toBe(1000);
    expect("tolerance" in claims[0]).toBe(false);
  });

  test("writes through a temporary file beside the target and leaves none behind", () => {
    const dir = temp();
    expect(start({}, join(dir, "document.json")).exitCode).toBe(0);
    expect(readdirSync(dir)).toEqual(["document.json"]);

    // A directory where the temporary file belongs: the run fails instead of writing around it.
    const blocked = temp();
    mkdirSync(join(blocked, "document.json.tmp"));
    const result = start({}, join(blocked, "document.json"));
    expect(result.exitCode).toBe(1);
    expect(existsSync(result.out)).toBe(false);
  });
});
