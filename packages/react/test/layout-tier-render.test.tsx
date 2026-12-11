/**
 * What the renderer mounts per tier. A server render is always "wide", so the measured tier is
 * replaced here by stubbing `useTier` (measuring itself is covered in the browser).
 */
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument } from "@8sk-tty/distill-schema";
import { renderToStaticMarkup } from "react-dom/server";
import { holdsPageBreak, rendersNothing } from "../src/containers/switch-logic.ts";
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

type Options = { mode?: Mode; tier?: Tier };

function markup(document: unknown, options: Options = {}): string {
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
  return html;
}

/** Block ids in DOM order (a drawn block or a fallback). */
const render = (document: unknown, options: Options = {}): string[] =>
  [...markup(document, options).matchAll(/data-(?:distill-block|block-id)="([^"]+)"/g)].map(
    (m) => m[1] ?? "",
  );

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
const box = (type: string, id: string, children: unknown[], extra?: Record<string, unknown>) => ({
  id,
  type,
  children,
  ...extra,
});
const hiddenNarrow = (id: string) => note(id, { narrow: { hidden: true } });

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
  "card-a",
  "card-b",
  "card-c",
  "extras",
  "extra-a",
  "extra-b",
  "closing",
  "closing-note",
];

describe("narrow-overrides sample", () => {
  test("wide: document order, every block mounted", () => {
    expect(render(sample)).toEqual(documentOrder);
    expect(markup(sample)).toContain(">1 Extras for wide screens</h2>");
    expect(markup(sample)).toContain(">2 Closing</h2>");
  });

  test("narrow: DOM order follows `order`, the hidden note is not mounted", () => {
    expect(render(sample, { tier: "narrow" })).toEqual([
      "root",
      "headline",
      "shown-first",
      "shown-second",
      "monthly-table",
      "side-by-side",
      "card-a",
      "card-b",
      "card-c",
      "closing",
      "closing-note",
    ]);
  });

  test("narrow: the emptied section shows no heading and the next one keeps its number", () => {
    const html = markup(sample, { tier: "narrow" });
    expect(html).not.toContain("Extras for wide screens");
    expect(html).toContain(">2 Closing</h2>");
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

  test.each(["grid", "stack", "section"])(
    "a %s whose children are all hidden at the tier is not mounted",
    (type) => {
      const document = doc(note("kept"), box(type, "empty", [hiddenNarrow("gone")]));
      expect(render(document, { tier: "narrow" })).toEqual(["root", "kept"]);
      expect(render(document)).toEqual(["root", "kept", "empty", "gone"]);
    },
  );

  test("a stack drops a child container that is empty at the tier", () => {
    const document = doc(
      box("stack", "outer", [note("kept"), box("stack", "inner", [hiddenNarrow("gone")])]),
    );
    expect(render(document, { tier: "narrow" })).toEqual(["root", "outer", "kept"]);
    expect(render(document)).toEqual(["root", "outer", "kept", "inner", "gone"]);
  });

  test("a section holding only containers that are empty at the tier shows no heading", () => {
    const document = doc(
      note("kept"),
      box("section", "s", [box("stack", "inner", [hiddenNarrow("gone")])], { title: "Only wide" }),
    );
    expect(render(document, { tier: "narrow" })).toEqual(["root", "kept"]);
    expect(markup(document, { tier: "narrow" })).not.toContain("Only wide");
    expect(markup(document)).toContain(">1 Only wide</h2>");
  });

  test("`order` applies to the body of a section", () => {
    const document = doc(
      box("section", "s", [
        note("a", { narrow: { order: 2 } }),
        note("b", { narrow: { order: 1 } }),
      ]),
    );
    expect(render(document, { tier: "narrow" })).toEqual(["root", "s", "b", "a"]);
    expect(render(document)).toEqual(["root", "s", "a", "b"]);
  });
});

describe("rendersNothing with a tier", () => {
  const parse = (node: unknown) => {
    const result = safeParseDocument(doc(node), { rendererVersion: VERSION });
    if (!result.success || result.document.root.status !== "ok") throw new Error("did not parse");
    return result.document.root.children[0]!;
  };
  const pageBreak = { id: "pb", type: "page_break" };
  const horizontal = { props: { direction: "horizontal" } };

  test("a block hidden at the tier renders nothing; print and no tier ignore it", () => {
    const node = parse(hiddenNarrow("n"));
    expect(rendersNothing(node, "dashboard", false, "narrow")).toBe(true);
    expect(rendersNothing(node, "dashboard", false, "medium")).toBe(false);
    expect(rendersNothing(node, "dashboard", true, "print")).toBe(false);
    expect(rendersNothing(node, "dashboard", false)).toBe(false);
  });

  test.each([
    ["section", {}],
    ["stack", horizontal],
  ])("a page break is still not content of a %s", (type, extra) => {
    const node = parse(box(type, "c", [pageBreak, hiddenNarrow("n")], extra));
    expect(rendersNothing(node, "dashboard", false, "narrow")).toBe(true);
    expect(rendersNothing(node, "dashboard", false, "wide")).toBe(false);
  });

  test("a page break is not content of a vertical stack in report or print either", () => {
    const node = parse(box("stack", "c", [pageBreak, hiddenNarrow("n")]));
    expect(rendersNothing(node, "dashboard", false, "narrow")).toBe(true);
    expect(rendersNothing(node, "report", true, "narrow")).toBe(true);
    // Print ignores `hidden`, so the block counts there.
    expect(rendersNothing(node, "dashboard", true, "print")).toBe(false);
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

  // `order` arranges the tabs / options only. If the default followed it, a resize could change the
  // shown panel, and `printAs: "current"` could print another candidate than the screen shows.
  const reordered = (key: "narrow" | "dashboard") =>
    doc({
      id: "sw",
      type: "switch",
      props: { control: "tabs", printAs: "current" },
      children: [note("x", { [key]: { order: 2 } }), note("y", { [key]: { order: 1 } })],
    });

  for (const key of ["narrow", "dashboard"] as const)
    test(`the default is the first candidate in the document, not in \`layout.${key}.order\``, () => {
      const document = reordered(key);
      expect(render(document, { tier: "wide" })).toEqual(["root", "sw", "x"]);
      expect(render(document, { tier: "narrow" })).toEqual(["root", "sw", "x"]);
      expect(render(document, { mode: "report", tier: "print" })).toEqual(["root", "sw", "x"]);
    });

  test("the tabs still follow `order`", () => {
    const html = markup(reordered("dashboard"), { tier: "wide" });
    expect([...html.matchAll(/role="tab"[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(["y", "x"]);
  });

  test("a candidate hidden at the tier is not offered", () => {
    const document = switchDoc(note("a", { narrow: { hidden: true } }), note("b"));
    expect(render(document, { tier: "narrow" })).toEqual(["root", "sw", "b"]);
    expect(render(document)).toEqual(["root", "sw", "a"]);
  });

  test("a candidate container that is empty at the tier is not offered", () => {
    const document = switchDoc(box("grid", "g", [hiddenNarrow("gone")]), note("b"));
    expect(render(document, { tier: "narrow" })).toEqual(["root", "sw", "b"]);
    expect(render(document)).toEqual(["root", "sw", "g", "gone"]);
  });

  test("a switch with nothing to offer at the tier takes no cell", () => {
    const document = doc(note("kept"), switchDoc(hiddenNarrow("gone")).root.children[0]);
    expect(render(document, { tier: "narrow" })).toEqual(["root", "kept"]);
    expect(render(document)).toEqual(["root", "kept", "sw", "gone"]);
  });
});

// Tabs print `all` up to 5 candidates and `current` from 6. A tier's `hidden` does not change the count.
describe("the default printAs does not depend on the tier", () => {
  const ids = (count: number) => Array.from({ length: count }, (_, i) => `c${i + 1}`);
  const tabs = (children: unknown[]) =>
    doc({ id: "sw", type: "switch", props: { control: "tabs" }, children });
  /** `c2` is hidden at narrow. */
  const notes = (count: number) =>
    tabs(ids(count).map((id) => (id === "c2" ? hiddenNarrow(id) : note(id))));

  const outputs = [
    ["the wide report screen", { mode: "report", tier: "wide" }],
    ["the narrow report screen", { mode: "report", tier: "narrow" }],
    ["print", { mode: "report", tier: "print" }],
    ["a printed dashboard", { mode: "dashboard", tier: "print" }],
  ] as const;

  test.each(outputs)("6 candidates print the current one on %s", (_, options) => {
    expect(markup(notes(6), options)).toContain("Showing: c1");
    expect(render(notes(6), options)).toEqual(["root", "sw", "c1"]);
  });

  test.each(outputs)("5 candidates print all on %s", (_, options) => {
    const shown = options.tier === "narrow" ? ["c1", "c3", "c4", "c5"] : ids(5);
    expect(markup(notes(5), options)).not.toContain("Showing:");
    expect(render(notes(5), options)).toEqual(["root", "sw", ...shown]);
  });

  test("a page break in a candidate counts only when the candidates all print", () => {
    const holds = (count: number, tier: Tier) => {
      const children = ids(count).map((id) => {
        if (id === "c2") return hiddenNarrow(id);
        if (id === "c3") return box("stack", id, [note("t"), { id: "pb", type: "page_break" }]);
        return note(id);
      });
      const result = safeParseDocument(tabs(children), { rendererVersion: VERSION });
      if (!result.success) throw new Error("did not parse");
      const root = result.document.root;
      if (root.status !== "ok") throw new Error("invalid root");
      return holdsPageBreak(root.children[0]!, "report", tier);
    };
    for (const tier of ["wide", "narrow", "print"] as const) {
      expect([tier, holds(6, tier)]).toEqual([tier, false]);
      expect([tier, holds(5, tier)]).toEqual([tier, true]);
    }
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
