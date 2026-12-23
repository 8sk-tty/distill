/** The screen filter bar as server markup (interaction is covered by e2e/tests/filters.spec.ts). */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument } from "@8sk-tty/distill-schema";
import { renderToStaticMarkup } from "react-dom/server";
import { createFormatters, messages } from "../src/i18n/index.ts";
import { FilterBarSlot } from "../src/renderer/body.tsx";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import type { DistillState, FilterState, Tier } from "../src/types.ts";

const SAMPLE = join(import.meta.dir, "../../../samples/clean/filters-dashboard.json");

interface RawFilter {
  id: string;
  label?: string;
  options?: string[];
}
const raw = (edit?: (filters: RawFilter[]) => void) => {
  const input = JSON.parse(readFileSync(SAMPLE, "utf8"));
  edit?.(input.filters);
  return input;
};
const parse = (input: unknown) => {
  const result = safeParseDocument(input);
  if (!result.success) throw new Error("fixture does not parse");
  return result.document;
};

function bar(options: { values?: FilterState; tier?: Tier; input?: unknown } = {}): string {
  const document = parse(options.input ?? raw());
  return renderToStaticMarkup(
    <FilterBarSlot
      document={document}
      values={options.values ?? {}}
      setFilter={() => {}}
      tier={options.tier ?? "wide"}
      formatters={createFormatters({ locale: "en-US", meta: document.meta })}
      messages={messages.en}
    />,
  );
}

describe("filter bar markup", () => {
  test("a named group with one labelled control per filter", () => {
    const out = bar();
    expect(out).toContain('aria-label="Filters"');
    for (const label of ["Region", "Channel", "Year", "Status", "Period", "Search"]) {
      expect(out).toContain(`>${label}<`);
    }
  });
  test("select: a no-restriction choice first, the value selected", () => {
    expect(bar()).toMatch(/<select aria-label="Channel"[^>]*><option value=""[^>]*>All<\/option>/);
    expect(bar({ values: { channel: "Retail" } })).toContain(
      '<option value="Retail" selected="">Retail</option>',
    );
  });
  for (const [name, label] of [
    ["an empty", ""],
    ["a whitespace-only", " \t\u3000 "],
  ] as const) {
    test(`a filter with ${name} label is named by its id`, () => {
      const input = raw((filters) => {
        for (const f of filters) if (f.id === "channel" || f.id === "region") f.label = label;
      });
      // The parser hands the label on as written, so the renderer has to deal with it.
      expect(parse(input).filters?.find((f) => f.id === "channel")?.label).toBe(label);
      const out = bar({ input });
      expect(out).toContain('<select aria-label="channel"');
      expect(out).toContain(">channel<");
      expect(out).toContain(">region<");
    });
  }
  test("select without options offers the values of the data", () => {
    const input = raw((filters) => {
      delete filters.find((f) => f.id === "channel")?.options;
    });
    const out = bar({ input });
    for (const value of ["Online", "Retail", "Partner"]) {
      expect(out).toContain(`<option value="${value}">${value}</option>`);
    }
  });
  test("multi_select: a closed button that says how much is selected", () => {
    expect(bar()).toContain("Select…");
    expect(bar()).toContain('aria-expanded="false"');
    expect(bar({ values: { region: ["North", "South"] } })).toContain("2 selected");
  });
  test("date_range: two date inputs", () => {
    const out = bar({ values: { period: { from: "2025-04-01" } } });
    expect(out.match(/type="date"/g)).toHaveLength(2);
    expect(out).toContain('value="2025-04-01"');
    expect(out).toContain(">From<");
    expect(out).toContain(">To<");
  });
  test("search: a search input with the value", () => {
    const out = bar({ values: { q: "wid" } });
    expect(out).toContain('type="search"');
    expect(out).toContain('placeholder="Search…"');
    expect(out).toContain('value="wid"');
  });
  test("'Clear all' only while something restricts", () => {
    expect(bar({ values: { year: "", period: {}, q: " " } })).not.toContain("Clear all");
    expect(bar({ values: { year: "2026" } })).toContain("Clear all");
  });
  test("labels and values are text, never HTML", () => {
    const input = raw((filters) => {
      filters[1]!.label = "<img src=x onerror=alert(1)>";
      filters[1]!.options = ["<script>alert(1)</script>"];
    });
    const out = bar({ input });
    expect(out).not.toContain("<img ");
    expect(out).not.toContain("<script>");
    expect(out).toContain("&lt;script&gt;");
  });
  test("narrow: the controls are collapsed behind a button that counts the active filters", () => {
    const out = bar({
      tier: "narrow",
      values: { year: "2026", period: { from: "2025-04-01" }, q: "" },
    });
    expect(out).toContain("Show filters");
    expect(out).toContain("2 active");
    expect(out).toContain('hidden=""');
    expect(bar()).not.toContain("Show filters");
  });
  test("a filter bound only to url datasets is shown", () => {
    const input = raw((filters) => {
      filters.length = 1;
      Object.assign(filters[0]!, { options: ["East"] });
    });
    for (const dataset of Object.values(input.datasets) as Record<string, unknown>[]) {
      delete dataset.rows;
      Object.assign(dataset, { type: "url", url: "https://example.com/sales.json" });
    }
    expect(bar({ input })).not.toBe("");
  });
});

describe("filter bar in the renderer", () => {
  const render = (props: Partial<Parameters<typeof DistillRenderer>[0]> = {}) =>
    renderToStaticMarkup(<DistillRenderer document={raw()} {...props} />);
  const selected = (value: string) => `<option value="${value}" selected="">`;
  const state = (filters: unknown) => ({ switch: {}, sort: {}, filters }) as DistillState;

  test("on screen the bar comes before the blocks; report mode has none", () => {
    const out = render();
    expect(out.indexOf('aria-label="Filters"')).toBeGreaterThan(-1);
    expect(out.indexOf('aria-label="Filters"')).toBeLessThan(out.indexOf("data-distill-block"));
    expect(render({ mode: "report" })).not.toContain('aria-label="Filters"');
  });
  test("defaultState.filters wins over defaultValue", () => {
    expect(render()).toContain(selected("2026"));
    expect(render({ defaultState: { filters: { year: "2025" } } })).toContain(selected("2025"));
  });
  test("state.filters is authoritative, and null is the same as absent", () => {
    expect(render({ state: state({ year: "2025" }) })).toContain(selected("2025"));
    expect(render({ state: state({}) })).not.toContain(selected("2026"));
    expect(render({ state: state(null) })).toContain(selected("2026"));
  });
  test("choices taken from the data reach the value checks", () => {
    const out = render({ defaultState: { filters: { region: ["North", "Nowhere"] } } });
    expect(out).toContain("1 selected");
  });
});
