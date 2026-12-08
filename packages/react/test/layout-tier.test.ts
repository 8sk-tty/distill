import { expect, test } from "bun:test";
import { TIER_BREAKPOINTS } from "../src/internal/contracts.ts";
import { tierFromWidth } from "../src/layout/tier.ts";

test("tierFromWidth: narrow < 640 <= medium < 1024 <= wide (boundaries)", () => {
  expect(TIER_BREAKPOINTS).toEqual({ narrow: 640, medium: 1024 });
  const cases: [number, "narrow" | "medium" | "wide"][] = [
    [0, "narrow"],
    [390, "narrow"],
    [639, "narrow"],
    [639.9, "narrow"],
    [640, "medium"],
    [768, "medium"],
    [1023, "medium"],
    [1023.5, "medium"],
    [1024, "wide"],
    [1280, "wide"],
    [4000, "wide"],
  ];
  for (const [w, tier] of cases) expect([w, tierFromWidth(w)]).toEqual([w, tier]);
});

test("tierFromWidth: a width that cannot be measured counts as wide", () => {
  expect(tierFromWidth(Number.NaN)).toBe("wide");
  expect(tierFromWidth(Number.POSITIVE_INFINITY)).toBe("wide");
});
