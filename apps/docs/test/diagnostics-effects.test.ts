// One document per parser code: what the parser does with it (kept, dropped or fallback) and the
// sentence the diagnostics page shows for it. A sentence that is changed or wrong fails here.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  safeParseDocument,
  type BlockNode,
  type DiagnosticCode,
  type ParsedDocument,
  type ParseOptions,
} from "@8sk-tty/distill-schema";
import {
  checkFilterState,
  DEFAULT_TIME_ZONE,
  selectedCandidate,
  validTimeZone,
} from "@8sk-tty/distill-schema/internal";
import { CASES } from "../../../packages/schema/test/frozen/cases.ts";
import { sanitizeStateExtras } from "../../../packages/react/src/renderer/state.ts";
import { DIAGNOSTICS } from "../src/data/diagnostics.ts";

const DOCUMENT = "文書全体が代替表示「このブロックは表示できません」になる";
const BLOCK = "そのブロックが代替表示「このブロックは表示できません」になる";

const DATASET = {
  type: "inline",
  columns: [
    { key: "name", type: "string" },
    { key: "a", type: "number" },
    { key: "day", type: "date" },
  ],
  rows: [
    { name: "north", a: 1, day: "2026-01-01" },
    { name: "south", a: 2, day: "2026-01-02" },
  ],
};

const doc = (children: unknown[], extra: object = {}) => ({
  version: "1",
  meta: { title: "t" },
  datasets: { d: DATASET },
  ...extra,
  root: { id: "root", type: "grid", children },
});
const md = (id: string, extra: object = {}) => ({
  id,
  type: "markdown",
  props: { content: "ok" },
  ...extra,
});
const block = (type: string, props: object = {}, extra: object = {}) => ({
  id: "b",
  type,
  props,
  ...extra,
});
const chart = (props: object = {}, extra: object = {}) =>
  block(
    "chart",
    { chartType: "bar", x: "name", series: [{ field: "a" }], ...props },
    { dataset: "d", ...extra },
  );
const table = (props: object = {}, extra: object = {}) =>
  block("table", props, { dataset: "d", ...extra });
const select = (id: string, extra: object = {}) => ({
  id,
  type: "select",
  bindings: [{ dataset: "d", field: "name" }],
  ...extra,
});
const insight = (props: object) => block("insight", { summary: "s", ...props });
const claim = (extra: object) =>
  insight({
    claims: [{ text: "c", dataset: "d", field: "a", where: { name: "north" }, value: 1, ...extra }],
  });

const parse = (document: unknown, options?: ParseOptions) => safeParseDocument(document, options);
const parsed = (document: unknown, options?: ParseOptions): ParsedDocument => {
  const result = parse(document, options);
  if (!result.success) throw new Error("the whole document fell back");
  return result.document;
};
const children = (d: ParsedDocument): BlockNode[] =>
  d.root.status === "ok" ? d.root.children : [];
const first = (d: ParsedDocument) => children(d)[0] as BlockNode;
const statuses = (d: ParsedDocument) => children(d).map((c) => c.status);
const props = (d: ParsedDocument) => {
  const node = first(d);
  if (node.status !== "ok") throw new Error(`fallback: ${node.reason}`);
  return (node.block as { props: Record<string, unknown> }).props;
};
const kept = (d: ParsedDocument) => {
  const node = first(d);
  if (node.status !== "ok") throw new Error(`fallback: ${node.reason}`);
  return node.block as Record<string, unknown>;
};
const columnKeys = (d: ParsedDocument) => {
  const entry = d.datasets.d;
  return entry?.status === "ok" ? entry.dataset.columns.map((c) => c.key) : [];
};

type Effect = {
  document: unknown;
  options?: ParseOptions;
  shown: string;
  /** Absent for a fatal code: the whole document falls back. */
  check?: (d: ParsedDocument) => void;
};

const reasons = (d: ParsedDocument) =>
  children(d).map((c) => (c.status === "ok" ? "ok" : c.reason));
