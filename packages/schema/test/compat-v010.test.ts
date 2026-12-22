// Forward compatibility (ADR 0002 A-6): the parser shipped as v0.1.0 accepts every sample added after
// it. `fixtures/v0.1.0/` is the built v0.1.0 package (see its README). The import is static, so a
// missing build fails this file instead of skipping it.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { withoutPending } from "../../../samples/pending.ts";
import { safeParseDocument } from "./fixtures/v0.1.0/index.js";

const ROOT = join(import.meta.dir, "../../../samples");
const manifest = withoutPending(
  JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8")) as {
    clean: Record<string, { pending?: boolean }>;
    compat: Record<string, unknown>;
    reserved: Record<string, unknown>;
  },
);

/** The clean samples that already existed at v0.1.0 (commit 76888c0). */
const IN_V010 = ["kpi-dashboard", "monthly-report", "ref-table"];
const added = Object.keys(manifest.clean).filter((name) => !IN_V010.includes(name));

/** What an older parser may say about a newer document. */
const ALLOWED = ["unknown_key", "unknown_block_type", "unknown_value"];

/**
 * More, for one sample: `columns` may place a sparkline by its key (v0.4). An older parser knows no such
 * column, so it drops that one with a warning and keeps the rest of the table.
 */
const ALLOWED_IN: Record<string, string[]> = { "m4-sparklines": ["table_reference_removed"] };

describe("v0.1.0 accepts the samples added since", () => {
  test("covers every sample added since v0.1.0", () => {
    expect(added).toEqual(
      expect.arrayContaining([
        "filters",
        "filters-dashboard",
        "narrow-overrides",
        "nested-layout",
        "report-cover",
        "section-print-long",
        "table-features",
      ]),
    );
  });

  for (const name of added) {
    test(`clean/${name}: parses, with forward-compatibility warnings only`, () => {
      const input: unknown = JSON.parse(readFileSync(join(ROOT, "clean", `${name}.json`), "utf8"));
      const result = safeParseDocument(input);
      const allowed = [...ALLOWED, ...(ALLOWED_IN[name] ?? [])];
      expect(result.success).toBe(true);
      expect(
        result.diagnostics.filter((d) => d.severity !== "warning" || !allowed.includes(d.code)),
      ).toEqual([]);
    });
  }
});
