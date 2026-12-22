// The colour scheme and the resolved colours an adapter gets (docs/design/v1/m6.md 3.1). The Renderer reads both from
// the render root: the computed `color-scheme` when the `colorScheme` prop is omitted, and, for an adapter that cannot
// read CSS variables, each colour painted on a 1px canvas. Ctrl+P (`beforeprint`) leaves no time to read, so a light
// reading is prepared while the screen is shown and passed as it is.
import { useEffect, useRef, useState } from "react";
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";
import { subscribeSystem, systemColorScheme } from "../../theme/index.ts";
import type { ColorSchemeSetting } from "../../internal/contracts.ts";

export type Scheme = "light" | "dark";

/** One reading of the colours: under which scheme and for which list it was taken. null: not resolvable. */
interface Reading {
  scheme: Scheme;
  key: string;
  colors: Record<string, string | null>;
}

export interface ChartColorsInput {
  /** The chart's own element, inside the render root. */
  host: HTMLElement | null;
  /** The settled `colorScheme` (document theme, then prop); undefined when neither sets one. */
  setting: ColorSchemeSetting | undefined;
  print: boolean;
  /** The `beforeprint` re-render: no new reading, the prepared light one is used. */
  snapshot: boolean;
  /** The CSS colour strings to resolve; empty when the adapter needs none. */
  colors: readonly string[];
  /** Changes when the resolved palette may have changed. */
  themeKey: string;
  /** The style (`--ds-series-*`) of the print theme's root, for the light reading. */
  printStyle: Readonly<Record<string, string>>;
  /** Every colour a chart can be asked to draw with, all prepared for Ctrl+P. */
  prepare: readonly string[];
}

export interface ChartColors {
  colorScheme: Scheme;
  /** The reading that fits what is shown now; undefined until there is one (and when nothing is to be resolved). */
  resolved: Readonly<Record<string, string | null>> | undefined;
}

const ATTRIBUTES = ["class", "data-theme", "style", "data-ds-scheme", "data-ds-theme"];

/**
 * The light readings per render root and print palette, one entry per CSS colour. The print tree can mount a chart
 * anew, which has no state of its own yet, and can ask for other colours than the screen did (other rows, so other
 * slices or reference lines): every colour a chart can get is prepared, not only those on screen.
 */
const lightReadings = new WeakMap<Element, Map<string, Map<string, string | null>>>();

/** `#rrggbb` of a CSS colour as the browser paints it, or null when the canvas cannot take it. Alpha is dropped. */
function paintedHex(context: CanvasRenderingContext2D, value: string): string | null {
  // An unparseable value leaves `fillStyle` as it was, so two different starting values stay different.
  context.fillStyle = "#000000";
  context.fillStyle = value;
  const first = context.fillStyle;
  context.fillStyle = "#ffffff";
  context.fillStyle = value;
  if (value === "" || context.fillStyle !== first) return null;
  context.clearRect(0, 0, 1, 1);
  context.fillRect(0, 0, 1, 1);
  const data = context.getImageData(0, 0, 1, 1).data;
  return `#${[0, 1, 2].map((i) => (data[i] ?? 0).toString(16).padStart(2, "0")).join("")}`;
}

/** Two text colours no palette is likely to use: a probe that takes its parent's colour differs between them. */
const SENTINELS = ["#010203", "#040506"];

/**
 * The computed `color` of `css` under `root`, or null when the browser cannot use it. A missing or invalid variable
 * is accepted as a string and then inherits the parent's colour, so the value is read under two different parents.
 * New elements each time: a host's CSS transition cannot delay what is read.
 */
function computedColor(root: Element, css: string): string | null {
  const read = SENTINELS.map((sentinel) => {
    const parent = root.ownerDocument.createElement("span");
    const probe = root.ownerDocument.createElement("span");
    parent.style.color = sentinel;
    probe.style.color = css;
    if (probe.style.color === "") return null;
    parent.appendChild(probe);
    root.appendChild(parent);
    const value = getComputedStyle(probe).color;
    root.removeChild(parent);
    return value;
  });
  return read[0] !== null && read[0] === read[1] ? (read[0] ?? null) : null;
}

/** Resolves every colour (computed `color`, so variables and `oklch()` work) to `#rrggbb`. */
function readColors(root: Element, colors: readonly string[]): Record<string, string | null> {
  const context = root.ownerDocument
    .createElement("canvas")
    .getContext?.("2d", { willReadFrequently: true });
  const out: Record<string, string | null> = {};
  for (const css of colors) {
    const value = context ? computedColor(root, css) : null;
    out[css] = context && value !== null ? paintedHex(context, value) : null;
  }
  return out;
}

