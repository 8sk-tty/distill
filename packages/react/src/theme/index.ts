/**
 * Root theme (design m3.md 3.1; T1). `resolveRootTheme` is pure and runs for BOTH roots (the print copy passes
 * `target: "print"`); `useColorScheme` runs for both too. The renderer does not pass the prop to it directly: it
 * passes `rootTheme.colorScheme`, which `resolveRootTheme` has already settled (the document's `theme.colorScheme`
 * first, when `allowDocumentTheme` is true and the value is usable, then the `colorScheme` prop; always "light"
 * for `target: "print"`). The signatures are frozen in `internal/contracts.ts`.
 *
 * Palette order: (1) the document `theme.palette`, when `allowDocumentTheme` is true and the value is usable;
 * (2) the `palette` prop (an invalid prop is ignored with `palette_invalid`); (3) the CSS variables of v0.1
 * (`--distill-chart-N`, the host's `--chart-N` under `theme="shadcn"`, then the preset in theme.css).
 * A palette is written to the root `style` as `--ds-series-1..12`. Only strings that passed the colour pattern
 * (or the constant `var(--ds-preset-N)`) ever reach the style, so no CSS can get in through a colour.
 */
import { useSyncExternalStore } from "react";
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

/** Number of colours in the default preset (`--ds-preset-1..8` in theme.css). */
const PRESET_COLORS = 8;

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

type UsablePalette = { kind: "preset" } | { kind: "colors"; colors: string[] };
type PaletteChoice = UsablePalette | { kind: "invalid"; badIndex: number };

function choosePalette(value: unknown): PaletteChoice {
  if (value === "default") return { kind: "preset" };
  const parsed = parseColors(value);
  return "colors" in parsed
    ? { kind: "colors", colors: parsed.colors }
    : { kind: "invalid", badIndex: parsed.badIndex };
}

/** All twelve `--ds-series-N`. The colours cycle (`palette[(N-1) % k]`), the preset repeats its eight. */
function seriesStyle(choice: UsablePalette): Record<string, string> {
  const style: Record<string, string> = {};
  for (let n = 1; n <= PALETTE_MAX_COLORS; n++) {
    style[`--ds-series-${n}`] =
      choice.kind === "preset"
        ? `var(--ds-preset-${((n - 1) % PRESET_COLORS) + 1})`
        : choice.colors[(n - 1) % choice.colors.length]!;
  }
  return style;
}

function isScheme(value: unknown): value is ColorSchemeSetting {
  return value === "light" || value === "dark" || value === "auto";
}

export const resolveRootTheme: ResolveRootTheme = (input) => {
  const diagnostics: RendererDiagnostic[] = [];

  // The prop first, so an invalid one is reported even when the document palette wins.
  let fromProp: UsablePalette | undefined;
  if (input.palette !== undefined) {
    const choice = choosePalette(input.palette);
    if (choice.kind === "invalid") {
      diagnostics.push({
        code: "palette_invalid",
        severity: "warning",
        category: "semantic",
        path: choice.badIndex >= 0 ? ["props", "palette", choice.badIndex] : ["props", "palette"],
        message:
          choice.badIndex >= 0
            ? "The `palette` prop has a colour that is not #rgb or #rrggbb: the prop is ignored."
            : 'The `palette` prop must be "default" or 1 to 12 colours (#rgb or #rrggbb): the prop is ignored.',
      });
    } else fromProp = choice;
  }

  // The document palette (the parser already dropped bad values; they are checked again here).
  let fromDocument: UsablePalette | undefined;
  const doc = input.allowDocumentTheme ? input.documentTheme : undefined;
  if (doc?.palette !== undefined) {
    const choice = choosePalette(doc.palette);
    if (choice.kind !== "invalid") fromDocument = choice;
  }

  const chosen = fromDocument ?? fromProp;
  const documentScheme = isScheme(doc?.colorScheme) ? doc.colorScheme : undefined;
  const scheme = documentScheme ?? input.colorScheme;

  return {
    palette: chosen?.kind === "colors" ? chosen.colors : undefined,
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
