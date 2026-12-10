// The report cover and page numbers (ADR 0002 D-1 / D-4): print button and `target="print"` only.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import reportCover from "../../../samples/clean/report-cover.json";
import { createFormatters, getMessages } from "../src/i18n/index.ts";
import { DistillRenderer } from "../src/index.ts";
import type { DataRequest } from "../src/internal/contracts.ts";
import { ReportCoverSlot } from "../src/print/pipeline/cover-slot.tsx";
import { InternalsContext, type RendererInternals } from "../src/renderer/internals.ts";
import type { Mode, Target } from "../src/types.ts";

type Raw = Record<string, unknown>;

const META = {
  title: "Quarterly report",
  locale: "en-US",
  timezone: "Asia/Tokyo",
  generatedAt: "2026-12-01T00:00:00Z",
  period: { from: "2026-07-01", to: "2026-09-30" },
  author: "Finance Team",
  confidentiality: "Internal use only",
};
const doc = (report?: Raw, meta: Raw = META) => ({
  version: "1",
  meta,
  ...(report ? { report } : {}),
  root: {
    id: "root",
    type: "grid",
    children: [{ id: "body", type: "markdown", props: { content: "BODY TEXT" } }],
  },
});
const BOTH = { cover: true, pageNumbers: true };

const html = (document: unknown, target: Target = "print", mode: Mode = "report") =>
  renderToStaticMarkup(<DistillRenderer document={document} mode={mode} target={target} />);
const styles = (markup: string) =>
  [...markup.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]!);
/** The cover element's visible text. */
const coverText = (markup: string): string => {
  const start = markup.indexOf("<div data-distill-cover=");
  expect(start, "the cover is rendered").toBeGreaterThanOrEqual(0);
  const end = markup.indexOf("data-distill-block=", start);
  return markup
    .slice(markup.indexOf(">", start) + 1, end)
    .replace(/<[^>]*>?/g, "|")
    .replace(/\|+/g, "|");
};

describe("report cover", () => {
  test("shows the title, period, author, generated date and confidentiality, before the body", () => {
    const text = coverText(html(doc({ cover: true })));
    const formatters = createFormatters({ meta: META });
    for (const expected of [
      "Quarterly report",
      "Period",
      `${formatters.date("2026-07-01")} – ${formatters.date("2026-09-30")}`,
      "Author",
      "Finance Team",
      getMessages("en-US").coverGeneratedAt,
      formatters.datetime("2026-12-01T00:00:00Z"),
      getMessages("en-US").coverConfidentiality,
      "Internal use only",
    ]) {
      expect(text).toContain(expected);
    }
    expect(text).not.toContain("BODY TEXT");
  });

  test("the title is the top heading and the cover ends its page", () => {
    const markup = html(doc({ cover: true }));
    expect(markup).toMatch(/<h1[^>]*>Quarterly report<\/h1>/);
    expect(markup).toMatch(
      /data-distill-cover="[^"]+"[^>]*ds:break-after-page|ds:break-after-page[^>]*data-distill-cover=/,
    );
  });

  test("rows without data in `meta` are left out", () => {
    const text = coverText(html(doc({ cover: true }, { title: "Only a title" })));
    expect(text).toContain("Only a title");
    const messages = getMessages("en-US");
    for (const label of [
      messages.coverPeriod,
      messages.coverAuthor,
      messages.coverGeneratedAt,
      messages.coverConfidentiality,
    ]) {
      expect(text).not.toContain(label);
    }
  });

  test.each([undefined, {}, { cover: false }, { pageNumbers: true }])(
    "no cover with report %p",
    (report) => {
      expect(html(doc(report))).not.toContain("<div data-distill-cover=");
    },
  );

  test.each(["report", "dashboard"] as const)("nothing on the %s screen", (mode) => {
    const markup = html(doc(BOTH), "screen", mode);
    expect(markup).not.toContain("data-distill-cover");
    expect(styles(markup)).toEqual([]);
  });

  test('a dashboard document with `target="print"` has it too', () => {
    expect(html(doc(BOTH), "print", "dashboard")).toContain("<div data-distill-cover=");
  });

  test("the sample `report-cover.json` renders a cover and one style element", () => {
    const markup = html(reportCover);
    expect(coverText(markup)).toContain("Finance Team");
    expect(styles(markup)).toHaveLength(1);
  });
});

describe("page numbers", () => {
  test("`pageNumbers` emits one style element with the counters and the confidentiality", () => {
    const [css, ...rest] = styles(html(doc({ pageNumbers: true })));
    expect(rest).toEqual([]);
    expect(css).toContain('counter(page) " / " counter(pages)');
    expect(css).toContain("@bottom-left");
    expect(css).not.toContain("&quot;");
    expect(css).not.toContain("&gt;");
  });

  test.each([undefined, {}, { pageNumbers: false }, { cover: true }])(
    "no style element with report %p",
    (report) => {
      expect(styles(html(doc(report)))).toEqual([]);
    },
  );

  test("the style, its scope attribute and the cover share one page name", () => {
    const markup = html(doc(BOTH));
    const scope = /<style data-distill-page-scope="(distill-[A-Za-z0-9_]+)"/.exec(markup)?.[1];
    expect(scope).toBeDefined();
    expect(markup).toContain(`<div data-distill-cover="${scope}"`);
    expect(styles(markup)[0]).toContain(`@page ${scope} {`);
  });

  test("two renderers on one page use different page names", () => {
    const markup = renderToStaticMarkup(
      <>
        <DistillRenderer document={doc(BOTH)} target="print" />
        <DistillRenderer document={doc(BOTH)} target="print" />
      </>,
    );
    const scopes = [...markup.matchAll(/<style data-distill-page-scope="([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(scopes).toHaveLength(2);
    expect(scopes[0]).not.toBe(scopes[1]);
  });

  test("hostile confidentiality text stays inside the style element, and is text on the cover", () => {
    const confidentiality = '"x" \\ } ; </style><b>INJECTED</b>';
    const markup = html(doc(BOTH, { ...META, confidentiality }));
    expect(markup.match(/<\/style>/g)).toHaveLength(1);
    expect(markup).not.toContain("<b>INJECTED");
    expect(styles(markup)[0]).not.toContain("INJECTED<");
    expect(markup).toContain("&lt;/style&gt;&lt;b&gt;INJECTED&lt;/b&gt;");
  });
});

describe("print routes", () => {
  const slot = (dataPurpose: DataRequest["purpose"]) =>
    renderToStaticMarkup(
      <InternalsContext.Provider value={{ dataPurpose } as RendererInternals}>
        <ReportCoverSlot
          meta={META}
          report={BOTH}
          formatters={createFormatters({ meta: META })}
          messages={getMessages("en-US")}
        />
      </InternalsContext.Provider>,
    );

  test('the print copy and `target="print"` get the cover and the style', () => {
    expect(slot("print")).toContain("<div data-distill-cover=");
    expect(slot("print")).toContain("<style");
  });

  // Ctrl+P on a screen view draws the print tree too, next to the host page: its page count would be
  // wrong, so it gets neither.
  test("the Ctrl+P snapshot of a screen view gets neither", () => {
    expect(slot("snapshot")).toBe("");
  });
});
