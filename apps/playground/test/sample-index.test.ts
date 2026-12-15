// Which samples a page can open by name. The playground's list hides pending samples (written ahead of the feature
// they exercise); the e2e page opens any sample by name, so a spec can load `clean/m3-tables` while it is pending.
import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import manifest from "../../../samples/manifest.json";
import { isPending } from "../../../samples/pending.ts";
import { indexSamples, sampleName } from "../src/sample-index.ts";

const files = {
  "../../../samples/clean/ready.json": { id: "ready" },
  "../../../samples/clean/ahead.json": { id: "ahead" },
  "../../../samples/compat/old.json": { id: "old" },
};
const fakeManifest = { clean: { ready: {}, ahead: { pending: true } }, compat: { old: {} } };

describe("sampleName", () => {
  test("keeps `<category>/<name>` of a glob path", () => {
    expect(sampleName("../../../samples/clean/kpi-dashboard.json")).toBe("clean/kpi-dashboard");
  });
});

describe("indexSamples", () => {
  test("the list view leaves pending samples out", () => {
    expect(Object.keys(indexSamples(files, fakeManifest, { pending: false })).sort()).toEqual([
      "clean/ready",
      "compat/old",
    ]);
  });

  test("the by-name view also has the pending ones", () => {
    const all = indexSamples(files, fakeManifest, { pending: true });
    expect(Object.keys(all).sort()).toEqual(["clean/ahead", "clean/ready", "compat/old"]);
    expect(all["clean/ahead"]).toEqual({ id: "ahead" });
  });
});

describe("the real samples", () => {
  const dir = join(import.meta.dir, "../../../samples/clean");
  const onDisk = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => `clean/${f.replace(/\.json$/, "")}`);
  // the same shape import.meta.glob gives (values do not matter here)
  const glob = Object.fromEntries(onDisk.map((n) => [`../../../samples/${n}.json`, { n }]));

  test("every pending sample is by-name only, every other one is in both views", () => {
    const list = indexSamples(glob, manifest, { pending: false });
    const all = indexSamples(glob, manifest, { pending: true });
    expect(Object.keys(all).sort()).toEqual([...onDisk].sort());
    for (const name of onDisk) {
      expect(name in all).toBe(true);
      expect(name in list).toBe(!isPending(manifest, name));
    }
  });

  test("clean/m3-tables can be opened by name", () => {
    expect(onDisk).toContain("clean/m3-tables");
    expect("clean/m3-tables" in indexSamples(glob, manifest, { pending: true })).toBe(true);
  });
});
