// Root theme resolution (design m3.md 3.1, T1): palette order (document > prop > v0.1 CSS), validation and
// normalisation, `allowDocumentTheme`, the colour scheme (print is always light), and `useColorScheme` on the
// server and with a fake `matchMedia`. The CSS values themselves are measured in css.test.ts; the real
// browser behaviour (auto, host dark, print) is in e2e/tests/theme.spec.ts.
import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { ResolveRootThemeInput } from "../src/internal/contracts.ts";
import {
  resolveRootTheme,
  subscribeSystem,
  systemColorScheme,
  useColorScheme,
} from "../src/theme/index.ts";

const base: ResolveRootThemeInput = {
  documentTheme: undefined,
  palette: undefined,
  colorScheme: undefined,
  allowDocumentTheme: true,
  target: "screen",
};
const resolve = (over: Partial<ResolveRootThemeInput>) => resolveRootTheme({ ...base, ...over });

describe("resolveRootTheme: palette", () => {
  test("nothing set: no palette, no style, no diagnostics (the v0.1 CSS resolution)", () => {
    const r = resolve({});
    expect(r.palette).toBeUndefined();
    expect(r.style).toEqual({});
    expect(r.diagnostics).toEqual([]);
    expect(r.colorScheme).toBeUndefined();
  });

  test("a prop palette writes all 12 --ds-series-N, cycling the colours, and returns the normalised list", () => {
    const r = resolve({ palette: ["#112233", "#abc", "#FFAA00"] });
    expect(r.palette).toEqual(["#112233", "#aabbcc", "#ffaa00"]);
    expect(Object.keys(r.style)).toEqual(
      Array.from({ length: 12 }, (_, i) => `--ds-series-${i + 1}`),
    );
    expect(r.style["--ds-series-1"]).toBe("#112233");
    expect(r.style["--ds-series-2"]).toBe("#aabbcc");
    expect(r.style["--ds-series-3"]).toBe("#ffaa00");
    expect(r.style["--ds-series-4"]).toBe("#112233");
    expect(r.style["--ds-series-12"]).toBe("#ffaa00");
    expect(r.diagnostics).toEqual([]);
  });

  test("12 colours map one to one; one colour fills every slot", () => {
    const twelve = Array.from({ length: 12 }, (_, i) => `#0000${(i + 16).toString(16)}`);
    const r = resolve({ palette: twelve });
    for (let n = 1; n <= 12; n++) expect(r.style[`--ds-series-${n}`]).toBe(twelve[n - 1]!);
    const one = resolve({ palette: ["#123"] });
    for (let n = 1; n <= 12; n++) expect(one.style[`--ds-series-${n}`]).toBe("#112233");
  });

  test('palette "default" points every series at the preset of the active scheme, and returns no list', () => {
    const r = resolve({ palette: "default" });
    expect(r.palette).toBeUndefined();
    // 9-12 repeat 1-4: the preset has 8 colours
    expect(r.style["--ds-series-1"]).toBe("var(--ds-preset-1)");
    expect(r.style["--ds-series-8"]).toBe("var(--ds-preset-8)");
    expect(r.style["--ds-series-9"]).toBe("var(--ds-preset-1)");
    expect(r.style["--ds-series-12"]).toBe("var(--ds-preset-4)");
    expect(r.diagnostics).toEqual([]);
  });

  test("the document palette beats the prop when allowDocumentTheme is true", () => {
    const r = resolve({ documentTheme: { palette: ["#111111"] }, palette: ["#222222"] });
    expect(r.palette).toEqual(["#111111"]);
    expect(r.style["--ds-series-1"]).toBe("#111111");
  });

  test("allowDocumentTheme=false ignores the document palette and colour scheme", () => {
    const r = resolve({
      documentTheme: { palette: ["#111111"], colorScheme: "dark" },
      palette: ["#222222"],
      colorScheme: "light",
      allowDocumentTheme: false,
    });
    expect(r.palette).toEqual(["#222222"]);
    expect(r.colorScheme).toBe("light");
    const none = resolve({ documentTheme: { palette: ["#111111"] }, allowDocumentTheme: false });
    expect(none.palette).toBeUndefined();
    expect(none.style).toEqual({});
  });

  test('a document palette "default" beats a prop array', () => {
    const r = resolve({ documentTheme: { palette: "default" }, palette: ["#222222"] });
    expect(r.palette).toBeUndefined();
    expect(r.style["--ds-series-1"]).toBe("var(--ds-preset-1)");
  });

  test("an unusable document palette (the parser already warned) falls through to the prop", () => {
    const bad = { palette: ["red"] } as unknown as ResolveRootThemeInput["documentTheme"];
    const r = resolve({ documentTheme: bad, palette: ["#222222"] });
    expect(r.palette).toEqual(["#222222"]);
    expect(r.diagnostics).toEqual([]);
  });

  test.each([
    ["a named colour", ["red"]],
    ["an rgb() colour", ["rgb(0,0,0)"]],
    ["a CSS injection", ["#fff; background: url(x)"]],
    ["a 4-digit hex", ["#abcd"]],
    ["a hex without #", ["aabbcc"]],
    ["a non-string entry", ["#aabbcc", 5]],
    ["an empty list", []],
    ["13 colours", Array.from({ length: 13 }, () => "#000000")],
    ["an unknown preset", "vivid"],
    ["a number", 5],
    ["an object", { a: 1 }],
  ])("%s: the prop is ignored with one palette_invalid (no style, no palette)", (_name, value) => {
    const r = resolve({ palette: value as never });
    expect(r.palette).toBeUndefined();
    expect(r.style).toEqual({});
    expect(r.diagnostics.map((d) => d.code)).toEqual(["palette_invalid"]);
    const d = r.diagnostics[0]!;
    expect(d.severity).toBe("warning");
    expect(d.path[0]).toBe("props");
    expect(d.path[1]).toBe("palette");
  });

  test("an invalid prop is reported even when a valid document palette wins", () => {
    const r = resolve({ documentTheme: { palette: ["#111111"] }, palette: ["nope"] });
    expect(r.palette).toEqual(["#111111"]);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["palette_invalid"]);
  });

  test("nothing chosen: the default preset, 8 colours", () => {
    expect(resolve({}).preset).toBe("default");
    expect(resolve({}).colorCount).toBe(8);
  });

  test.each([
    ["colorblind", 7],
    ["grayscale", 4],
  ] as const)("%s from the prop or the document: its own variables, %i colours", (name, count) => {
    const series = Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [
        `--ds-series-${i + 1}`,
        `var(--ds-preset-${name}-${(i % count) + 1})`,
      ]),
    );
    for (const over of [{ palette: name }, { documentTheme: { palette: name } }]) {
      const r = resolve(over);
      expect(r.preset).toBe(name);
      expect(r.colorCount).toBe(count);
      expect(r.palette).toBeUndefined();
      expect(r.style).toEqual(series);
      expect(r.diagnostics).toEqual([]);
    }
  });

  test("a list of colours has no preset name and its own length as the count", () => {
    const r = resolve({ palette: ["#111111", "#222222"] });
    expect(r.preset).toBeUndefined();
    expect(r.colorCount).toBe(2);
  });

  test("an unknown document preset keeps the default and drops only theme.palette", () => {
    const r = resolve({ documentTheme: { palette: "neon" as never, colorScheme: "dark" } });
    expect(r.preset).toBe("default");
    expect(r.style).toEqual({});
    expect(r.colorScheme).toBe("dark");
  });

  test("printPalette wins over theme.palette and palette on a print tree only", () => {
    const over = {
      documentTheme: { palette: "grayscale" as const },
      palette: ["#111111"],
      printPalette: "colorblind" as const,
    };
    const print = resolve({ ...over, target: "print" });
    expect(print.preset).toBe("colorblind");
    expect(print.colorCount).toBe(7);
    expect(print.style["--ds-series-1"]).toBe("var(--ds-preset-colorblind-1)");
    expect(print.colorScheme).toBe("light");
    expect(resolve(over).preset).toBe("grayscale");
  });

  test('printPalette takes a list of colours and "default"; without it print has the screen palette', () => {
    const list = resolve({ palette: "grayscale", printPalette: ["#ABC"], target: "print" });
    expect(list.palette).toEqual(["#aabbcc"]);
    expect(list.preset).toBeUndefined();
    const preset = resolve({ palette: "grayscale", printPalette: "default", target: "print" });
    expect(preset.preset).toBe("default");
    expect(preset.colorCount).toBe(8);
    expect(preset.style["--ds-series-1"]).toBe("var(--ds-preset-1)");
    expect(resolve({ palette: "grayscale", target: "print" }).preset).toBe("grayscale");
  });

  test.each(["screen", "print"] as const)(
    "a bad printPalette is palette_invalid on the %s tree and is ignored",
    (target) => {
      for (const bad of ["neon", [], ["red"]]) {
        const r = resolve({ palette: "grayscale", printPalette: bad as never, target });
        expect(r.preset).toBe("grayscale");
        expect(r.diagnostics.map((d) => d.code)).toEqual(["palette_invalid"]);
        expect(r.diagnostics[0]!.path.slice(0, 2)).toEqual(["props", "printPalette"]);
        expect(r.diagnostics[0]!.message).toContain("printPalette");
      }
    },
  );

  test("only validated colour strings, or var(--ds-preset-N), ever reach the style", () => {
    const hostile = [
      "#fff} body{display:none",
      "url(javascript:alert(1))",
      "#12345g",
      "expression(1)",
    ];
    for (const c of hostile) {
      const r = resolve({ palette: [c] });
      expect(r.style).toEqual({});
    }
    const ok = resolve({ palette: ["#a1B2c3", "#FFF"] });
    for (const v of Object.values(ok.style)) expect(v).toMatch(/^#[0-9a-f]{6}$/);
  });

  test("print resolves the palette like screen (the colours reach the PDF)", () => {
    const r = resolve({ palette: ["#112233"], target: "print" });
    expect(r.palette).toEqual(["#112233"]);
    expect(r.style["--ds-series-1"]).toBe("#112233");
  });
});