/** A block that stays, with the claim the check could not confirm still in it. */
const claimStays = (d: ParsedDocument) => {
  expect(statuses(d)).toEqual(["ok"]);
  expect(props(d).claims).toHaveLength(1);
};
const selfHolding = (field: "source" | "content") => {
  const node: { [key: string]: unknown; props: { [key: string]: unknown } } = md("a");
  if (field === "source") node.source = node;
  else node.props.content = node.props;
  return doc([node]);
};
const dated = (format: object) =>
  doc([table()], {
    datasets: {
      d: {
        ...DATASET,
        columns: [...DATASET.columns.slice(0, 2), { key: "day", type: "date", format }],
      },
    },
  });
const dayFormat = (d: ParsedDocument) => {
  const found = d.datasets.d;
  return found?.status === "ok" ? found.dataset.columns[2]?.format : null;
};
const fallsBack = (d: ParsedDocument) => expect(statuses(d)).toContain("invalid");

const frozen = (name: string) => CASES[name] as { document: unknown; options?: ParseOptions };
/** Past every recommended size and under every limit: all of it is still drawn. */
const PAST_RECOMMENDED: Effect = {
  ...frozen("past every recommended size"),
  shown: "画面は変わらない（推奨する大きさを超えた知らせ）",
  check: (d) => {
    expect(new Set(statuses(d))).toEqual(new Set(["ok"]));
    expect(d.truncated).toBeUndefined();
  },
};

