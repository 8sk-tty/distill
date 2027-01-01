// The applied-filter summary (ADR 0002 D-5): what report mode and print show instead of the bar.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument } from "@8sk-tty/distill-schema";
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createFormatters, messages } from "../src/i18n/index.ts";
import { ConditionSummarySlot } from "../src/renderer/body.tsx";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import type { DistillState } from "../src/types.ts";

const SAMPLE = join(import.meta.dir, "../../../samples/clean/filters-dashboard.json");

interface RawDocument {
  meta: Record<string, unknown>;
  filters: Record<string, unknown>[];
}
function raw(edit?: (doc: RawDocument) => void): RawDocument {
  const doc = JSON.parse(readFileSync(SAMPLE, "utf8")) as RawDocument;
  edit?.(doc);
  return doc;
}

type Values = DistillState["filters"];

function summary(values: unknown, { input = raw(), lang = "en" as "en" | "ja" } = {}): string {
  const result = safeParseDocument(input);
  if (!result.success) throw new Error("sample does not parse");
  const { document } = result;
  return renderToStaticMarkup(
    <ConditionSummarySlot
      document={document}
      values={values as Values}
      formatters={createFormatters({
        locale: lang === "en" ? "en-US" : "ja-JP",
        meta: document.meta,
      })}
      messages={messages[lang]}
    />,
  );
}

