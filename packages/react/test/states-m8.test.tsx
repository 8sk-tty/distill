// Empty, loading and failed states of a data block (design v1/m8.md 3.1), as markup.
import { safeParseDocument } from "@8sk-tty/distill-schema";
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { screenChartHeight } from "../src/blocks/chart/logic.ts";
import { HEADER_HEIGHT_PX } from "../src/blocks/table/constants.ts";
import { rowHeightPx } from "../src/internal/constants.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import type { DistillState } from "../src/types.ts";
import { emptyText } from "../src/ui/empty-text.ts";
import { Fallback } from "../src/ui/fallback.tsx";
import { UiMessagesProvider } from "../src/ui/messages.ts";
import { ref, render } from "./table-harness.tsx";

const columns = [
  { key: "region", label: "Region", type: "string" },
  { key: "sales", label: "Sales", type: "number" },
];

const chartProps = { chartType: "bar", x: "region", series: [{ field: "sales" }], alt: "sales" };

function input(children: object[], datasets: Record<string, object>) {
  return {
    version: "1",
    minRenderer: "0.7.0",
    meta: { title: "states", locale: "en-US" },
    datasets,
    filters: [
      {
        id: "q",
        type: "search",
        label: "Search",
        bindings: Object.keys(datasets)
          .filter((key) => key !== "unbound")
          .map((dataset) => ({ dataset, field: "region" })),
      },
    ],
    root: { id: "root", type: "grid", children },
  };
}

const inline = (rows: object[]) => ({ type: "inline", columns, rows });
const rows = [{ region: "east", sales: 1 }];
const state = (q: string) => ({ switch: {}, sort: {}, filters: { q } }) as unknown as DistillState;

function parse(value: unknown) {
  const result = safeParseDocument(value);
  if (!result.success)
    throw new Error(`fixture does not parse: ${JSON.stringify(result.diagnostics)}`);
  return result.document;
}

const table = (id: string, dataset: string, extra: object = {}) => ({
  id,
  type: "table",
  title: "Orders",
  dataset,
  ...extra,
});
const chart = (id: string, dataset: string, extra: object = {}) => ({
  id,
  type: "chart",
  title: "Revenue",
  dataset,
  props: chartProps,
  ...extra,
});

describe("the text of an empty block", () => {
  const document = parse(
    input([table("t", "sales"), table("own", "sales", { emptyMessage: "No sales yet" })], {
      sales: inline(rows),
      unbound: inline([]),
    }),
  );
  const messages = { empty: "EMPTY", emptyFiltered: "FILTERED" };
  const text = (block: object, filters: DistillState["filters"] = {}) =>
    emptyText(block as never, { document, state: { filters } }, messages);

  test("no restriction: the plain text", () => {
    expect(text(table("t", "sales"))).toBe("EMPTY");
    expect(text(table("t", "sales"), { q: "  " })).toBe("EMPTY");
  });
  test("a bound filter holds a value: the filtered text", () => {
    expect(text(table("t", "sales"), { q: "zz" })).toBe("FILTERED");
    expect(text(chart("c", "sales"), { q: "zz" })).toBe("FILTERED");
  });
  test("a filter that is not bound to the block's dataset does not count", () => {
    expect(text(table("t", "unbound"), { q: "zz" })).toBe("EMPTY");
  });
  test("a ref dataset is judged the same way", () => {
    const refDocument = parse(
      input([table("t", "orders")], { orders: { type: "ref", sourceKey: "orders", columns } }),
    );
    const at = (q: string) =>
      emptyText(
        table("t", "orders") as never,
        { document: refDocument, state: state(q) },
        messages,
      );
    expect(at("zz")).toBe("FILTERED");
    expect(at("")).toBe("EMPTY");
  });
  test("the block's emptyMessage wins, filtered or not", () => {
    const own = table("own", "sales", { emptyMessage: "No sales yet" });
    expect(text(own)).toBe("No sales yet");
    expect(text(own, { q: "zz" })).toBe("No sales yet");
  });
});

