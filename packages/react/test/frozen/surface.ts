// What the react package publishes today, in the form the frozen baseline stores it. Values come from the
// source: imported where the code names them, else matched in the line that applies the default. A default
// that cannot be found any more reads as NOT_FOUND, which the checker reports as a change.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Places, TypeShape } from "../../../schema/test/frozen/additive.ts";
import {
  emitDeclarations,
  exportNames,
  read,
  stripComments,
  typeClosure,
} from "../../../schema/test/frozen/source.ts";
import { LABEL_GAP } from "../../src/blocks/chart/label-thinning.ts";
import { axisOf, kindOf } from "../../src/blocks/chart/plan.ts";
import { skeletonHeightPx } from "../../src/blocks/table/constants.ts";
import { MAX_ROW_HEIGHT_PX, MIN_ROW_HEIGHT_PX } from "../../src/blocks/table/row-height.tsx";
import { messages } from "../../src/i18n/index.ts";
import {
  DEFAULT_READY_TIMEOUT_MS,
  MIN_TOUCH_TARGET_PX,
  RTL_LANGUAGES,
  rowHeightPx,
} from "../../src/internal/constants.ts";
import { resolveDir } from "../../src/renderer/root.ts";
import { currentSlide } from "../../src/renderer/slides-controller.ts";
import { REPEAT_COLUMNS } from "../../src/slides/plan/rows.ts";
import { resolveRootTheme } from "../../src/theme/index.ts";
import { PALETTE_PRESETS } from "../../src/theme/palettes.ts";

const PACKAGE = join(import.meta.dir, "../..");
const SRC = join(PACKAGE, "src");
const SCHEMA_ENTRY = join(PACKAGE, "../schema/src/index.ts");
export const PROPS = "DistillRendererProps";

export type ReactBaseline = {
  subpaths: string[];
  exports: string[];
  types: Record<string, TypeShape>;
  rendererCodes: string[];
  messageKeys: string[];
  cssVariables: string[];
  defaults: Record<string, unknown>;
};

export const NOT_FOUND = "<not found in the code>";

const sources = (): string[] =>
  (readdirSync(SRC, { recursive: true }) as string[])
    .filter((f) => /\.(tsx?|css)$/.test(f))
    .sort()
    .map((f) => join(SRC, f));

export function cssVariables(texts: string[]): string[] {
  const found = new Set<string>();
  for (const text of texts)
    // A name followed by "-" is the fixed part of a template or a wildcard, not a variable.
    for (const [name] of stripComments(text).matchAll(/--distill(?:-[a-z0-9]+)+(?![-a-z0-9])/g))
      found.add(name);
  return [...found].sort();
}

function keys(node: object, prefix = ""): string[] {
  return Object.entries(node).flatMap(([key, value]) =>
    value && typeof value === "object" ? keys(value, `${prefix}${key}.`) : [`${prefix}${key}`],
  );
}

/** The first group (else the whole match) of `pattern` in a source file. */
function pick(file: string, pattern: RegExp): string {
  const match = pattern.exec(read(join(SRC, file)));
  return match ? (match[1] ?? match[0]) : NOT_FOUND;
}

/** `value`, as long as the line that applies it is still there. */
const when = (file: string, pattern: RegExp, value: unknown): unknown =>
  pick(file, pattern) === NOT_FOUND ? NOT_FOUND : value;

/** Every distinct number `pattern` captures in the component sources. */
function numbers(pattern: RegExp): number[] {
  const found = new Set<number>();
  for (const file of sources())
    for (const m of read(file).matchAll(pattern)) found.add(Number(m[1]));
  return [...found].sort((a, b) => a - b);
}

const SCHEMA_SRC = join(PACKAGE, "../schema/src");

/** Both packages' sources without comments: a default may be applied in either. */
function appliedSources(): string[] {
  const schema = (readdirSync(SCHEMA_SRC, { recursive: true }) as string[])
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts"))
    .sort()
    .map((f) => join(SCHEMA_SRC, f));
  return [...sources(), ...schema].map((f) => stripComments(readFileSync(f, "utf8")));
}

/**
 * Every place that applies a default, as the number of places per value written there. A default
 * read from one place and applied in another cannot change unseen: see `compareDefaults`.
 */
