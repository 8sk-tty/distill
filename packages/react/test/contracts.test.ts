import { expect, test } from "bun:test";
import {
  CONTENT_WIDTH_PX,
  HALF_WIDTH_PX,
  PAIR_GAP_PX,
  PRINT_CHART,
} from "../src/internal/geometry.ts";
import {
  DEFAULT_PRINT_MAX_ROWS,
  KEPT_PAGES_AROUND,
  REF_PAGE_SIZE,
} from "../src/internal/constants.ts";
import { TIER_BREAKPOINTS } from "../src/internal/contracts.ts";

test("print geometry is internally consistent (A4)", () => {
  expect(CONTENT_WIDTH_PX).toBe(702);
  expect(HALF_WIDTH_PX * 2 + PAIR_GAP_PX).toBeLessThanOrEqual(CONTENT_WIDTH_PX);
  expect(PRINT_CHART.full.width).toBe(CONTENT_WIDTH_PX);
});

test("constants match the design and assumption A5", () => {
  expect(DEFAULT_PRINT_MAX_ROWS).toBe(500);
  expect(REF_PAGE_SIZE).toBe(100);
  expect(KEPT_PAGES_AROUND).toBe(2);
  expect(TIER_BREAKPOINTS).toEqual({ narrow: 640, medium: 1024 });
});
