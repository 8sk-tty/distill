/**
 * Root theme (design m3.md 3.1; T1). `resolveRootTheme` is pure and runs for BOTH roots (the print copy passes
 * `target: "print"`); `useColorScheme` runs for both too. The renderer does not pass the prop to it directly: it
 * passes `rootTheme.colorScheme`, which `resolveRootTheme` has already settled (the document's `theme.colorScheme`
 * first, when `allowDocumentTheme` is true and the value is usable, then the `colorScheme` prop; always "light"
 * for `target: "print"`). The signatures are frozen in `internal/contracts.ts`.
 *
 * Palette order: (1) on a print tree, the `printPalette` prop; (2) the document `theme.palette`, when
 * `allowDocumentTheme` is true and the value is usable; (3) the `palette` prop; (4) the CSS variables of v0.1
 * (`--distill-chart-N`, the host's `--chart-N` under `theme="shadcn"`, then the default preset in theme.css).
 * An invalid `palette` or `printPalette` is ignored with `palette_invalid`, whatever the target.
 * A palette is written to the root `style` as `--ds-series-1..12`. Only strings that passed the colour pattern
 * (or a `var(--ds-preset-…)` built from a preset name of the schema) ever reach the style, so no CSS can get in
 * through a colour.
 */
import { useSyncExternalStore } from "react";
import type { PalettePreset } from "@8sk-tty/distill-schema";
import { PALETTE_PRESETS } from "./palettes.ts";
import type {
  ColorSchemeSetting,
  ResolveRootTheme,
  UseColorScheme,
} from "../internal/contracts.ts";
import { PALETTE_MAX_COLORS } from "../internal/constants.ts";
import type { RendererDiagnostic } from "../types.ts";

/**
 * The same pattern as `COLOR_PATTERN` in the schema package (`#rgb` or `#rrggbb`). The schema package does not
 * export it, so it is repeated here; theme-resolve.test.ts pins the accepted and rejected shapes.
 */
const COLOR_PATTERN = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** `#abc` -> `#aabbcc`; everything lower case. Only call with a string that matches `COLOR_PATTERN`. */
function normalizeColor(color: string): string {
  const hex = color.slice(1).toLowerCase();
  return hex.length === 3 ? `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}` : `#${hex}`;
}

/**
 * The normalised colours of a palette array, or undefined when it is not 1-12 valid colour strings.
 * `badIndex` is the first entry that failed (for the diagnostic path), or -1 when the shape is wrong.
 */
function parseColors(value: unknown): { colors: string[] } | { badIndex: number } {
  if (!Array.isArray(value) || value.length < 1 || value.length > PALETTE_MAX_COLORS) {
    return { badIndex: -1 };
  }
  const colors: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const c: unknown = value[i];
    if (typeof c !== "string" || !COLOR_PATTERN.test(c)) return { badIndex: i };
    colors.push(normalizeColor(c));
  }
  return { colors };
}

type UsablePalette = { kind: "preset"; name: PalettePreset } | { kind: "colors"; colors: string[] };
type PaletteChoice = UsablePalette | { kind: "invalid"; badIndex: number };

function choosePalette(value: unknown): PaletteChoice {
  // The table's keys are the preset names (its type has one per name of the schema).
  const name = (Object.keys(PALETTE_PRESETS) as PalettePreset[]).find((n) => n === value);
  if (name !== undefined) return { kind: "preset", name };
  const parsed = parseColors(value);
  return "colors" in parsed
    ? { kind: "colors", colors: parsed.colors }
    : { kind: "invalid", badIndex: parsed.badIndex };
}

const colorCountOf = (choice: UsablePalette): number =>
  choice.kind === "colors" ? choice.colors.length : PALETTE_PRESETS[choice.name].light.length;

/** All twelve `--ds-series-N`. The colours cycle (`colour[(N-1) % k]`), a preset through its own variables. */
function seriesStyle(choice: UsablePalette): Record<string, string> {
  const count = colorCountOf(choice);
  const style: Record<string, string> = {};
  for (let n = 1; n <= PALETTE_MAX_COLORS; n++) {
    const i = (n - 1) % count;
    style[`--ds-series-${n}`] =
      choice.kind === "colors"
        ? choice.colors[i]!
        : choice.name === "default"
          ? `var(--ds-preset-${i + 1})`
          : `var(--ds-preset-${choice.name}-${i + 1})`;
  }
  return style;
}

