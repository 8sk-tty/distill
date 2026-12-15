// Mount points that v0.2 features fill later. Today each of them renders nothing.
import { describe, expect, spyOn, test } from "bun:test";
import { safeParseDocument } from "@8sk-tty/distill-schema";
import { createElement, useContext } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Table, TableCardViewSlot, TableToolbarSlot } from "../src/blocks/table/index.tsx";
import { createFormatters, messages as allMessages } from "../src/i18n/index.ts";
import type { BlockEnvironment, SectionContext } from "../src/internal/contracts.ts";
import { SectionReactContext } from "../src/internal/section-context.ts";
import * as cover from "../src/print/pipeline/cover-slot.tsx";
import { ConditionSummarySlot, FilterBarSlot } from "../src/renderer/body.tsx";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import type { Column, DatasetState } from "../src/types.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";

const raw = {
  version: "1",
  meta: { title: "t", author: "a" },
  report: { cover: true },
  root: {
    id: "root",
    type: "grid",
    children: [{ id: "md", type: "markdown", props: { content: "body" } }],
  },
};
const parsed = safeParseDocument(raw);
if (!parsed.success) throw new Error("fixture does not parse");
const document = parsed.document;

const messages = allMessages.en;
const formatters = createFormatters({ locale: "en-US", meta: document.meta });
const columns: Column[] = [{ key: "id", label: "ID", type: "string" }];

describe("SectionContext", () => {
  test("outside any section: no number, depth 0", () => {
    let seen: SectionContext | undefined;
    function Probe() {
      seen = useContext(SectionReactContext);
      return null;
    }
    renderToStaticMarkup(createElement(Probe));
    expect(seen).toEqual({ numberPath: [], depth: 0 });
  });
});

describe("renderer slots", () => {
  test("filter bar slot renders nothing", () => {
    const out = renderToStaticMarkup(
      <FilterBarSlot
        document={document}
        values={undefined}
        setFilter={() => {}}
        tier="wide"
        formatters={formatters}
        messages={messages}
      />,
    );
    expect(out).toBe("");
  });

  test("condition summary slot renders nothing", () => {
    const out = renderToStaticMarkup(
      <ConditionSummarySlot
        document={document}
        values={undefined}
        formatters={formatters}
        messages={messages}
      />,
    );
    expect(out).toBe("");
  });

  test("report cover slot draws nothing outside a renderer", () => {
    const out = renderToStaticMarkup(
      <cover.ReportCoverSlot
        meta={document.meta}
        report={document.report}
        formatters={formatters}
        messages={messages}
      />,
    );
    expect(out).toBe("");
  });

  test("the cover slot is mounted in the print tree only", () => {
    const slot = spyOn(cover, "ReportCoverSlot");
    try {
      renderToStaticMarkup(createElement(DistillRenderer, { document: raw }));
      expect(slot).not.toHaveBeenCalled();
      renderToStaticMarkup(createElement(DistillRenderer, { document: raw, target: "print" }));
      expect(slot).toHaveBeenCalledTimes(1);
    } finally {
      slot.mockRestore();
    }
  });
});

describe("table slots", () => {
  const viewProps = {
    block: { id: "t", type: "table", title: "Orders", dataset: "ds", props: undefined },
    mode: "dashboard",
    target: "screen",
    tier: "narrow",
    tableView: "rows",
    format: formatters,
    messages,
    columns,
    scrollElement: undefined,
    width: { kind: "grid", span: 12 },
    reportSettled: () => {},
    data: undefined,
  } as const;

  test("toolbar slot renders nothing", () => {
    expect(renderToStaticMarkup(<TableToolbarSlot {...viewProps} columns={columns} />)).toBe("");
  });

  const data: DatasetState = {
    kind: "inline",
    status: "ready",
    columns,
    rows: [{ id: "row-one" }],
    total: 1,
    sort: [],
    setSort() {},
  };

  test("card view slot draws one card per row, and nothing without data", () => {
    const slot = (given: DatasetState | undefined) =>
      renderToStaticMarkup(
        <TableCardViewSlot {...viewProps} columns={columns} tableView="cards" data={given} />,
      );
    expect(slot(undefined)).toBe("");
    expect(slot(data).match(/data-distill-card=""/g)).toHaveLength(1);
    expect(slot(data)).toContain("row-one");
  });

  test('a mobile: "cards" table at narrow shows its rows as cards', () => {
    const env: BlockEnvironment = {
      width: { kind: "grid", span: 12 },
      scrollElement: undefined,
      messages,
      ...ENV_V03_DEFAULTS,
    };
    const out = renderToStaticMarkup(
      <BlockEnvironmentContext.Provider value={env}>
        <Table
          block={{ id: "t", type: "table", dataset: "ds", props: { mobile: "cards" } as never }}
          data={data}
          mode="dashboard"
          target="screen"
          tier="narrow"
          format={formatters}
          reportSettled={() => {}}
        />
      </BlockEnvironmentContext.Provider>,
    );
    expect(out).toContain("data-distill-card");
    expect(out).toContain("row-one");
    expect(out).not.toContain("<table");
  });
});