describe("resolveRootTheme: colour scheme", () => {
  test("the prop passes through; 'auto' stays 'auto' for the hook", () => {
    expect(resolve({ colorScheme: "dark" }).colorScheme).toBe("dark");
    expect(resolve({ colorScheme: "light" }).colorScheme).toBe("light");
    expect(resolve({ colorScheme: "auto" }).colorScheme).toBe("auto");
    expect(resolve({}).colorScheme).toBeUndefined();
  });

  test("the document scheme beats the prop when allowed", () => {
    expect(
      resolve({ documentTheme: { colorScheme: "dark" }, colorScheme: "light" }).colorScheme,
    ).toBe("dark");
    expect(
      resolve({
        documentTheme: { colorScheme: "dark" },
        colorScheme: "light",
        allowDocumentTheme: false,
      }).colorScheme,
    ).toBe("light");
  });

  test("an unknown document scheme is ignored", () => {
    const bad = { colorScheme: "sepia" } as unknown as ResolveRootThemeInput["documentTheme"];
    expect(resolve({ documentTheme: bad, colorScheme: "dark" }).colorScheme).toBe("dark");
  });

  test.each(["light", "dark", "auto", undefined] as const)(
    "print is always light (prop %s, document dark)",
    (scheme) => {
      const r = resolve({
        target: "print",
        colorScheme: scheme,
        documentTheme: { colorScheme: "dark" },
      });
      expect(r.colorScheme).toBe("light");
    },
  );
});