export function applications(texts: string[]): Record<string, Places> {
  const table: Record<string, RegExp> = {
    density: /density \?\? "(\w+)"/g,
    "row height when not given": /rowHeight(?: =| \?\?) rowHeightPx\("(\w+)"\)/g,
    "repeat.props.columns":
      /(?:columns : undefined\) \?\?|\bREPEAT_COLUMNS =|columns \?\?) (\d+|REPEAT_COLUMNS)\b/g,
    grid: /\bgrid \?\? "(\w+)"/g,
    dataLabels: /dataLabels === (true)/g,
    "crossFilter.field": /spec\.field : (x);|crossFilter\.field \?\? b\.props\.(x)\b/g,
    "url dataset format": /ds\.format \?\? "(\w+)"/g,
    allowedUrls: /allowedUrls(?: \?\? |: readonly string\[\] = )(NO_URLS\b|\[\])/g,
    showClaimWarnings: /showClaimWarnings === (true)/g,
    "dataset paging (not cursor)": /\.paging === "(cursor)"/g,
    "format (not markdown)": /format === "(markdown)"/g,
    "series axis": /\.axis \?\? "(\w+)"/g,
    "sort dir (not desc)": /\.dir === "(desc)"/g,
    "conditional format style": /rule\.style \?\? "(\w+)"/g,
    "conditional format target": /rule\.target \?\? "(\w+)"/g,
    "conditional format bar min": /rule\.min \?\? (\d+)/g,
    "section collapsible": /props\??\.collapsible === (true)/g,
    "section defaultOpen": /props\??\.defaultOpen !== (false)/g,
    "layout.colSpan": /(?:colSpan \?\?|\bCOLUMNS =) (\d+|COLUMNS)\b/g,
    "layout.minHeight": /minHeight \?\? (\d+)|wholeIn\(minHeight, 0, 1200, (\d+)\)/g,
    slide: /slide \?\? (\d+)/g,
  };
  return Object.fromEntries(
    Object.entries(table).map(([name, pattern]) => {
      const places: Record<string, number> = {};
      for (const text of texts)
        for (const [, ...groups] of text.matchAll(pattern)) {
          const value = groups.find((g) => g !== undefined)!;
          places[value] = (places[value] ?? 0) + 1;
        }
      return [`${name}: places`, { places }];
    }),
  );
}

/** printPalette omitted: print keeps the screen palette, on the light scheme. */
function printPaletteWhenOmitted(): string {
  const root = resolveRootTheme({
    target: "print",
    palette: "grayscale",
    printPalette: undefined,
    documentTheme: undefined,
    allowDocumentTheme: true,
    colorScheme: "dark",
  });
  return root.preset === "grayscale" && root.colorScheme === "light"
    ? "as on screen, light"
    : `${root.preset} / ${root.colorScheme}`;
}

/** palette and colorScheme omitted: the CSS variables decide the colours and the host decides light or dark. */
function themeWhenOmitted(): unknown {
  const root = resolveRootTheme({
    target: "screen",
    palette: undefined,
    printPalette: undefined,
    documentTheme: undefined,
    allowDocumentTheme: true,
    colorScheme: undefined,
  });
  return {
    preset: root.preset,
    palette: root.palette ?? "from CSS",
    scheme: root.colorScheme ?? "from the host",
    style: Object.keys(root.style),
  };
}