const EFFECTS: Record<DiagnosticCode, Effect> = {
  document_not_object: { document: "text", shown: DOCUMENT },
  unsupported_version: { document: { ...doc([]), version: "9" }, shown: DOCUMENT },
  root_invalid: { document: { ...doc([]), root: 1 }, shown: DOCUMENT },
  renderer_too_old: {
    ...frozen("renderer too old"),
    shown: "「この文書には Distill {version} 以上が必要です」の知らせを出し、描けるところまで描く",
    check: (d) => expect(statuses(d)).toEqual(["ok"]),
  },
  locale_invalid: {
    document: { ...doc([]), meta: { title: "t", locale: "!!" } },
    shown: "指定を無視する",
    check: (d) => expect(d.meta.locale).toBeUndefined(),
  },
  timezone_invalid: {
    document: { ...doc([]), meta: { title: "t", timezone: "Moon/Base" } },
    shown: "UTC を使う",
    check: (d) => expect(validTimeZone(d.meta.timezone) ?? DEFAULT_TIME_ZONE).toBe("UTC"),
  },
  period_invalid: {
    document: {
      ...doc([]),
      meta: { title: "t", period: { from: "2026-02-01", to: "2026-01-01" } },
    },
    shown: "`period` の指定を無視する",
    check: (d) => expect(d.meta.period).toBeUndefined(),
  },
  block_envelope_invalid: { document: doc([{ type: "markdown" }]), shown: BLOCK, check: fallsBack },
  block_invalid: { document: doc([block("markdown")]), shown: BLOCK, check: fallsBack },
  unknown_block_type: { document: doc([block("hologram")]), shown: BLOCK, check: fallsBack },
  unknown_custom_block: {
    ...frozen("custom block nobody registered"),
    shown: BLOCK,
    check: fallsBack,
  },
  root_not_container: {
    document: { ...doc([]), root: md("root") },
    shown: BLOCK,
    check: (d) => expect(d.root.status).toBe("invalid"),
  },
  duplicate_id: {
    document: doc([md("x"), md("x")]),
    shown: "同じ `id` のブロックがどれも代替表示になる（root は残す）",
    check: (d) => {
      expect(statuses(d)).toEqual(["invalid", "invalid"]);
      expect(d.root.status).toBe("ok");
    },
  },
  unknown_value: {
    document: doc([chart({ legend: "floating" })]),
    shown: "そのフィールドを落とす（必須なら、ブロックの代替表示）",
    check: (d) => {
      expect(props(d).legend).toBeUndefined();
      expect(statuses(parsed(doc([chart({ chartType: "spiral" })])))).toEqual(["invalid"]);
    },
  },
  unknown_key: {
    document: doc([md("a", { sparkle: true })]),
    shown: "知らないキーを無視する",
    check: (d) => expect(kept(d).sparkle).toBeUndefined(),
  },
  field_dropped: {
    document: doc([md("a", { source: 1 })]),
    shown: "そのフィールドを落とす",
    check: (d) => expect(kept(d).source).toBeUndefined(),
  },
  insight_ref_not_found: {
    document: doc([insight({ refs: [{ blockId: "gone" }, { blockId: "a" }] }), md("a")]),
    shown: "その参照を外す",
    check: (d) => expect(props(d).refs).toEqual([{ blockId: "a" }]),
  },
  when_invalid: {
    ...frozen("condition on a filter that does not exist"),
    shown: "`when` を無視して、ブロックを表示する",
    check: (d) => expect(kept(d).when).toBeUndefined(),
  },
  switch_default_not_found: {
    document: doc([
      {
        id: "s",
        type: "switch",
        props: { control: "tabs", defaultValue: "gone" },
        children: [{ id: "broken", type: "hologram" }, md("a")],
      },
    ]),
    shown: "代替表示にならない先頭の候補を表示する",
    check: (d) => {
      const node = first(d);
      if (node.status !== "ok") throw new Error("the switch fell back");
      const candidates = node.children.map((c) => ({
        id: c.status === "ok" ? c.block.id : c.id,
        usable: c.status === "ok",
      }));
      expect(selectedCandidate(candidates as never, undefined, "gone")?.id).toBe("a");
    },
  },
  repeat_invalid: {
    document: doc([
      { id: "r", type: "repeat", dataset: "d", props: { by: "name", template: md("m") } },
    ]),
    shown: BLOCK,
    check: fallsBack,
  },
  filter_invalid: {
    document: doc([], { filters: [{ id: "f", type: "select" }, select("g")] }),
    shown: "そのフィルタを外す",
    check: (d) => expect(d.filters.map((f) => f.id)).toEqual(["g"]),
  },
  filter_default_invalid: {
    document: doc([], { filters: [select("f", { defaultValue: 3 })] }),
    shown: "`defaultValue` を無視する",
    check: (d) => expect(d.filters.map((f) => [f.id, "defaultValue" in f])).toEqual([["f", false]]),
  },
  filter_duplicate_id: {
    document: doc([], { filters: [select("f"), select("f"), select("g")] }),
    shown: "同じ `id` のフィルタをどれも外す",
    check: (d) => expect(d.filters.map((f) => f.id)).toEqual(["g"]),
  },
  filter_binding_invalid: {
    document: doc([], {
      filters: [
        {
          id: "f",
          type: "select",
          bindings: [
            { dataset: "d", field: "name" },
            { dataset: "gone", field: "name" },
          ],
        },
      ],
    }),
    shown: "その結びつきを無視する",
    check: (d) => expect(d.filters[0]?.bindings).toEqual([{ dataset: "d", field: "name" }]),
  },
  filter_id_reserved: {
    document: doc([], { filters: [select("repeat:r")] }),
    shown: "フィルタは残す（同じ文書の repeat の id が `r` のとき、`repeat:r` だけは外す）",
    check: (d) => {
      expect(d.filters.map((f) => f.id)).toEqual(["repeat:r"]);
      const repeat = {
        id: "r",
        type: "repeat",
        dataset: "d",
        props: { by: "name", template: chart() },
      };
      const clash = doc([repeat], { filters: [select("repeat:r"), select("repeat:x")] });
      expect(parsed(clash).filters.map((f) => f.id)).toEqual(["repeat:x"]);
    },
  },
  cross_filter_invalid: {
    ...frozen("cross filter on a filter that does not exist"),
    shown: "`crossFilter` を無視する",
    check: (d) => expect(props(d).crossFilter).toBeUndefined(),
  },
  dataset_invalid: {
    document: doc([table()], { datasets: { d: { type: "inline", rows: [] } } }),
    shown: "そのデータセットは使えず、参照するブロックが代替表示になる",
    check: (d) => {
      expect(d.datasets.d?.status).toBe("invalid");
      fallsBack(d);
    },
  },
  unknown_dataset_type: {
    document: doc([table()], { datasets: { d: { type: "stream", columns: DATASET.columns } } }),
    shown: "そのデータセットは使えず、参照するブロックが代替表示になる",
    check: (d) => {
      expect(d.datasets.d?.status).toBe("invalid");
      fallsBack(d);
    },
  },
  dataset_missing: {
    document: doc([table({}, { dataset: "gone" })]),
    shown: BLOCK,
    check: fallsBack,
  },
  dataset_unusable: {
    document: doc([table()], { datasets: { d: { type: "inline", rows: [] } } }),
    shown: BLOCK,
    check: fallsBack,
  },
  chart_ref_dataset: {
    document: doc([chart()], {
      datasets: { d: { type: "ref", sourceKey: "s", columns: DATASET.columns } },
    }),
    shown: BLOCK,
    check: fallsBack,
  },
  column_not_found: {
    document: doc([chart({ x: "gone" })]),
    shown: "必須の列なら、ブロックの代替表示。任意の指定なら、その指定だけ外す",
    check: (d) => {
      fallsBack(d);
      const optional = parsed(doc([table({ totalRow: { values: { gone: 1, a: 3 } } })]));
      expect(props(optional).totalRow).toEqual({ values: { a: 3 } });
    },
  },
  chart_props_invalid: {
    ...frozen("chart options that do not fit the chart"),
    shown: BLOCK,
    check: fallsBack,
  },
  chart_option_ignored: {
    document: doc([chart({ chartType: "pie", series: [{ field: "a" }, { field: "a" }] })]),
    shown: "その指定を無視する",
    check: (d) => expect(props(d).series).toEqual([{ field: "a" }]),
  },
  table_reference_removed: {
    document: doc([
      table({
        defaultSort: [
          { field: "gone", dir: "asc" },
          { field: "a", dir: "desc" },
        ],
      }),
    ]),
    shown: "その参照を外す",
    check: (d) => expect(props(d).defaultSort).toEqual([{ field: "a", dir: "desc" }]),
  },
  format_combination: {
    document: dated({ dateStyle: "long", timeStyle: "short" }),
    shown:
      "`date` 列の `timeStyle` は、その指定だけを外して残りを使う。ほかの組み合わせ（小数の桁の下限が上限より大きい、通貨や単位の指定がない、対応していない単位）は、書式をまるごと外して既定の書式にする",
    check: (d) => {
      expect(dayFormat(d)).toEqual({ dateStyle: "long" });
      for (const format of [
        { minimumFractionDigits: 2, maximumFractionDigits: 1 },
        { style: "currency", useGrouping: false },
        { style: "unit", useGrouping: false },
        { style: "unit", unit: "parsec", useGrouping: false },
      ]) {
        const { diagnostics } = parse(dated(format));
        expect(diagnostics.map((x) => x.code)).toEqual(["format_combination"]);
        expect(dayFormat(parsed(dated(format)))).toBeUndefined();
      }
    },
  },
  transform_invalid: {
    document: doc([table({}, { transform: { limit: 1 } })], {
      datasets: { d: { type: "ref", sourceKey: "s", columns: DATASET.columns } },
    }),
    shown: "`transform`（またはその一部）を無視する",
    check: (d) => {
      expect(kept(d).transform).toBeUndefined();
      const filter = [{ field: "a", op: "contains", value: "x" }];
      const partial = doc([table({}, { transform: { filter, limit: 1 } })]);
      expect(kept(parsed(partial)).transform).toEqual({ limit: 1 });
    },
  },
  conditional_format_invalid: {
    document: doc([
      table({
        conditionalFormats: [{ column: "name", when: { op: "gt", value: 1 }, tone: "positive" }],
      }),
    ]),
    shown: "その条件付き書式を外す",
    check: (d) => expect(props(d).conditionalFormats).toBeUndefined(),
  },
  sparkline_invalid: {
    ...frozen("sparkline of one column"),
    shown: "その sparkline を外す",
    check: (d) => expect(props(d).sparklines ?? []).toEqual([]),
  },
  claim_mismatch: {
    document: doc([claim({ value: 9 })]),
    shown: "そのまま描く。`showClaimWarnings` のときは画面に「数値の確認」の印を出す",
    check: claimStays,
  },
  claim_row_not_found: {
    document: doc([claim({ where: { name: "west" } })]),
    shown: "そのまま描く",
    check: claimStays,
  },
  claim_invalid: {
    document: doc([claim({ field: "gone" })]),
    shown: "そのまま描く",
    check: claimStays,
  },
  claim_unverifiable: {
    document: doc([claim({ value: 999 })], {
      datasets: { d: { type: "ref", sourceKey: "s", columns: DATASET.columns } },
    }),
    shown: "そのまま描く（`paging` が `page` か `cursor` の `ref` は照らし合わせない）",
    check: claimStays,
  },
  value_too_deep: {
    document: selfHolding("source"),
    shown: `深すぎる値や自分を含む値は、その値だけを落とす（必須なら、ブロックの代替表示）。ブロックの入れ子がホストの下げた \`maxDepth\` を超えたときと、ブロックが自分を含むときは、${BLOCK}`,
    check: (d) => {
      // A value: removed alone, and the block stays unless the value was required.
      expect(statuses(d)).toEqual(["ok"]);
      expect(kept(d).source).toBeUndefined();
      expect(props(d).content).toBe("ok");
      expect(reasons(parsed(selfHolding("content")))).toEqual(["value_too_deep"]);
      // Blocks nested past a lowered maxDepth, and a block that contains itself: a fallback.
      const { document, options } = frozen("nested too deep");
      const nested = JSON.stringify(parsed(document, options).root);
      expect(nested).toContain('"reason":"value_too_deep"');
      const loop = { id: "g", type: "grid", children: [] as unknown[] };
      loop.children.push(loop);
      const looped = first(parsed(doc([loop])));
      if (looped.status !== "ok") throw new Error("the outer block fell back");
      expect(looped.children.map((c) => (c.status === "ok" ? "ok" : c.reason))).toEqual([
        "value_too_deep",
      ]);
    },
  },
  blocks_limit_exceeded: {
    ...frozen("too many blocks"),
    shown: "上限より後のブロックを落とす",
    check: (d) => expect(children(d).map((c) => c.status === "ok" && c.block.id)).toEqual(["a"]),
  },
  dataset_rows_truncated: {
    ...frozen("too many rows"),
    shown: "先頭の上限の行数だけを使う",
    check: (d) => {
      const written = frozen("too many rows").document as {
        datasets: { d: { rows: unknown[] } };
      };
      expect(written.datasets.d.rows.length).toBeGreaterThan(2);
      const found = d.datasets.d;
      if (found?.status !== "ok" || found.dataset.type !== "inline") throw new Error("no rows");
      expect(found.dataset.rows as unknown[]).toEqual(written.datasets.d.rows.slice(0, 2));
    },
  },
  dataset_columns_truncated: {
    ...frozen("too many columns"),
    shown: "先頭の上限の列数だけを使う",
    check: (d) => expect(columnKeys(d)).toEqual(["name", "note"]),
  },
  string_too_long: {
    document: doc([md("a", { title: "long text" })]),
    options: { limits: { maxStringLength: 8 } },
    shown: "セルは空にする。フィールドは無いものとする（必須なら、ブロックの代替表示）",
    check: (d) => {
      expect(kept(d).title).toBeUndefined();
      const options = { limits: { maxStringLength: 8 } };
      const required = parsed(doc([md("a", { props: { content: "long text" } })]), options);
      expect(statuses(required)).toEqual(["invalid"]);
      const rows = [{ name: "long text", a: 1, day: "2026-01-01" }];
      const cells = parsed(doc([table()], { datasets: { d: { ...DATASET, rows } } }), {
        limits: { maxStringLength: 8 },
      });
      const found = cells.datasets.d;
      if (found?.status !== "ok" || found.dataset.type !== "inline") throw new Error("no rows");
      expect((found.dataset.rows[0] as { name?: unknown }).name ?? null).toBeNull();
    },
  },
  filters_limit_exceeded: {
    ...frozen("too many filters"),
    shown: "上限より後のフィルタを外す",
    check: (d) => expect(d.filters.map((f) => f.id)).toEqual(["f"]),
  },
  filter_options_limit_exceeded: {
    ...frozen("too many filter choices"),
    shown: "そのフィルタは使えない",
    check: (d) => expect(d.filters).toEqual([]),
  },
  repeat_limit_exceeded: {
    ...frozen("too many replicas"),
    shown: "`max` を上限まで下げる",
    check: (d) => expect(props(d).max).toBe(2),
  },
  claims_limit_exceeded: {
    ...frozen("too many claims"),
    shown: "先頭の上限の件数だけを照らし合わせる",
    check: (d) => {
      const written = frozen("too many claims").document as {
        root: { children: { props: { claims: unknown[] } }[] };
      };
      expect(props(d).claims).toEqual([written.root.children[0]!.props.claims[0]]);
    },
  },
  insight_items_limit_exceeded: {
    ...frozen("too many insight items"),
    shown: "先頭から上限までを描き、残りは件数だけを示す（文書には残る）",
    check: (d) => expect(props(d).highlights).toHaveLength(2),
  },
  charts_over_recommended: PAST_RECOMMENDED,
  chart_points_over_recommended: PAST_RECOMMENDED,
  table_cells_over_recommended: PAST_RECOMMENDED,
  blocks_over_recommended: PAST_RECOMMENDED,
  data_cells_over_recommended: PAST_RECOMMENDED,
  charts_limit_exceeded: {
    ...frozen("too many charts"),
    shown: "上限より後のグラフは「グラフの数が上限を超えたため、表示していません」になる",
    check: (d) => expect(statuses(d)).toEqual(["ok", "invalid"]),
  },
  replicas_limit_exceeded: {
    ...frozen("too many replicas in the document"),
    shown:
      "残りの数まで `max` を下げる。残りが無ければ「繰り返しの数が上限を超えたため、表示していません」になる",
    check: (d) => {
      expect(statuses(d)).toEqual(["ok", "invalid"]);
      expect(props(d).max).toBe(2);
    },
  },
  chart_series_limit_exceeded: {
    ...frozen("too many series"),
    shown: "そのグラフは「系列が多すぎるため、グラフを表示していません」になる",
    check: (d) => expect(statuses(d)).toEqual(["invalid"]),
  },
  markdown_cells_limit_exceeded: {
    ...frozen("too many markdown table cells"),
    shown: "そのブロックは「文章の中の表の量が上限を超えたため、表示していません」になる",
    check: (d) => expect(statuses(d)).toEqual(["invalid"]),
  },
  table_cells_limit_exceeded: {
    ...frozen("too many table cells"),
    shown:
      "印刷する行を減らす。画面の分も入らない表は「表の量が上限を超えたため、表示していません」になる",
    check: (d) => {
      expect(statuses(d)).toEqual(["invalid"]);
      const rows = Array.from({ length: 300 }, () => DATASET.rows[0]);
      const printed = parsed(doc([table()], { datasets: { d: { ...DATASET, rows } } }), {
        limits: { maxTableCells: 750 },
      });
      const block = printed.root?.status === "ok" ? printed.root.children[0] : undefined;
      if (block?.status !== "ok") throw new Error("not drawn");
      expect((block.block as { print?: object }).print).toEqual({ maxRows: 249 });
    },
  },
  diagnostics_truncated: {
    ...frozen("one id used many times"),
    shown: "画面は変わらない（診断の一覧を打ち切った知らせ）",
    // The blocks past the last diagnostic listed are treated like the others.
    check: (d) => expect(reasons(d)).toEqual(Array(120).fill("duplicate_id")),
  },
};

