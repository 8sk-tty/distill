import { describe, expect, test } from "bun:test";
import { compareSemver, DistillParseError, isCellValueValid, isSemver, parseDocument, safeParseDocument, sanitizeTableSort } from "../src/index.ts";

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

describe("review regressions", () => {
  const base = (extra: Record<string, unknown>) => ({ version: "1", meta: { title: "t" }, ...extra });
  const chart = (dataset: string) => ({ id: "c", type: "chart", dataset, props: { chartType: "bar", x: "a", series: [{ field: "b" }] } });

  test("dataset names inherited from Object.prototype are not treated as defined", () => {
    for (const name of ["constructor", "toString", "__proto__"]) {
      const r = safeParseDocument(base({ datasets: {}, root: { id: "root", type: "grid", children: [chart(name)] } }));
      expect(r.diagnostics.map((d) => d.code)).toEqual(["dataset_missing"]);
    }
  });

  test('a dataset whose key is "__proto__" is kept', () => {
    const input = JSON.parse(
      '{"version":"1","meta":{"title":"t"},"datasets":{"__proto__":{"type":"inline","columns":[{"key":"a","type":"string"},{"key":"b","type":"number"}],"rows":[]}},"root":{"id":"root","type":"grid","children":[{"id":"c","type":"chart","dataset":"__proto__","props":{"chartType":"bar","x":"a","series":[{"field":"b"}]}}]}}',
    );
    const r = safeParseDocument(input);
    expect(r.diagnostics).toEqual([]);
    if (r.success) expect(Object.hasOwn(r.document.datasets, "__proto__")).toBe(true);
  });

  test("unknown top-level keys are reported even when another envelope field is invalid", () => {
    const r = safeParseDocument(base({ $schema: 5, tpyo: 1, root: { id: "root", type: "grid", children: [] } }), { strict: true });
    expect(r.diagnostics.map((d) => d.code).sort()).toEqual(["field_dropped", "unknown_key"]);
  });

  test("a non-string value in an enum field is an error, not an unknown value", () => {
    for (const props of [{ chartType: null, x: "a", series: [{ field: "b" }] }, { chartType: 3, x: "a", series: [{ field: "b" }] }]) {
      const doc = base({
        datasets: { d: { type: "inline", columns: [{ key: "a", type: "string" }, { key: "b", type: "number" }], rows: [] } },
        root: { id: "root", type: "grid", children: [{ id: "c", type: "chart", dataset: "d", props }] },
      });
      const r = safeParseDocument(doc);
      expect(r.diagnostics.map((d) => [d.code, d.severity])).toEqual([["block_invalid", "error"]]);
    }
  });

  test("a strict-mode dataset rejected for unknown keys reports the same reason", () => {
    const doc = base({
      datasets: { d: { type: "inline", columns: [], rows: [], cache: true } },
      root: { id: "root", type: "grid", children: [] },
    });
    const r = safeParseDocument(doc, { strict: true });
    if (!r.success) throw new Error("expected success");
    const d = r.document.datasets.d;
    expect(d?.status === "invalid" && d.reason).toBe("unknown_key");
  });

  test("an invalid rendererVersion leaves rendererSatisfied undefined", () => {
    const r = safeParseDocument(base({ minRenderer: "0.2.0", root: { id: "root", type: "grid", children: [] } }), { rendererVersion: "v0.1.0" });
    expect(r.success && r.rendererSatisfied).toBeUndefined();
  });
});
