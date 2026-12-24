// The `limits` prop (m9.md 3.1): an unusable value is named once in development, never in production.
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { warnInvalidLimits } from "../src/internal/limits.ts";

describe("warnInvalidLimits", () => {
  const saved = process.env.NODE_ENV;
  let warn: ReturnType<typeof spyOn>;
  beforeEach(() => {
    warn = spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
    if (saved === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = saved;
  });

  test("development: warns once per ignored value, with the default in use", () => {
    process.env.NODE_ENV = "development";
    warnInvalidLimits({ maxBlocks: 0, maxFilters: 10 });
    warnInvalidLimits({ maxBlocks: 0 });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain("maxBlocks: 0");
    expect(String(warn.mock.calls[0]?.[0])).toContain("2000");
  });

  test("usable limits and none at all are silent", () => {
    process.env.NODE_ENV = "development";
    warnInvalidLimits(undefined);
    warnInvalidLimits({ maxBlocks: 5000 });
    expect(warn).not.toHaveBeenCalled();
  });

  test("production: stays silent", () => {
    process.env.NODE_ENV = "production";
    warnInvalidLimits({ maxCharts: -1 });
    expect(warn).not.toHaveBeenCalled();
  });
});
