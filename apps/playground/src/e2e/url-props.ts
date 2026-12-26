// URL -> the v0.3 Renderer props of the e2e page (main.tsx). Pure, so apps/playground/test/url-props.test.ts can
// run it without a browser. A value this file does not know is dropped (the key is left out, not passed on), so the
// Renderer gets its own default; the same goes for JSON entries of the wrong shape.
//
//   palette=default            colorScheme=light|dark|auto   dir=ltr|rtl|auto   density=comfortable|compact
//   editable=1                 reviewBadge=1        pagePreview=1
//   hiddenSeries=<json>        {"<chart block id>":["<series>"]}   -> defaultState.hiddenSeries
//   openSections=<json>        {"<section id>":true|false}         -> defaultState.openSections
//                              (the same shapes as `state` in samples/manifest.json `props`)
// Host behaviour that is not a Renderer prop (the page acts on it):
//   cursor=paged|no-total      serve `paging: "cursor"` datasets from e2e/fixtures/resolver.ts (no-total: no `total`; 1 = paged)
//   cursorSizes=37 | 37,0,250   with cursor=: rows per response, in a cycle, instead of the asked pageSize (0 = empty)
//   cursorChange=1             with cursorSizes=: the first response asked again holds one row less, once
//   editFail=1                 the onBlockEdit host rejects instead of applying the edit
//   editDelayMs=<0..60000>     the onBlockEdit host answers after this long
import type { DistillRendererProps, DistillState, PalettePreset } from "@8sk-tty/distill";

type Prop<K extends keyof DistillRendererProps> = NonNullable<DistillRendererProps[K]>;

type Assert<T extends true> = T;
type Covers<Wanted, Listed extends Wanted> = [Wanted] extends [Listed] ? true : false;

// The Renderer exports the types, not the value lists. ListsAreExhaustive stops compiling when a value is added there.
const PALETTES = ["default", "colorblind", "grayscale"] as const satisfies readonly PalettePreset[];
const COLOR_SCHEMES = ["light", "dark", "auto"] as const satisfies readonly Prop<"colorScheme">[];
const DIRS = ["ltr", "rtl", "auto"] as const satisfies readonly Prop<"dir">[];
const DENSITIES = ["comfortable", "compact"] as const satisfies readonly Prop<"density">[];
export type ListsAreExhaustive = [
  Assert<Covers<PalettePreset, (typeof PALETTES)[number]>>,
  Assert<Covers<Prop<"colorScheme">, (typeof COLOR_SCHEMES)[number]>>,
  Assert<Covers<Prop<"dir">, (typeof DIRS)[number]>>,
  Assert<Covers<Prop<"density">, (typeof DENSITIES)[number]>>,
];

export type CursorFixture = "paged" | "no-total";

export interface UrlProps {
  /** Spread onto `DistillRenderer`; a key is present only when the URL gave a valid value. */
  props: Pick<
    DistillRendererProps,
    | "palette"
    | "colorScheme"
    | "dir"
    | "density"
    | "editable"
    | "reviewBadge"
    | "pagePreview"
    | "defaultState"
  >;
  /** null = no cursor resolver. */
  cursor: CursorFixture | null;
  /** The rows per cursor response; undefined = the asked pageSize. */
  cursorSizes?: number[] | undefined;
  /** The first response asked again holds one row less, once. */
  cursorChange?: boolean | undefined;
  editFail: boolean;
  editDelayMs: number;
}

const MAX_EDIT_DELAY_MS = 60_000;

function oneOf<T extends string>(list: readonly T[], value: string | null): T | undefined {
  return list.find((item) => item === value);
}

function jsonObject(raw: string | null): Record<string, unknown> | undefined {
  if (raw === null) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/** Keeps the entries `keep` accepts; `Object.fromEntries` defines own keys, so `__proto__` is an ordinary key. */
function pick<T>(raw: string | null, keep: (v: unknown) => v is T): Record<string, T> | undefined {
  const object = jsonObject(raw);
  if (!object) return undefined;
  const entries = Object.entries(object).filter((e): e is [string, T] => keep(e[1]));
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === "string");
const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";

export const NO_STATE: DistillState = { switch: {}, sort: {} };

/**
 * The props and the parent's starting state for a controlled parent (`scenario=controlled`). `defaultState` is for an
 * uncontrolled Renderer; next to a `state` prop it would be a second source of truth, so it seeds the parent's own
 * state instead and is left out of the props.
 */
export function controlledProps(props: UrlProps["props"]): {
  props: Omit<UrlProps["props"], "defaultState">;
  initialState: DistillState;
} {
  const { defaultState, ...rest } = props;
  return { props: rest, initialState: { ...NO_STATE, ...defaultState } };
}

export function readUrlProps(search: string): UrlProps {
  const p = new URLSearchParams(search);
  const props: UrlProps["props"] = {};

  const palette = oneOf(PALETTES, p.get("palette"));
  if (palette) props.palette = palette;
  const colorScheme = oneOf(COLOR_SCHEMES, p.get("colorScheme"));
  if (colorScheme) props.colorScheme = colorScheme;
  const dir = oneOf(DIRS, p.get("dir"));
  if (dir) props.dir = dir;
  const density = oneOf(DENSITIES, p.get("density"));
  if (density) props.density = density;
  if (p.get("editable") === "1") props.editable = true;
  if (p.get("reviewBadge") === "1") props.reviewBadge = true;
  if (p.get("pagePreview") === "1") props.pagePreview = true;

  const hiddenSeries = pick(p.get("hiddenSeries"), isStringArray);
  const openSections = pick(p.get("openSections"), isBoolean);
  if (hiddenSeries || openSections) {
    const state: Partial<DistillState> = {};
    if (hiddenSeries) state.hiddenSeries = hiddenSeries;
    if (openSections) state.openSections = openSections;
    props.defaultState = state;
  }

  const cursor = p.get("cursor");
  const sizes = p.get("cursorSizes") ?? "";
  const delay = p.get("editDelayMs") ?? "";
  const editDelayMs = /^[0-9]+$/.test(delay) ? Number(delay) : 0;
  return {
    props,
    cursor:
      cursor === "1" || cursor === "paged" ? "paged" : cursor === "no-total" ? "no-total" : null,
    // Only empty responses would never end.
    cursorSizes:
      /^[0-9]+(,[0-9]+)*$/.test(sizes) && /[1-9]/.test(sizes)
        ? sizes.split(",").map(Number)
        : undefined,
    cursorChange: p.get("cursorChange") === "1" ? true : undefined,
    editFail: p.get("editFail") === "1",
    editDelayMs: editDelayMs <= MAX_EDIT_DELAY_MS ? editDelayMs : 0,
  };
}
