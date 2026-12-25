// The documents of the opt-in release checks (m10.md 3.2): every file of samples/clean and samples/edge. The list is
// read from the folders, never typed, so a new example is checked without touching a spec.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SAMPLES_DIR } from "./samples.ts";

/** `E2E_FULL=1` turns on the long checks of every example (axe and the PDF contents). */
export const FULL = process.env.E2E_FULL === "1";

/** `clean/<name>` and `edge/<name>`, as the pages take them in `sample=`. */
export const EVERY_SAMPLE: string[] = ["clean", "edge"].flatMap((dir) =>
  readdirSync(join(SAMPLES_DIR, dir))
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => `${dir}/${file.slice(0, -".json".length)}`),
);

export function readSample<T = Record<string, unknown>>(sample: string): T {
  return JSON.parse(readFileSync(join(SAMPLES_DIR, `${sample}.json`), "utf8")) as T;
}
