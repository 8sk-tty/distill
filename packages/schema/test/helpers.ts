import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { defineSchemaBlock } from "../src/index.ts";

const FIXTURES = join(import.meta.dir, "fixtures");

export type FixtureCategory = "valid" | "invalid" | "semantic";

export function listFixtures(category: FixtureCategory): string[] {
  return readdirSync(join(FIXTURES, category))
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length))
    .sort();
}

export function loadFixture(category: FixtureCategory, name: string): unknown {
  return JSON.parse(readFileSync(join(FIXTURES, category, `${name}.json`), "utf8"));
}

/** The custom block used by the fixtures (monthly-report has a "funnel"). */
export const funnelBlock = defineSchemaBlock({
  name: "funnel",
  props: z.strictObject({
    steps: z.array(z.strictObject({ label: z.string(), value: z.number() })).min(1),
  }),
});
