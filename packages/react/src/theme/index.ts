/**
 * Root theme. STUB from C2a (the consumer's file, owned by T1): the signatures are frozen here,
 * T1 replaces the bodies. The renderer calls `resolveRootTheme` for BOTH roots (the print copy
 * passes `target: "print"`) and `useColorScheme` for the screen root only.
 */
import type {
  ColorSchemeSetting,
  ResolveRootTheme,
  UseColorScheme,
} from "../internal/contracts.ts";

/** Stub: no palette, print is always light, nothing is written to the root style. */
export const resolveRootTheme: ResolveRootTheme = (input) => ({
  palette: undefined,
  colorScheme: input.target === "print" ? "light" : input.colorScheme,
  style: {},
  diagnostics: [],
});

/** Stub: "light" / "dark" pass through, "auto" and undefined write no attribute. */
export const useColorScheme: UseColorScheme = (setting: ColorSchemeSetting | undefined) =>
  setting === "light" || setting === "dark" ? setting : undefined;
