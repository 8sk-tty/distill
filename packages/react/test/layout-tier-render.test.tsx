/**
 * What the renderer mounts per tier. A server render is always "wide", so the measured tier is
 * replaced here by stubbing `useTier` (measuring itself is covered in the browser).
 */
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument } from "@8sk-tty/distill-schema";
import { renderToStaticMarkup } from "react-dom/server";
import { DistillRenderer } from "../src/index.ts";
import * as tierModule from "../src/layout/tier.ts";
import { analyzeCapabilities } from "../src/renderer/diagnostics.ts";
import type { Mode, Tier } from "../src/types.ts";
import { VERSION } from "../src/version.ts";

let stub: { mockRestore(): void } | undefined;
afterEach(() => {
  stub?.mockRestore();
  stub = undefined;
});

/** Block ids in DOM order (a drawn block or a fallback). */
function render(document: unknown, options: { mode?: Mode; tier?: Tier } = {}): string[] {
  if (options.tier && options.tier !== "print")
    stub = spyOn(tierModule, "useTier").mockImplementation(() => options.tier as Tier);
  const html = renderToStaticMarkup(
    <DistillRenderer
      document={document}
      mode={options.mode ?? "dashboard"}
      target={options.tier === "print" ? "print" : "screen"}
    />,
  );
  stub?.mockRestore();
  stub = undefined;
  return [...html.matchAll(/data-(?:distill-block|block-id)="([^"]+)"/g)].map((m) => m[1] ?? "");
}

const note = (id: string, layout?: Record<string, unknown>) => ({
  id,
  type: "markdown",
  props: { content: id },
  ...(layout ? { layout } : {}),
});
const doc = (...children: unknown[]) => ({
  version: "1",
  meta: { title: "t" },
  root: { id: "root", type: "grid", children },
});

const sample = JSON.parse(
  readFileSync(join(import.meta.dirname, "../../../samples/clean/narrow-overrides.json"), "utf8"),
) as unknown;
const documentOrder = [
  "root",
  "headline",
  "shown-second",
  "shown-first",
  "wide-only",
  "monthly-table",
  "side-by-side",
  "extras",
  "closing",
];

describe("narrow-overrides sample", () => {
  test("wide: document order, every block mounted", () => {
    expect(render(sample)).toEqual(documentOrder);
  });

  test("narrow: DOM order follows `order`, the hidden note is not mounted", () => {
    expect(render(sample, { tier: "narrow" })).toEqual([
      "root",
      "headline",
      "shown-first",
      "shown-second",
      "monthly-table",
      "side-by-side",
      "extras",
      "closing",
    ]);
  });

  test("print ignores narrow / medium", () => {
    expect(render(sample, { tier: "print" })).toEqual(documentOrder);
  });
});

describe("tier visibility inside containers", () => {
  const nested = doc({
    id: "inner",
    type: "grid",
    children: [note("kept"), note("gone", { medium: { hidden: true } })],
  });

  test("a hidden child of a nested grid is not mounted at that tier only", () => {
    expect(render(nested, { tier: "medium" })).toEqual(["root", "inner", "kept"]);
    expect(render(nested, { tier: "narrow" })).toEqual(["root", "inner", "kept", "gone"]);
  });
});

describe("switch candidates", () => {
  const switchDoc = (...children: unknown[]) =>
    doc({ id: "sw", type: "switch", props: { control: "tabs", printAs: "all" }, children });

  test("report lists every candidate in `order`", () => {
    const document = switchDoc(
      note("a", { report: { order: 2 } }),
      note("b"),
      note("c", { report: { order: 1 } }),
    );
    expect(render(document, { mode: "report" })).toEqual(["root", "sw", "c", "b", "a"]);
  });

  test("on screen the first candidate in `order` is the one shown", () => {
    const document = switchDoc(
      note("a", { dashboard: { order: 2 } }),
      note("b", { dashboard: { order: 1 } }),
    );
    expect(render(document)).toEqual(["root", "sw", "b"]);
  });

  test("a candidate hidden at the tier is not offered", () => {
    const document = switchDoc(note("a", { narrow: { hidden: true } }), note("b"));
    expect(render(document, { tier: "narrow" })).toEqual(["root", "sw", "b"]);
    expect(render(document)).toEqual(["root", "sw", "a"]);
  });
});

describe("capability checks follow the tier", () => {
  const result = safeParseDocument(
    doc({
      id: "sw",
      type: "switch",
      layout: { narrow: { hidden: true } },
      props: { control: "segmented" },
      children: [note("a")],
    }),
    { rendererVersion: VERSION },
  );
  if (!result.success) throw new Error("did not parse");
  const codes = (tier?: Tier) =>
    analyzeCapabilities(result.document, "dashboard", new Set(), tier).diagnostics.map(
      (d) => d.code,
    );

  test("a block hidden at the tier is not reported; without a tier it is", () => {
    expect(codes("narrow")).toEqual([]);
    expect(codes("wide")).toEqual(["unsupported_control"]);
    expect(codes()).toEqual(["unsupported_control"]);
  });
});