/** The colours under an off-screen light root with the print palette (no `data-distill-target`, theme.css). */
function readLightColors(
  host: Element,
  printStyle: Readonly<Record<string, string>>,
  colors: readonly string[],
): Record<string, string | null> {
  const root = host.ownerDocument.createElement("div");
  root.setAttribute("class", "ds-root");
  root.setAttribute("data-ds-scheme", "light");
  for (const [name, value] of Object.entries(printStyle)) root.style.setProperty(name, value);
  root.style.position = "absolute";
  root.style.visibility = "hidden";
  root.style.width = "0";
  root.style.height = "0";
  root.style.overflow = "hidden";
  host.appendChild(root);
  const out = readColors(root, colors);
  host.removeChild(root);
  return out;
}

const same = (a: Reading | undefined, b: Reading) => JSON.stringify(a) === JSON.stringify(b);

/** What one look at the page finds. `ready`: every prepared colour, light (empty in print). */
interface Look {
  scheme: Scheme;
  colors: Record<string, string | null>;
  ready: Record<string, string | null>;
}

export function useChartColors(input: ChartColorsInput): ChartColors {
  const { host, setting, print, snapshot, colors, themeKey, printStyle, prepare } = input;
  const printKey = JSON.stringify(printStyle);
  const key = JSON.stringify([colors, themeKey]);
  const [scheme, setScheme] = useState<Scheme>("light");
  const [live, setLive] = useState<Reading | undefined>(undefined);
  const [light, setLight] = useState<Reading | undefined>(undefined);
  // Looks again, for the observer below: a host switched its theme (an attribute of the root or an ancestor, the
  // renderer's own `data-ds-theme` among them, or the OS scheme). State changes only when what is found differs, because any re-render restarts a chart's animation.
  const again = useRef<() => void>(undefined);

  useEffect(() => {
    if (host === null) return;
    const check = () => again.current?.();
    const unsubscribe = subscribeSystem(check);
    if (typeof MutationObserver !== "function") return unsubscribe;
    const observer = new MutationObserver(check);
    for (let el: Element | null = host.closest(".ds-root") ?? host; el; el = el.parentElement)
      observer.observe(el, { attributes: true, attributeFilter: ATTRIBUTES });
    return () => {
      observer.disconnect();
      unsubscribe();
    };
  }, [host]);

  // oxlint-disable react/exhaustive-deps -- `key` stands for `colors`, `themeKey` for `printStyle` and `prepare`
  useIsomorphicLayoutEffect(() => {
    again.current = undefined;
    if (host === null) return;
    const root = host.closest(".ds-root") ?? host;
    if (snapshot) {
      if (colors.length === 0) return;
      const ready = lightReadings.get(root)?.get(printKey);
      // not prepared: the colour counts as not resolvable
      const read = Object.fromEntries(colors.map((css) => [css, ready?.get(css) ?? null]));
      setLight({ scheme: "light", key, colors: read });
      return;
    }
    const look = (): Look => {
      let next: Scheme = "light";
      if (!print) {
        if (setting === "light" || setting === "dark") next = setting;
        else if (setting === "auto") next = systemColorScheme() ?? "light";
        else if (typeof getComputedStyle === "function")
          next = getComputedStyle(root).colorScheme?.trim() === "dark" ? "dark" : "light";
      }
      if (colors.length === 0) return { scheme: next, colors: {}, ready: {} };
      // A print tree is shown light, but in screen media a dark host still makes its root dark (theme.css pins light
      // only inside `@media print`), so print reads under the light root as the Ctrl+P preparation does.
      if (print)
        return { scheme: next, colors: readLightColors(host, printStyle, colors), ready: {} };
      return {
        scheme: next,
        colors: readColors(root, colors),
        ready: readLightColors(host, printStyle, [...new Set([...prepare, ...colors])]),
      };
    };
    let seen = "";
    const apply = () => {
      const found = look();
      const text = JSON.stringify(found);
      if (text === seen) return;
      seen = text;
      setScheme(found.scheme);
      if (colors.length === 0) return;
      const reading: Reading = { scheme: found.scheme, key, colors: found.colors };
      setLive((prev) => (same(prev, reading) ? prev : reading));
      if (print) return;
      const ofRoot = lightReadings.get(root) ?? new Map<string, Map<string, string | null>>();
      // merged: another chart under this root may have prepared colours this one does not ask for
      const ready = ofRoot.get(printKey) ?? new Map<string, string | null>();
      for (const [css, hex] of Object.entries(found.ready)) ready.set(css, hex);
      lightReadings.set(root, ofRoot.set(printKey, ready));
      const prepared: Reading = {
        scheme: "light",
        key,
        colors: Object.fromEntries(colors.map((css) => [css, found.ready[css] ?? null])),
      };
      setLight((prev) => (same(prev, prepared) ? prev : prepared));
    };
    apply();
    again.current = apply;
  }, [host, setting, print, snapshot, key]);
  // oxlint-enable react/exhaustive-deps

  const colorScheme: Scheme = print
    ? "light"
    : setting === "light" || setting === "dark"
      ? setting
      : scheme;
  const reading = snapshot ? light : live;
  const fits = reading !== undefined && reading.key === key && reading.scheme === colorScheme;
  return { colorScheme, resolved: fits ? reading.colors : undefined };
}