export function defaults(): Record<string, unknown> {
  const renderer = "renderer/distill-renderer.tsx";
  const logic = "blocks/chart/logic.ts";
  const conditional = "blocks/table/conditional.ts";
  const section = "../../schema/src/section-open.ts";
  return {
    // m3.md
    allowDocumentTheme: when(renderer, /props\.allowDocumentTheme !== false/, true),
    density: pick("blocks/table/index.tsx", /view\.density \?\? "(\w+)"/),
    "dir omitted / auto, Arabic / auto, English": [
      resolveDir(undefined, "ar"),
      resolveDir("auto", "ar"),
      resolveDir("auto", "en"),
    ],
    "dir auto rtl languages": [...RTL_LANGUAGES],
    "callout tone": pick("blocks/callout/index.tsx", /toneName : "(\w+)"/),
    "callout format (not markdown)": when(
      "blocks/callout/index.tsx",
      /format === "markdown"/,
      "text",
    ),
    "insight format (not markdown)": when(
      "blocks/insight/index.tsx",
      /format === "markdown"/,
      "text",
    ),
    reviewBadge: when(renderer, /props\.reviewBadge === true/, false),
    editable: when(renderer, /props\.editable === true/, false),
    imageOrigins:
      pick(renderer, /props\.imageOrigins \?\? NO_ORIGINS/) === NOT_FOUND
        ? NOT_FOUND
        : pick(renderer, /const NO_ORIGINS: readonly string\[\] = (\[\]);/),
    "palette default colour count": PALETTE_PRESETS.default.light.length,
    "palette and colorScheme omitted": themeWhenOmitted(),
    "kpi target label message": pick(
      "blocks/kpi-grid/index.tsx",
      /target\.label \?\? messages\.(\w+)/,
    ),
    "combo series type on a line / bar chart": [
      kindOf({ field: "a" }, "line"),
      kindOf({ field: "a" }, "bar"),
    ],
    "series axis": axisOf({ field: "a" }),
    "annotation axis": pick(logic, /r\.axis === "secondary" \? r\.axis : "(\w+)"/),
    "annotation tone": pick(logic, /r\.tone === "warning" \? r\.tone : "(\w+)"/),
    "table sort first dir": pick(
      "blocks/table/logic.ts",
      /dir === undefined\) return \[\{ field, dir: "(\w+)"/,
    ),
    "group sort dir": pick("../../schema/src/effective-sort.ts", /group\?\.dir \?\? "(\w+)"/),
    "rowDetail.print": when(
      "blocks/table/print-table.tsx",
      /rowDetail\?\.print === "expanded"/,
      "hide",
    ),
    "conditional format style": pick(conditional, /rule\.style \?\? "(\w+)"/),
    "conditional format target": pick(conditional, /rule\.target \?\? "(\w+)"/),
    "conditional format bar min": pick(conditional, /rule\.min \?\? (\d+)/),
    "section collapsible": when(section, /props\.collapsible === true/, false),
    "section defaultOpen": when(section, /props\.defaultOpen !== false/, true),
    "layout.rowSpan": pick("layout/span.ts", /wholeIn\(rowSpan, 1, 6, (\d+)\)/),
    "layout.minHeight": pick("layout/span.ts", /wholeIn\(minHeight, 0, 1200, (\d+)\)/),
    "layout.colSpan": pick("internal/resolve-layout.ts", /layout\?\.colSpan \?\? (\d+)/),
    "dataset paging (not cursor)": when("data/store.ts", /ds\.paging === "cursor"/, "page"),
    // m4.md
    pagePreview: when(renderer, /props\.pagePreview === true/, false),
    "report.toc": when("renderer/toc.tsx", /report\?\.toc !== true/, false),
    "report.tocDepth": pick("renderer/toc.tsx", /const DEFAULT_DEPTH = (\d+);/),
    "sparklines[].kind": pick("blocks/table/sparkline/column.ts", /spec\.kind \?\? "(\w+)"/),
    "DistillState.slide": currentSlide(undefined),
    // m5.md
    "crossFilter.field": when("blocks/chart/use-mark-click.ts", /spec\.field : x;/, "x"),
    "url dataset format": pick("data/store.ts", /format: ds\.format \?\? "(\w+)"/),
    allowedUrls:
      pick(renderer, /props\.allowedUrls \?\? NO_URLS/) === NOT_FOUND
        ? NOT_FOUND
        : pick(renderer, /const NO_URLS: readonly string\[\] = (\[\]);/),
    // m6.md
    "repeat.props.columns": REPEAT_COLUMNS,
    "claim.tolerance": pick("../../schema/src/claims.ts", /claim\.tolerance \?\? (\d+)/),
    showClaimWarnings: when(renderer, /props\.showClaimWarnings === true/, false),
    // m7.md
    dataLabels: when(logic, /p\.dataLabels === true/, false),
    legend: pick(logic, /p\.legend === "none" \? p\.legend : "(\w+)"/),
    grid: pick("blocks/chart/cartesian.tsx", /p\.grid \?\? "(\w+)"/),
    "grid of scatter": pick("blocks/chart/adapters/scatter.tsx", /p\.options\.grid \?\? "(\w+)"/),
    printPalette: printPaletteWhenOmitted(),
    // m8.md
    "skeleton table rows": (skeletonHeightPx(100) - skeletonHeightPx(0)) / 100,
    "focus ring widths (px)": numbers(/focus(?:-visible|-within)?:outline-(\d+)\b/g),
    "focus ring offsets (px)": numbers(/outline-offset-(\d+)\b/g),
    "tap target (px)": MIN_TOUCH_TARGET_PX,
    "tap target classes (px)": numbers(/min-[hw]-\[(\d+)px\]/g),
    "row height comfortable (px)": rowHeightPx("comfortable"),
    "row height compact (px)": rowHeightPx("compact"),
    "--distill-row-height range (px)": [MIN_ROW_HEIGHT_PX, MAX_ROW_HEIGHT_PX],
    "value label gap (px)": LABEL_GAP,
    // Renderer
    readyTimeout: DEFAULT_READY_TIMEOUT_MS,
    csvExport: when(renderer, /props\.csvExport === true/, false),
    ...applications(appliedSources()),
  };
}

export function surface(): ReactBaseline {
  const manifest = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
  const exports = exportNames(readFileSync(join(SRC, "index.ts"), "utf8"));
  const emitted = emitDeclarations([
    "packages/schema/tsconfig.surface.json",
    "packages/react/tsconfig.surface.json",
  ]);
  let types: Record<string, TypeShape>;
  try {
    types = typeClosure(
      emitted.at(join(SRC, "index.ts")),
      exports,
      { "@8sk-tty/distill-schema": emitted.at(SCHEMA_ENTRY) },
      // Its keys are frozen as `messageKeys`.
      ["Messages"],
    );
  } finally {
    emitted.remove();
  }
  const codes = types.RendererDiagnosticCode;
  return {
    subpaths: Object.keys(manifest.exports).sort(),
    exports,
    types,
    rendererCodes:
      codes && "union" in codes ? codes.union.map((code) => code.replaceAll('"', "")) : [],
    messageKeys: [...new Set([...keys(messages.ja), ...keys(messages.en)])].sort(),
    cssVariables: cssVariables(sources().map((f) => readFileSync(f, "utf8"))),
    defaults: defaults(),
  };
}
