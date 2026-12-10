import { expect, test } from "bun:test";
import manifest from "../package.json";

test("the registry package is never published", () => {
  expect(manifest.private).toBe(true);
});
