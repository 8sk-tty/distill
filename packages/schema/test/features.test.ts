import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { FEATURES, featurePath, indexStep, newestFeatures } from "../src/features.ts";
import { toJSONSchema } from "../src/index.ts";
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
    const nth = indexStep(step);
    if (nth) return { [nth.name]: Array.from({ length: nth.index + 1 }, () => fill(next)) };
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

  test("asks for the version that first applies a field, not the one that first accepts it", () => {
    const layout = { narrow: { hidden: true }, report: { order: 1 } };
    expect(
      newestFeatures(doc(block("markdown", { layout, print: { breakBefore: true } }))),
    ).toEqual({
      version: "0.2.0",
      features: ["block.layout.narrow", "block.layout.report.order", "block.print.breakBefore"],
    });
    // A v0.1 renderer applies these.
    const old = { layout: { colSpan: 6, report: { colSpan: 12 } }, print: { maxRows: 10 } };
    expect(newestFeatures(doc(block("table", old)))).toBeUndefined();
  });

  test("asks for v0.3 only from the second comparison of a KPI", () => {
    const kpi = (count: number) => {
      const comparisons = Array.from({ length: count }, () => ({ value: 1, kind: "absolute" }));
      return doc(block("kpi_grid", { props: { items: [{ comparisons }] } }));
    };
    expect(newestFeatures(kpi(1))).toBeUndefined();
    expect(newestFeatures(kpi(2))?.version).toBe("0.3.0");
  });

  test("asks for v0.4 only when `visibility` names the slides", () => {
    const shown = (visibility: string[]) => doc(block("markdown", { visibility }));
    expect(newestFeatures(shown(["dashboard", "report"]))).toBeUndefined();
    expect(newestFeatures(shown(["dashboard", "slides"]))?.version).toBe("0.4.0");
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

/** Every type as "chart:" and every field as "chart: props grid", from the nearest type down. */
function fieldsOf(schema: unknown): Set<string> {
  const found = new Set<string>();
  const walk = (node: unknown, path: string): void => {
    if (typeof node !== "object" || node === null) return;
    const { properties } = node as { properties?: Record<string, { const?: unknown }> };
    const kind = properties?.type?.const;
    const here = typeof kind === "string" ? `${kind}:` : path;
    if (typeof kind === "string") found.add(here);
    for (const [key, value] of Object.entries(node)) {
      if (key !== "properties") walk(value, here);
      else
        for (const [name, child] of Object.entries(value as object)) {
          found.add(`${here} ${name}`);
          walk(child, `${here} ${name}`);
        }
    }
  };
  walk(schema, "");
  return found;
}

/** The types and fields that `next` has, `base` does not, and no entry after 1.0.0 names. */
function unlisted(base: unknown, next: unknown): string[] {
  const known = fieldsOf(base);
  const listed = new Set(
    FEATURES.filter(([version]) => compareSemver(version, "1.0.0") > 0).flatMap(([, features]) =>
      features.map((feature) => {
        const { owner, steps } = featurePath(feature);
        return steps.at(-1)?.replace("[]", "") ?? `${owner}:`;
      }),
    ),
  );
  return [...fieldsOf(next)].filter((field) => {
    if (known.has(field)) return false;
    const space = field.lastIndexOf(" ");
    if (space === -1) return !listed.has(field);
    // What came with a new parent is covered by the entry of the parent.
    const parent = field.slice(0, space);
    return (parent === "" || known.has(parent)) && !listed.has(field.slice(space + 1));
  });
}

describe("what schema v1 gained after 1.0.0", () => {
  const frozen = JSON.parse(
    readFileSync(new URL("../../../schema/v1.0.0.json", import.meta.url), "utf8"),
  );

  test("every new field and type has an entry", () => {
    expect(unlisted(frozen, toJSONSchema())).toEqual([]);
  });

  test("one without an entry is noticed", () => {
    const next = structuredClone(frozen);
    next.properties.meta.properties.reviewer = { type: "string" };
    next.$defs.gauge = { properties: { type: { const: "gauge" }, max: { type: "number" } } };
    expect(unlisted(frozen, next)).toEqual([" meta reviewer", "gauge:"]);
  });
});
