import { expect, test } from "bun:test";
import pkg from "../package.json" with { type: "json" };
import { VERSION } from "../src/version.ts";

test("VERSION matches package.json (used for minRenderer)", () => {
  expect(VERSION).toBe(pkg.version);
});