describe("useColorScheme / systemColorScheme", () => {
  const Probe = ({ setting }: { setting: "light" | "dark" | "auto" | undefined }) =>
    createElement("i", null, String(useColorScheme(setting)));

  test("light and dark pass through, also on the server", () => {
    expect(renderToString(createElement(Probe, { setting: "light" }))).toContain("light");
    expect(renderToString(createElement(Probe, { setting: "dark" }))).toContain("dark");
  });

  test("auto and undefined write no attribute on the server (no matchMedia there)", () => {
    expect(renderToString(createElement(Probe, { setting: "auto" }))).toContain("undefined");
    expect(renderToString(createElement(Probe, { setting: undefined }))).toContain("undefined");
  });

  test("systemColorScheme reads prefers-color-scheme: dark; no matchMedia means undefined", () => {
    const win = (matches: boolean) =>
      ({
        matchMedia: (q: string) => ({ matches: q === "(prefers-color-scheme: dark)" && matches }),
      }) as unknown as Window;
    expect(systemColorScheme(win(true))).toBe("dark");
    expect(systemColorScheme(win(false))).toBe("light");
    expect(systemColorScheme({} as Window)).toBeUndefined();
    expect(systemColorScheme(undefined)).toBeUndefined();
  });

  // subscribeSystem takes the window so the old and the missing MediaQueryList APIs can be stubbed.
  describe("subscribeSystem", () => {
    const winWith = (query: unknown) => ({ matchMedia: () => query }) as unknown as Window;

    test("modern MediaQueryList: addEventListener, and removeEventListener on unsubscribe", () => {
      const calls: unknown[][] = [];
      const onChange = () => {};
      const query = {
        addEventListener: (type: string, fn: unknown) => calls.push(["add", type, fn]),
        removeEventListener: (type: string, fn: unknown) => calls.push(["remove", type, fn]),
      };
      const off = subscribeSystem(onChange, winWith(query));
      off();
      expect(calls).toEqual([
        ["add", "change", onChange],
        ["remove", "change", onChange],
      ]);
    });

    test("no addEventListener (old Safari): falls back to addListener / removeListener", () => {
      const seen: unknown[] = [];
      const onChange = () => {};
      const query = {
        addListener: (fn: unknown) => seen.push(["add", fn]),
        removeListener: (fn: unknown) => seen.push(["remove", fn]),
      };
      const off = subscribeSystem(onChange, winWith(query));
      off();
      expect(seen).toEqual([
        ["add", onChange],
        ["remove", onChange],
      ]);
    });

    test("neither API: a no-op unsubscribe, no throw", () => {
      const off = subscribeSystem(() => {}, winWith({ matches: true }));
      expect(typeof off).toBe("function");
      expect(() => off()).not.toThrow();
    });

    test("no matchMedia or no window: a no-op unsubscribe", () => {
      expect(() => subscribeSystem(() => {}, {} as Window)()).not.toThrow();
      expect(() => subscribeSystem(() => {}, undefined)()).not.toThrow();
    });
  });
});
