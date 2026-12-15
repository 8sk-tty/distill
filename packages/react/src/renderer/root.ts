import type { CSSProperties } from "react";
import { RTL_LANGUAGES } from "../internal/constants.ts";
import { ATTR, type EffectiveMode, type SpanWidth } from "../internal/contracts.ts";
import { resolveSpan } from "../layout/index.ts";
import type { Target, Tier } from "../types.ts";

/** The print root has no container-type (design ch.9); screen roots are the container the tier measures. */
export function rootStyle(target: Target): CSSProperties | undefined {
  return target === "print" ? undefined : { containerType: "inline-size" };
}

/** `dir` prop → "ltr" / "rtl". "auto" is rtl for the locales in `RTL_LANGUAGES`, else ltr. */
export function resolveDir(dir: "ltr" | "rtl" | "auto" | undefined, locale: string): "ltr" | "rtl" {
  if (dir === "rtl") return "rtl";
  if (dir !== "auto") return "ltr";
  const language = locale.toLowerCase().split(/[-_]/)[0] ?? "";
  return (RTL_LANGUAGES as readonly string[]).includes(language) ? "rtl" : "ltr";
}

/**
 * The v0.3 attributes of a root element, shared by the screen root and the print copy:
 * `dir`, `data-ds-density` (the print copy always passes "comfortable") and `data-ds-scheme`
 * (omitted while the scheme is undefined).
 */
export function rootAttributes(input: {
  dir: "ltr" | "rtl";
  density: "comfortable" | "compact";
  scheme: "light" | "dark" | undefined;
}): Record<string, string> {
  const attrs: Record<string, string> = { dir: input.dir, [ATTR.density]: input.density };
  if (input.scheme !== undefined) attrs[ATTR.scheme] = input.scheme;
  return attrs;
}

/**
 * Width of the root node: always the full row. `resolveSpan(undefined, ...)` ignores the root's
 * own `layout.colSpan`, so a root that has one is still the whole document.
 */
export function rootWidth(mode: EffectiveMode, tier: Tier): SpanWidth {
  return resolveSpan(undefined, mode, tier);
}