describe("what the diagnostics page says the parser does", () => {
  for (const [code, effect] of Object.entries(EFFECTS)) {
    test(code, () => {
      const result = parse(effect.document, effect.options);
      expect(result.diagnostics.map((d) => d.code)).toContain(code as DiagnosticCode);
      expect(result.success).toBe(effect.shown !== DOCUMENT);
      effect.check?.(parsed(effect.document, effect.options));
      expect(DIAGNOSTICS[code as DiagnosticCode].shown).toBe(effect.shown);
    });
  }
});

// The three limits a host can only lower: past the maximum itself the schema rejects the document.
describe("past the highest value of a limit", () => {
  const codes = (document: unknown) => parse(document).diagnostics.map((d) => d.code);

  test("a repeat with max over 100 falls back", () => {
    const template = chart();
    const document = doc([
      { id: "r", type: "repeat", dataset: "d", props: { by: "name", max: 101, template } },
    ]);
    expect(codes(document)).toEqual(["block_invalid"]);
    expect(statuses(parsed(document))).toEqual(["invalid"]);
  });

  test("more than 50 claims are all lost", () => {
    const one = { dataset: "d", field: "a", where: { name: "north" }, value: 1 };
    const document = doc([insight({ claims: Array.from({ length: 51 }, () => one) })]);
    expect(codes(document)).toEqual(["field_dropped"]);
    expect(props(parsed(document)).claims).toBeUndefined();
  });

  test("blocks nested more than 32 deep fall back", () => {
    let node: object = md("leaf");
    for (let i = 0; i < 33; i++) node = { id: "g" + i, type: "grid", children: [node] };
    expect(codes(doc([node]))).toEqual(["block_invalid"]);
    expect(JSON.stringify(parsed(doc([node])).root)).toContain('"reason":"block_invalid"');
  });

  test("the security page says so", async () => {
    const page = await Bun.file(import.meta.dir + "/../src/content/docs/security.mdx").text();
    expect(page).toContain("最大値そのものを超えた文書は検証の失敗です");
  });
});

