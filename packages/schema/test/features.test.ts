import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { FEATURES, featurePath, newestFeatures } from "../src/features.ts";
import { compareSemver } from "../src/semver.ts";

const block = (type: string, extra: object = {}) => ({ id: "b", type, props: {}, ...extra });
const doc = (child: object, extra: object = {}) => ({
  version: "1",
  datasets: {},
  root: { id: "root", type: "grid", props: {}, children: [child] },
  ...extra,
});

/** The smallest document that uses a listed feature. */
function using(feature: string): object {
  const { owner, steps, value } = featurePath(feature);
  const fill = (rest: string[]): unknown => {
    const [step, ...next] = rest;
    if (step === undefined) return value ?? { some: "value" };
    if (step === "*") return { any: fill(next) };
    if (step.endsWith("[]")) return { [step.slice(0, -2)]: [fill(next)] };
    return { [step]: fill(next) };
  };
  if (owner === undefined) {
    if (feature === "filters") return doc(block("markdown"), { filters: [{ id: "f" }] });
    return doc(block("markdown"), fill(steps) as object);
  }
  return doc(
    block(owner === "block" ? "markdown" : owner, steps.length > 0 ? (fill(steps) as object) : {}),
  );
}

describe("FEATURES", () => {
  test("goes from old to new and lists nothing twice", () => {
    const versions = FEATURES.map(([version]) => version);
    expect(versions).toEqual([...versions].sort(compareSemver));
    const all = FEATURES.flatMap(([, features]) => [...features]);
    expect(new Set(all).size).toBe(all.length);
  });

  test.each(FEATURES.flatMap(([version, features]) => features.map((f) => [f, version] as const)))(
    "%s needs %s",
    (feature, version) => {
      const found = newestFeatures(using(feature));
      // A few entries come with an older one (`report.toc` with `report`), never with a newer one.
      expect(found?.version).toBe(version);
      expect(found?.features).toContain(feature);
    },
  );
});

describe("newestFeatures", () => {
  test("finds nothing in a v0.1 document", () => {
    expect(newestFeatures(doc(block("markdown")))).toBeUndefined();
  });

  test("lists only the features of the newest version, in the order of the table", () => {
    const child = block("chart", { props: { legend: {}, grid: {}, alt: "x" }, footnote: "x" });
    expect(newestFeatures(doc(child))).toEqual({
      version: "0.7.0",
      features: ["chart.props.grid", "chart.props.legend"],
    });
  });

  test("looks into nested blocks and into the template of a repeat", () => {
    const nested = block("section", {
      children: [block("grid", { children: [block("divider")] })],
    });
    expect(newestFeatures(doc(nested))?.features).toEqual(["divider"]);
    const template = block("chart", { emptyMessage: "x" });
    expect(newestFeatures(doc(block("repeat", { props: { template } })))).toEqual({
      version: "0.8.0",
      features: ["block.emptyMessage"],
    });
  });

  test("reads the root block too", () => {
    expect(newestFeatures({ root: block("section") })?.features).toEqual(["section"]);
  });

  test.each([
    ["empty filters", doc(block("markdown"), { filters: [] })],
    ["report that is not an object", doc(block("markdown"), { report: [1] })],
    ["theme that is not an object", doc(block("markdown"), { theme: null })],
    ["a table prop on a custom block", doc(block("custom", { props: { csv: true } }))],
    ["blocks inside custom props", doc(block("custom", { props: { template: block("section") } }))],
    ["an inherited name", doc(block("constructor"))],
  ])("ignores %s", (_, document) => {
    expect(newestFeatures(document)).toBeUndefined();
  });

  test.each([[null], [1], ["x"], [[]], [{}], [{ root: 1, datasets: [], meta: "x" }]])(
    "accepts %j",
    (input) => {
      expect(newestFeatures(input)).toBeUndefined();
    },
  );

  test("accepts a document nested deeper than the call stack", () => {
    let child: object = block("divider");
    for (let i = 0; i < 50_000; i++) child = block("grid", { children: [child] });
    expect(newestFeatures({ root: child })?.version).toBe("0.3.0");
  });

  test("a sample that declares minRenderer declares at least the version it needs", () => {
    const dir = new URL("../../../samples/clean/", import.meta.url);
    const low = readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .flatMap((name) => {
        const document = JSON.parse(readFileSync(new URL(name, dir), "utf8"));
        const need = newestFeatures(document)?.version;
        const declared = document.minRenderer;
        return need && declared && compareSemver(declared, need) < 0
          ? [`${name}: ${declared} < ${need}`]
          : [];
      });
    expect(low).toEqual([]);
  });
});