function isScheme(value: unknown): value is ColorSchemeSetting {
  return value === "light" || value === "dark" || value === "auto";
}

export const resolveRootTheme: ResolveRootTheme = (input) => {
  const diagnostics: RendererDiagnostic[] = [];

  /** The choice of a prop; an invalid value is reported and ignored. */
  const fromProps = (prop: "palette" | "printPalette"): UsablePalette | undefined => {
    if (input[prop] === undefined) return undefined;
    const choice = choosePalette(input[prop]);
    if (choice.kind !== "invalid") return choice;
    diagnostics.push({
      code: "palette_invalid",
      severity: "warning",
      category: "semantic",
      path: choice.badIndex >= 0 ? ["props", prop, choice.badIndex] : ["props", prop],
      message:
        choice.badIndex >= 0
          ? `The \`${prop}\` prop has a colour that is not #rgb or #rrggbb: the prop is ignored.`
          : `The \`${prop}\` prop must be "default", "colorblind", "grayscale" or 1 to 12 colours (#rgb or #rrggbb): the prop is ignored.`,
    });
    return undefined;
  };
  // Both props first, so an invalid one is reported even when another palette wins.
  const fromProp = fromProps("palette");
  const fromPrintProp = fromProps("printPalette");

  // The document palette (the parser already dropped bad values; they are checked again here).
  let fromDocument: UsablePalette | undefined;
  const doc = input.allowDocumentTheme ? input.documentTheme : undefined;
  if (doc?.palette !== undefined) {
    const choice = choosePalette(doc.palette);
    if (choice.kind !== "invalid") fromDocument = choice;
  }

  const chosen =
    (input.target === "print" ? fromPrintProp : undefined) ?? fromDocument ?? fromProp;
  const documentScheme = isScheme(doc?.colorScheme) ? doc.colorScheme : undefined;
  const scheme = documentScheme ?? input.colorScheme;

  const resolved: UsablePalette = chosen ?? { kind: "preset", name: "default" };

  return {
    palette: chosen?.kind === "colors" ? chosen.colors : undefined,
    preset: resolved.kind === "preset" ? resolved.name : undefined,
    colorCount: colorCountOf(resolved),
    colorScheme: input.target === "print" ? "light" : scheme,
    style: chosen ? seriesStyle(chosen) : {},
    diagnostics,
  };
};

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** The OS scheme, or undefined where there is no `matchMedia` (the server, old runtimes). */
export function systemColorScheme(
  win: Pick<Window, "matchMedia"> | undefined = typeof window === "undefined" ? undefined : window,
): "light" | "dark" | undefined {
  if (!win || typeof win.matchMedia !== "function") return undefined;
  return win.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

const subscribeNothing = () => () => {};

/**
 * Follow the OS scheme. Current browsers have `addEventListener` on a MediaQueryList; Safari before 14 only
 * has `addListener` / `removeListener`. With neither (or no `matchMedia`) there is nothing to follow, so the
 * unsubscribe is a no-op and the scheme stays what the first read gave. `win` is a parameter so tests can stub it.
 */
export function subscribeSystem(
  onChange: () => void,
  win: Pick<Window, "matchMedia"> | undefined = typeof window === "undefined" ? undefined : window,
): () => void {
  if (!win || typeof win.matchMedia !== "function") return () => {};
  const query = win.matchMedia(DARK_QUERY);
  if (typeof query.addEventListener === "function") {
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }
  if (typeof query.addListener === "function") {
    query.addListener(onChange);
    return () => query.removeListener(onChange);
  }
  return () => {};
}

const serverSnapshot = (): undefined => undefined;

/**
 * "light" / "dark" pass through. "auto" follows `prefers-color-scheme` on screen: the server and the first
 * client render (hydration) give undefined, so no attribute is written and the markup matches; the real value
 * arrives right after. undefined (no `colorScheme`) writes no attribute, so a host's `.dark` still decides.
 */
export const useColorScheme: UseColorScheme = (setting) => {
  const auto = setting === "auto";
  const system = useSyncExternalStore(
    auto ? subscribeSystem : subscribeNothing,
    auto ? () => systemColorScheme() : serverSnapshot,
    serverSnapshot,
  );
  if (setting === "light" || setting === "dark") return setting;
  return auto ? system : undefined;
};
