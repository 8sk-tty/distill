// Hostile input against the schema package (m9.md 3.3). The fixtures are in fixtures/attack/; the
// rendered side of the same rows is e2e/tests/m9-attack.spec.ts.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  getInitialQueries,
  safeParseDocument,
  type BlockNode,
  type ParseResult,
} from "../src/index.ts";
import { COLOR_PATTERN } from "../src/theme.ts";

const load = (name: string) =>
  JSON.parse(readFileSync(join(import.meta.dir, "fixtures/attack", `${name}.json`), "utf8"));

function parsed(input: unknown): Extract<ParseResult, { success: true }> {
  const result = safeParseDocument(input);
  if (!result.success) throw new Error("the document failed as a whole");
  return result;
}

const children = (node: BlockNode): readonly BlockNode[] =>
  node.status === "ok" ? node.children : [];

describe("URL schemes in an image src", () => {
  const input = load("url-schemes");
  const nodes = children(parsed(input).document.root);
  const images: [string, number][] = input.root.children
    .slice(0, -1)
    .map((block: { props: { src: string } }, i: number) => [block.props.src, i]);

  test.each(images)("%j is a fallback block", (_src, i) => {
    expect(nodes[i]?.status).toBe("invalid");
  });

  test("the rest of the document is kept", () => {
    expect(nodes.at(-1)?.status).toBe("ok");
  });
});

describe("CSS color injection", () => {
  const input = load("colors");
  // The last entry of the fixture's palette is a valid color.
  const hostile: string[] = input.theme.palette.slice(0, -1);
  const withProps = (palette: string[]) => ({
    version: "1",
    meta: { title: "t" },
    datasets: { m: { type: "inline", columns: [{ key: "v", type: "number" }], rows: [{ v: 1 }] } },
    root: {
      id: "root",
      type: "grid",
      children: [
        {
          id: "c",
          type: "chart",
          dataset: "m",
          props: { chartType: "bar", x: "v", series: [{ field: "v" }], palette },
        },
      ],
    },
  });

  test.each(hostile)("%j is not a color", (color) => {
    expect(COLOR_PATTERN.test(color)).toBe(false);
  });

  test.each(hostile)("%j as the theme palette is dropped", (color) => {
    const result = parsed({ ...input, theme: { palette: [color] } });
    expect(JSON.stringify(result.document.theme ?? {})).not.toContain(color);
    expect(result.diagnostics.length).toBeGreaterThan(0);
  });

  test.each(hostile)("%j as a chart palette never reaches the parsed block", (color) => {
    const result = parsed(withProps([color]));
    expect(JSON.stringify(children(result.document.root)[0])).not.toContain(
      JSON.stringify([color]),
    );
    expect(result.diagnostics.length).toBeGreaterThan(0);
  });
});

// A repeat makes its own filter id `repeat:{repeatId}`; a document must not be able to claim it.
describe("a document filter id repeat:{repeatId}", () => {
  const input = load("repeat-filter-id");

  for (const strict of [false, true]) {
    test(`is filter_id_reserved, not filter_invalid (strict=${strict})`, () => {
      const codes = safeParseDocument(input, { strict }).diagnostics.map((d) => d.code);
      expect(codes).toEqual(["filter_id_reserved"]);
    });
  }

  test("a resolver is not given the same filter id twice", () => {
    const queries = getInitialQueries(input, {
      mode: "dashboard",
      state: { filters: { "repeat:rp": ["north"] } },
    });
    expect(queries.length).toBe(2);
    for (const query of queries) {
      expect(query.filters?.map((f) => f.id)).toEqual(["repeat:rp"]);
    }
    expect(JSON.stringify(queries)).not.toContain("north");
  });
});

// The package ships into the host's app: every runtime dependency is one the host takes on.
describe("dependencies of the schema package", () => {
  const manifest = JSON.parse(readFileSync(join(import.meta.dir, "../package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
  };

  test("nothing but zod is installed with it", () => {
    const names = [
      manifest.dependencies,
      manifest.peerDependencies,
      manifest.optionalDependencies,
    ].flatMap((group) => Object.keys(group ?? {}));
    expect(names).toEqual(["zod"]);
  });
});