/** The text a reader sees: tags removed (a boundary is a space, `<bdi>` is none), entities decoded. */
const text = (html: string) =>
  html
    .replace(/<\/?bdi>/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

describe("applied-filter summary", () => {
  test("every active filter, in document order, under the heading", () => {
    const out = summary({
      // Deliberately not the document order.
      q: "Premium",
      status: ["paid"],
      year: "2026",
      channel: "Retail",
      region: ["North", "South"],
    });
    expect(text(out)).toBe(
      "Filters applied Region: North / South, Channel: Retail, Year: 2026, Status: paid, Search: contains “Premium”",
    );
  });

  test("Japanese messages", () => {
    const out = summary({ region: ["North", "South"], q: "Premium" }, { lang: "ja" });
    expect(text(out)).toBe("絞り込み条件 Region：North／South、Search：「Premium」を含む");
  });

  test("Japanese: a value containing ・ still reads as one value", () => {
    const out = summary({ region: ["東京・大阪", "名古屋"] }, { lang: "ja" });
    expect(text(out)).toBe("絞り込み条件 Region：東京・大阪／名古屋");
  });

  test("date_range: both ends, from only, to only", () => {
    expect(text(summary({ period: { from: "2025-04-01", to: "2026-03-31" } }))).toBe(
      "Filters applied Period: Apr 1, 2025 to Mar 31, 2026",
    );
    expect(text(summary({ period: { from: "2025-04-01" } }))).toBe(
      "Filters applied Period: From Apr 1, 2025",
    );
    expect(text(summary({ period: { to: "2026-03-31" } }))).toBe(
      "Filters applied Period: Until Mar 31, 2026",
    );
  });

  test("a calendar day prints as that day when the document time zone is behind UTC", () => {
    const input = raw((doc) => {
      doc.meta.timezone = "America/Los_Angeles";
    });
    // The zone really is in effect: a fallback to another zone would make this test prove nothing.
    const parsed = safeParseDocument(input);
    if (!parsed.success) throw new Error("sample does not parse");
    expect(createFormatters({ meta: parsed.document.meta }).timeZone).toBe("America/Los_Angeles");
    expect(text(summary({ period: { from: "2025-04-01", to: "2025-12-31" } }, { input }))).toBe(
      "Filters applied Period: Apr 1, 2025 to Dec 31, 2025",
    );
  });

  test("filters without a value are left out", () => {
    const out = summary({ region: [], channel: "", year: "2026", status: [], period: {}, q: "  " });
    expect(text(out)).toBe("Filters applied Year: 2026");
  });

  test("renders nothing when no filter is active", () => {
    expect(summary(undefined)).toBe("");
    expect(summary({})).toBe("");
    expect(summary({ region: [], channel: "", period: {}, q: " " })).toBe("");
  });

  test("a value for a filter the document does not have is not listed", () => {
    expect(summary({ nope: "x" })).toBe("");
  });

  test("a filter bound only to url datasets is listed", () => {
    const input = raw((doc) => {
      Object.assign(
        doc.filters.find((f) => f.id === "channel")!,
        { options: ["Retail"] },
      );
    }) as RawDocument & { datasets: Record<string, unknown> };
    for (const dataset of Object.values(input.datasets) as Record<string, unknown>[]) {
      delete dataset.rows;
      Object.assign(dataset, { type: "url", url: "https://example.com/sales.json" });
    }
    expect(text(summary({ channel: "Retail" }, { input }))).toContain("Retail");
  });

  test("a filter without a label is named by its id", () => {
    const input = raw((doc) => {
      delete doc.filters.find((f) => f.id === "channel")?.label;
    });
    expect(text(summary({ channel: "Retail" }, { input }))).toBe("Filters applied channel: Retail");
  });

  for (const [name, label] of [
    ["an empty", ""],
    ["a whitespace-only", " \t\u3000 "],
  ] as const) {
    test(`a filter with ${name} label is named by its id`, () => {
      const input = raw((doc) => {
        doc.filters.find((f) => f.id === "channel")!.label = label;
      });
      expect(text(summary({ channel: "Retail" }, { input }))).toBe(
        "Filters applied channel: Retail",
      );
    });
  }

  test("a label with spaces around its text is shown as written", () => {
    const input = raw((doc) => {
      doc.filters.find((f) => f.id === "channel")!.label = " Sales channel ";
    });
    expect(summary({ channel: "Retail" }, { input })).toContain("<bdi> Sales channel </bdi>: ");
  });

  test("each label and value keeps its own direction, the marks between them do not", () => {
    const input = raw((doc) => {
      doc.filters.find((f) => f.id === "region")!.label = "المنطقة";
    });
    const values = { region: ["North", "South"], channel: "Retail", q: "Premium" };
    expect(summary(values, { input })).toContain(
      "<bdi>المنطقة</bdi>: <bdi>North</bdi> / <bdi>South</bdi>, " +
        "<bdi>Channel</bdi>: <bdi>Retail</bdi>, " +
        "<bdi>Search</bdi>: contains “<bdi>Premium</bdi>”",
    );
    expect(summary({ period: { from: "2025-04-01", to: "2026-03-31" } })).toContain(
      ": <bdi>Apr 1, 2025</bdi> to <bdi>Mar 31, 2026</bdi>",
    );
  });

  test("labels and values are text, never HTML", () => {
    const input = raw((doc) => {
      doc.filters.find((f) => f.id === "channel")!.label = "<img src=x onerror=alert(1)>";
    });
    const out = summary({ channel: "Retail", q: "<script>alert(1)</script>" }, { input });
    expect(out).not.toContain("<img ");
    expect(out).not.toContain("<script>");
    expect(out).toContain("&lt;script&gt;");
  });

  test("placeholders and `$` patterns inside labels and values stay as typed", () => {
    const input = raw((doc) => {
      doc.filters.find((f) => f.id === "q")!.label = "{value} $&";
    });
    expect(text(summary({ q: "$& $$ {label} {value}" }, { input }))).toBe(
      "Filters applied {value} $&: contains “$& $$ {label} {value}”",
    );
  });

  // The size is the point, not the speed: a slow machine may take longer than the default 5 s.
  test("a selection of any length is listed", () => {
    const values = Array.from({ length: 600_000 }, (_, i) => `v${i}`);
    const html = summary({ region: values });
    expect(html).toContain("v599999");
  }, 60_000);

  test("a long unbroken value may wrap anywhere", () => {
    expect(summary({ q: "x".repeat(200) })).toContain("ds:wrap-anywhere");
  });
});

describe("applied-filter summary in the renderer", () => {
  const render = (props: Partial<Parameters<typeof DistillRenderer>[0]> = {}) =>
    renderToStaticMarkup(<DistillRenderer document={raw()} {...props} />);
  const state = (filters: unknown) => ({ switch: {}, sort: {}, filters }) as DistillState;

  test("report mode shows the summary of the defaults before the blocks, and no bar", () => {
    const out = render({ mode: "report" });
    const at = out.indexOf("Filters applied");
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(out.indexOf("data-distill-block"));
    expect(text(out)).toContain("From Apr 1, 2025");
    expect(out).not.toContain('aria-label="Filters"');
  });

  test("report mode follows state.filters", () => {
    const retail = render({ mode: "report", state: state({ channel: "Retail" }) });
    expect(text(retail)).toContain("Channel: Retail");
    expect(text(retail)).not.toContain("Year: 2026");
    expect(render({ mode: "report", state: state({}) })).not.toContain("Filters applied");
  });

  test("target='print' shows the summary instead of the bar", () => {
    const out = render({ target: "print" });
    expect(out).toContain("Filters applied");
    expect(out).not.toContain('aria-label="Filters"');
  });

  test("dashboard mode on screen has the bar and no summary", () => {
    const out = render();
    expect(out).toContain('aria-label="Filters"');
    expect(out).not.toContain("Filters applied");
  });
});
