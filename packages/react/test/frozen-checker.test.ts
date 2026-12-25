// The additive-only checker on the react package's kinds (m10.md 3.1, S27): a deliberately broken copy fails
// with a message that names the entry, and the additions a 1.x release may make pass. The copies are edits of
// the frozen baseline and of small sources written here.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  compareDefaults,
  compareTypes,
  HUMAN,
  missingNames,
  type TypeShape,
} from "../../schema/test/frozen/additive.ts";
import { typeClosure } from "../../schema/test/frozen/source.ts";
import { cssVariables, PROPS, type ReactBaseline } from "./frozen/surface.ts";

const base: ReactBaseline = JSON.parse(
  readFileSync(join(import.meta.dir, "__snapshots__/frozen-v1.0.0.json"), "utf8"),
);

const dir = mkdtempSync(join(tmpdir(), "distill-frozen-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const SOURCE = `
export type Mode = "dashboard" | "report";
/** A comment with a brace { that must not count. */
export interface Hooks {
  onReady?: (info: { ms: number }) => void;
}
export interface Props extends Hooks {
  document: unknown; // trailing comment
  mode?: Mode | undefined;
  height?: number | string;
  format?(value: number): string;
}
`;

let files = 0;
function shapes(source: string): Record<string, TypeShape> {
  const file = join(dir, `types-${files++}.ts`);
  writeFileSync(file, source);
  return typeClosure(file, "Props", {});
}

const change = (from: string, to: string): string => {
  expect(SOURCE).toContain(from);
  return compareTypes(shapes(SOURCE), shapes(SOURCE.replace(from, to)), "Props").join("\n");
};

describe("Renderer props", () => {
  test("a prop made required, or a new required prop, fails", () => {
    expect(change("mode?: Mode", "mode: Mode")).toContain("prop mode made required");
    expect(change("mode?:", "locale: string;\n  mode?:")).toContain(
      "prop locale added as required",
    );
  });

  test("a removed prop fails", () => {
    expect(change("  height?: number | string;\n", "")).toContain("prop height removed");
  });

  test("a narrowed type fails and asks for a human decision", () => {
    const found = change("height?: number | string;", "height?: number;");
    expect(found).toContain("prop height type changed from `number | string` to `number`");
    expect(found).toContain("needs a human decision");
  });

  test("a widened type cannot be told from a narrowed one, so it fails the same way", () => {
    expect(change("height?: number | string;", "height?: number | string | null;")).toContain(
      "prop height type changed",
    );
  });

  test("a type the props refer to: a removed value or a changed callback fails", () => {
    expect(change('| "report"', "")).toContain('type Mode narrowed or changed: "report" is gone');
    expect(change("ms: number", "ms: string")).toContain(
      "member of type Hooks: onReady type changed",
    );
  });

  test("a new optional prop, a new union value and another wrapping pass", () => {
    expect(change("mode?:", "locale?: string;\n  mode?:")).toBe("");
    expect(change('| "report"', '| "report" | "slides"')).toBe("");
    expect(
      change("(info: { ms: number }) => void", "(info: {\n    ms: number;\n  }) => void"),
    ).toBe("");
  });

  test("the real props: one made required fails by name", () => {
    const next = structuredClone(base.types);
    const props = next[PROPS] as Extract<TypeShape, { members: object }>;
    props.members.mode!.optional = false;
    expect(compareTypes(base.types, next, PROPS)).toEqual(["prop mode made required"]);
  });
});

describe("exported signatures, arrays and type parameters", () => {
  const API = `
export declare function use(ref: string, ms?: number): number;
export interface Box<T = unknown> {
  value: T;
}
export type Rows = { a: string; b: number }[];
`;
  const closure = (source: string) => {
    const file = join(dir, `api-${files++}.d.ts`);
    writeFileSync(file, source);
    return typeClosure(file, ["value use", "type Box", "type Rows"], {});
  };
  const found = (from: string, to: string) => {
    expect(API).toContain(from);
    return compareTypes(closure(API), closure(API.replace(from, to)), "").join("\n");
  };

  test("a new required parameter or a changed return type fails", () => {
    expect(found("ms?: number", "ms?: number, extra: string")).toContain(
      "type value use: signature changed",
    );
    expect(found("): number;", "): string;")).toContain("type value use: signature changed");
  });

  test("a new optional parameter passes", () => {
    expect(found("ms?: number", "ms?: number, extra?: string")).toBe("");
  });

  test("an array of objects is read as its element", () => {
    expect(closure(API).Rows).toMatchObject({ array: true, members: { b: { type: "number" } } });
    expect(found("b: number", "b?: number")).toContain("b made optional");
    expect(found("b: number }[]", "b: number }")).toContain("type Rows changed shape");
  });

  test("a type parameter: a new one with a default passes, a changed or bare one fails", () => {
    expect(found("<T = unknown>", "<T = unknown, U = string>")).toBe("");
    expect(found("<T = unknown>", "<T = never>")).toContain("type Box: type parameters changed");
    expect(found("<T = unknown>", "<T extends object = object>")).toContain(
      "type Box: type parameters changed",
    );
    expect(found("<T = unknown>", "<T = unknown, U>")).toContain("type parameters changed");
  });

  test("a member it cannot read throws instead of being stored", () => {
    expect(() => closure(API.replace("value: T;", "get value(): T;"))).toThrow(
      "cannot read the type member",
    );
  });

  test("every bracket of every stored type is closed", () => {
    const schema = JSON.parse(
      readFileSync(
        join(import.meta.dir, "../../schema/test/__snapshots__/frozen-v1.0.0.json"),
        "utf8",
      ),
    );
    const strings: string[] = [];
    JSON.stringify([base.types, schema.types], (_key, value) => {
      if (typeof value === "string") strings.push(value);
      return value;
    });
    const balanced = (text: string) => {
      const open: string[] = [];
      for (const c of text.replace(/"(\\.|[^"\\])*"|'(\\.|[^'\\])*'|=>/g, "")) {
        if ("{([<".includes(c)) open.push("})]>"["{([<".indexOf(c)]!);
        else if ("})]>".includes(c) && open.pop() !== c) return false;
      }
      return open.length === 0;
    };
    expect(strings.length).toBeGreaterThan(500);
    expect(balanced("ResolverResult}[")).toBe(false);
    expect(strings.filter((s) => !balanced(s))).toEqual([]);
  });
});

describe("unions of objects", () => {
  const API = `
export type Result = { success: true; data: string } | { success: false; error: string };
export type Loose = { a: string } | { b: string };
export type Mode = { m: "x" | "y" };
`;
  const closure = (source: string) => {
    const file = join(dir, `union-${files++}.d.ts`);
    writeFileSync(file, source);
    return typeClosure(file, ["type Result", "type Loose", "type Mode"], {});
  };
  const found = (from: string, to: string) => {
    expect(API).toContain(from);
    return compareTypes(closure(API), closure(API.replace(from, to)), "");
  };

  test("a new optional member of one branch, or a new branch, passes", () => {
    expect(found("data: string", "data: string; note?: string")).toEqual([]);
    expect(found("error: string }", "error: string } | { success: null }")).toEqual([]);
  });

  test("the members of a paired branch follow the member rules", () => {
    expect(found("data: string", "data: string; n: number")).toEqual([
      "member of type Result: branch success=true: n added as required",
    ]);
    expect(found("data: string", "other?: string")).toEqual([
      "member of type Result: branch success=true: data removed",
    ]);
  });

  test("a branch whose discriminator is gone is a removal, not a decision", () => {
    const [line] = found(" | { success: false; error: string }", "");
    expect(line).toContain("type Result narrowed or changed");
    expect(line).not.toContain(HUMAN);
  });

  test("a branch that cannot be paired asks for a human", () => {
    const [line] = found("{ b: string }", "{ b: string; c?: string }");
    expect(line).toContain("type Loose");
    expect(line).toContain(HUMAN);
  });

  test("a removed literal of a member is a narrowing, not a decision", () => {
    expect(found('m: "x" | "y"', 'm: "x"')).toEqual([
      'member of type Mode: m narrowed: "y" is gone',
    ]);
  });
});

describe("readonly", () => {
  const API = `
export interface Box {
  value: string;
}
export type Rows = { a: string }[];
export type Fixed = readonly { a: string }[];
`;
  const closure = (source: string) => {
    const file = join(dir, `readonly-${files++}.d.ts`);
    writeFileSync(file, source);
    return typeClosure(file, ["type Box", "type Rows", "type Fixed"], {});
  };
  const found = (from: string, to: string, base = API) => {
    expect(base).toContain(from);
    return compareTypes(closure(base), closure(base.replace(from, to)), "").join("\n");
  };

  test("adding it to a member or an array is reported", () => {
    expect(found("value:", "readonly value:")).toContain("Box: value made readonly");
    expect(found("Rows = {", "Rows = readonly {")).toContain("type Rows made readonly");
  });

  test("removing it: a member passes, an array asks for a human", () => {
    const locked = API.replace("value:", "readonly value:");
    expect(found("readonly value:", "value:", locked)).toBe("");
    expect(found("Fixed = readonly ", "Fixed = ")).toContain("type Fixed is no longer readonly");
  });

  test("a new optional readonly member passes", () => {
    expect(found("value: string;", "value: string;\n  readonly more?: string;")).toBe("");
  });

  test("names are ordered by code units, not by locale", () => {
    const file = join(dir, `order-${files++}.d.ts`);
    writeFileSync(file, "export type abc = string;\nexport type Zed = string;\n");
    expect(Object.keys(typeClosure(file, ["type abc", "type Zed"], {}))).toEqual(["Zed", "abc"]);
  });
});

describe("names", () => {
  const removed = (kind: string, list: string[], name: string) => {
    expect(list).toContain(name);
    return missingNames(
      kind,
      list,
      list.filter((n) => n !== name),
    );
  };

  test("a removed export, Renderer code, message key or CSS variable fails by name", () => {
    expect(removed("export", base.exports, "value DistillRenderer")).toEqual([
      "export removed: value DistillRenderer",
    ]);
    expect(removed("Renderer diagnostic code", base.rendererCodes, "slot_error")).toEqual([
      "Renderer diagnostic code removed: slot_error",
    ]);
    expect(removed("message key", base.messageKeys, "csvExport")).toEqual([
      "message key removed: csvExport",
    ]);
    expect(removed("CSS variable", base.cssVariables, "--distill-primary")).toEqual([
      "CSS variable removed: --distill-primary",
    ]);
  });

  test("new names pass", () => {
    expect(missingNames("message key", base.messageKeys, [...base.messageKeys, "newKey"])).toEqual(
      [],
    );
  });

  test("CSS variable names are read from the sources, not from comments or wildcards", () => {
    const css = ":root { --distill-bg: white; color: var(--distill-fg); } /* --distill-gone */";
    const code = "const v = `var(--distill-chart-${n})`; // --distill-old\n";
    expect(cssVariables([css, code])).toEqual(["--distill-bg", "--distill-fg"]);
  });
});

describe("defaults", () => {
  test("a changed default fails by name", () => {
    const next = { ...base.defaults, legend: "none" };
    expect(compareDefaults(base.defaults, next)).toEqual([
      'default changed: legend from "auto" to "none"',
    ]);
  });
});
