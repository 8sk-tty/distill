import { expect, test } from "bun:test";
// Test-only imports across packages: the schema package must not depend on the CLI, so its
// reference generator restates the list, and this test keeps the two copies equal.
import { V02_FEATURES as REFERENCE_FEATURES } from "../../schema/scripts/generate-reference.ts";
import { V02_FEATURES } from "../src/v02-features.ts";

test("the schema reference marks the same v0.2 features as the CLI reports", () => {
  expect(REFERENCE_FEATURES).toEqual([...V02_FEATURES]);
});