describe("renderer rows", () => {
  // The library does not export its messages, so the test reads them from the source.
  const ja = readFileSync(
    new URL("../../../packages/react/src/i18n/index.ts", import.meta.url),
    "utf8",
  );
  const message = (key: string) => ja.match(new RegExp(`\\b${key}: "([^"]+)"`))![1]!;

  test.each([
    ["unsupported_block", "unsupportedBlock"],
    ["unsupported_chart_type", "unsupportedBlock"],
    ["chart_adapter_error", "error"],
    ["block_invalid", "invalidBlock"],
  ] as const)("%s quotes what the block shows", (code, key) => {
    expect(DIAGNOSTICS[code].shown).toContain(`「${message(key)}」`);
  });

  test.each([
    ["renderer_too_old", "rendererTooOld"],
    ["claim_mismatch", "claimWarning"],
  ] as const)("%s quotes what the screen shows", (code, key) => {
    expect(DIAGNOSTICS[code].shown).toContain(`「${message(key)}」`);
  });

  test("filter_state_invalid drops only the part that does not fit", () => {
    const { filters } = parsed(doc([], { filters: [select("f", { type: "multi_select" })] }));
    // The renderer adds the choices it lists to each filter before it checks a state.
    const listed = filters.map((f) => ({ ...f, options: ["north", "south"] }));
    const { values, diagnostics } = checkFilterState(listed, { f: ["north", "west"] });
    expect(diagnostics.map((d) => d.code)).toEqual(["filter_state_invalid"]);
    expect(values).toEqual({ f: ["north"] });
    expect(DIAGNOSTICS.filter_state_invalid.shown).toBe("その値のうち、合わない部分だけを捨てる");
  });

  const sanitized = (extra: object) => {
    const section = {
      id: "s1",
      type: "section",
      title: "s1",
      props: { collapsible: true },
      children: [md("s1-text")],
    };
    const { root, datasets } = parsed(doc([chart(), section]));
    return sanitizeStateExtras({ switch: {}, sort: {}, ...extra }, root, datasets);
  };

  test("series_state_invalid drops only what does not fit", () => {
    const { state, diagnostics } = sanitized({ hiddenSeries: { b: ["a", "gone"], x: ["a"] } });
    expect(diagnostics.map((d) => d.code)).toEqual([
      "series_state_invalid",
      "series_state_invalid",
    ]);
    expect(state.hiddenSeries).toEqual({ b: ["a"] });
    expect(DIAGNOSTICS.series_state_invalid.shown).toBe("合わない指定だけを捨てる");
  });

  test("section_state_invalid drops only what does not fit", () => {
    const { state, diagnostics } = sanitized({ openSections: { s1: true, gone: true } });
    expect(diagnostics.map((d) => d.code)).toEqual(["section_state_invalid"]);
    expect(state.openSections).toEqual({ s1: true });
    expect(DIAGNOSTICS.section_state_invalid.shown).toBe("合わない指定だけを捨てる");
  });
});
