import { describe, expect, test } from "bun:test";
import { compareSemver, isCellValueValid, isSemver, parseDocument, DistillParseError, sanitizeTableSort } from "../src/index.ts";

describe("semver", () => {
  test("validates", () => {
    expect(isSemver("0.1.0")).toBe(true);
    expect(isSemver("1.2.3-beta.1")).toBe(true);
    expect(isSemver("1.2")).toBe(false);
    expect(isSemver("v1.2.3")).toBe(false);
  });
  test("compares", () => {
    expect(compareSemver("0.1.5", "0.2.0")).toBe(-1);
    expect(compareSemver("1.0.0", "1.0.0")).toBe(0);
    expect(compareSemver("1.0.0", "1.0.0-rc.1")).toBe(1);
    expect(compareSemver("1.0.0-alpha", "1.0.0-alpha.1")).toBe(-1);
    expect(compareSemver("1.0.0-alpha.2", "1.0.0-alpha.10")).toBe(-1);
    expect(compareSemver("0.10.0", "0.9.9")).toBe(1);
  });
});

describe("isCellValueValid", () => {
  test("null is always a valid (missing) value", () => {
    for (const t of ["string", "number", "boolean", "date", "datetime"] as const) expect(isCellValueValid(t, null)).toBe(true);
  });
  test("checks each column type", () => {
    expect(isCellValueValid("number", 1.5)).toBe(true);
    expect(isCellValueValid("number", "1")).toBe(false);
    expect(isCellValueValid("string", "a")).toBe(true);
    expect(isCellValueValid("boolean", false)).toBe(true);
    expect(isCellValueValid("date", "2026-02-28")).toBe(true);
    expect(isCellValueValid("date", "2026-02-30")).toBe(false);
    expect(isCellValueValid("date", "2026-02-28T00:00:00Z")).toBe(false);
    expect(isCellValueValid("datetime", "2026-02-28T09:00:00+09:00")).toBe(true);
    expect(isCellValueValid("datetime", "2026-02-28T09:00:00")).toBe(false);
  });
});

describe("sanitizeTableSort", () => {
  test("drops unknown, duplicate and hidden fields", () => {
    const r = sanitizeTableSort(["a", "b"], [
      { field: "a", dir: "asc" },
      { field: "a", dir: "desc" },
      { field: "zzz", dir: "asc" },
      { field: "b", dir: "desc" },
    ]);
    expect(r.sort).toEqual([{ field: "a", dir: "asc" }, { field: "b", dir: "desc" }]);
    expect(r.removed).toEqual(["a", "zzz"]);
  });
});

describe("parseDocument", () => {
  test("returns the parsed document", () => {
    const doc = parseDocument({ version: "1", meta: { title: "t" }, root: { id: "root", type: "grid", children: [] } });
    expect(doc.meta.title).toBe("t");
    expect(doc.root.status).toBe("ok");
  });
  test("throws DistillParseError on fatal errors only", () => {
    expect(() => parseDocument({ version: "2" })).toThrow(DistillParseError);
    expect(() => parseDocument({ version: "1", meta: { title: "t" }, root: { id: "root", type: "nope", children: [] } })).not.toThrow();
  });
});