describe("empty blocks in the renderer", () => {
  const html = (children: object[], q = "") =>
    renderToStaticMarkup(
      <DistillRenderer
        document={input(children, { sales: inline(rows), unbound: inline([]) })}
        defaultState={state(q)}
      />,
    );

  for (const [name, block] of [
    ["table", table],
    ["chart", chart],
  ] as const) {
    test(`${name}: no rows and filtered to 0 rows read differently`, () => {
      expect(html([block("b", "unbound")])).toContain(">No data<");
      const filtered = html([block("b", "sales")], "zz");
      expect(filtered).toContain(">No data matches the current filters<");
      expect(filtered).not.toContain(">No data<");
    });
    test(`${name}: emptyMessage is shown instead`, () => {
      const out = html([block("b", "sales", { emptyMessage: "Nothing <b>here</b>" })], "zz");
      expect(out).toContain("Nothing &lt;b&gt;here&lt;/b&gt;");
      expect(out).not.toContain("No data");
    });
  }
  test("repeat over no rows: emptyMessage", () => {
    const out = html(
      [
        {
          id: "r",
          type: "repeat",
          dataset: "unbound",
          emptyMessage: "No regions",
          props: { by: "region", template: table("tpl", "unbound") },
        },
      ],
      "",
    );
    expect(out).toContain("No regions");
  });
});

describe("a loading block", () => {
  const datasets = { orders: { type: "ref", sourceKey: "orders", columns } };
  const resolvers = { orders: () => new Promise<never>(() => {}) };
  const html = (children: object[]) =>
    renderToStaticMarkup(
      <DistillRenderer document={input(children, datasets)} resolvers={resolvers} />,
    );
  // a chart takes no `ref` dataset: it loads from a `url` one
  const urlHtml = (children: object[]) =>
    renderToStaticMarkup(
      <DistillRenderer
        document={input(children, {
          api: { type: "url", url: "https://example.com/api.json", columns },
        })}
        allowedUrls={["https://example.com/"]}
        urlHandler={() => new Promise<never>(() => {})}
      />,
    );
  const headerAndFive = `height:${HEADER_HEIGHT_PX + 5 * rowHeightPx("comfortable")}px`;

  test("table: aria-busy, a name with the title, a hidden message and a skeleton of the header and 5 rows", () => {
    const out = html([table("t", "orders")]);
    expect(out).toContain('aria-busy="true"');
    expect(out).toContain('aria-label="Loading Orders"');
    expect(out).toContain(">Loading</span>");
    expect(out).toContain(headerAndFive);
  });
  test("chart: the same, with the drawing's height", () => {
    const out = urlHtml([chart("c", "api")]);
    expect(out).toContain('aria-busy="true"');
    expect(out).toContain('aria-label="Loading Revenue"');
    expect(out).toContain(">Loading</span>");
    expect(out).toContain(`height:${screenChartHeight("wide")}px`);
  });
  test("without a title the name is the plain message", () => {
    const { title: _, ...untitled } = table("t", "orders");
    expect(html([untitled])).toContain('aria-label="Loading"');
  });
});

describe("a failed block", () => {
  const failed = () => ref([], { status: "error", error: new Error("x"), total: undefined });

  test("table: the retry button is named with the title, no alert", () => {
    const out = render(failed());
    expect(out).toContain('aria-label="Retry Orders"');
    expect(out).not.toContain('role="alert"');
  });
  test("fallback frame: a note, and the retry button named with the given title", () => {
    for (const kind of ["data-error", "render-error"] as const) {
      const out = renderToStaticMarkup(
        <UiMessagesProvider value={{ retry: "Retry", retryBlock: "Retry {title}" }}>
          <Fallback kind={kind} message="m" retryTitle="Revenue" onRetry={() => {}} />
        </UiMessagesProvider>,
      );
      expect(out).toContain('role="note"');
      expect(out).not.toContain('role="alert"');
      expect(out).toContain('aria-label="Retry Revenue"');
    }
  });
  test("fallback frame without a title: no aria-label on the button", () => {
    const out = renderToStaticMarkup(<Fallback kind="data-error" message="m" onRetry={() => {}} />);
    expect(out).not.toContain("aria-label");
  });
});
