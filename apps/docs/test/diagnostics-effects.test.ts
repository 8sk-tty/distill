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
import { CASES } from "../../../packages/schema/test/frozen/cases.ts";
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

const fallsBack = (d: ParsedDocument) => expect(statuses(d)).toContain("invalid");

const frozen = (name: string) => CASES[name] as { document: unknown; options?: ParseOptions };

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
    check: (d) => expect(d.meta.timezone).toBeUndefined(),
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
    check: (d) => expect(props(d).legend).toBeUndefined(),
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
    document: doc([insight({ refs: [{ blockId: "gone" }] })]),
    shown: "その参照を外す",
    check: (d) => expect(props(d).refs ?? []).toEqual([]),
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
        children: [md("a")],
      },
    ]),
    shown: "代替表示にならない先頭の候補を表示する",
    check: (d) => expect(statuses(d)).toEqual(["ok"]),
  },
  repeat_invalid: {
    document: doc([
      { id: "r", type: "repeat", dataset: "d", props: { by: "name", template: md("m") } },
    ]),
    shown: BLOCK,
    check: fallsBack,
  },
  filter_invalid: {
    document: doc([], { filters: [{ id: "f", type: "select" }] }),
    shown: "そのフィルタを外す",
    check: (d) => expect(d.filters).toEqual([]),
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
    check: (d) => expect(d.filters.map((f) => f.id)).toEqual(["repeat:r"]),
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
    check: fallsBack,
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
    document: doc([table({ defaultSort: [{ field: "gone", dir: "asc" }] })]),
    shown: "その参照を外す",
    check: (d) => expect(props(d).defaultSort ?? []).toEqual([]),
  },
  format_combination: {
    document: doc([table()], {
      datasets: {
        d: {
          ...DATASET,
          columns: [
            ...DATASET.columns.slice(0, 2),
            { key: "day", type: "date", format: { kind: "date", timeStyle: "short" } },
          ],
        },
      },
    }),
    shown: "その書式を外し、既定の書式にする",
    check: (d) => expect(statuses(d)).toEqual(["ok"]),
  },
  transform_invalid: {
    document: doc([table({}, { transform: { limit: 1 } })], {
      datasets: { d: { type: "ref", sourceKey: "s", columns: DATASET.columns } },
    }),
    shown: "`transform`（またはその一部）を無視する",
    check: (d) => expect(kept(d).transform).toBeUndefined(),
  },
  conditional_format_invalid: {
    document: doc([
      table({ conditionalFormats: [{ column: "name", when: { op: "gt", value: 1 } }] }),
    ]),
    shown: "その条件付き書式を外す",
    check: (d) => expect(statuses(d)).toEqual(["ok"]),
  },
  sparkline_invalid: {
    ...frozen("sparkline of one column"),
    shown: "その sparkline を外す",
    check: (d) => expect(props(d).sparklines ?? []).toEqual([]),
  },
  claim_mismatch: {
    document: doc([claim({ value: 9 })]),
    shown: "そのまま描く。`showClaimWarnings` のときは画面に「数値の確認」の印を出す",
    check: (d) => expect(statuses(d)).toEqual(["ok"]),
  },
  claim_row_not_found: {
    document: doc([claim({ where: { name: "west" } })]),
    shown: "そのまま描く",
    check: (d) => expect(statuses(d)).toEqual(["ok"]),
  },
  claim_invalid: {
    document: doc([claim({ field: "gone" })]),
    shown: "そのまま描く",
    check: (d) => expect(statuses(d)).toEqual(["ok"]),
  },
  claim_unverifiable: {
    document: doc([claim({})], {
      datasets: { d: { type: "ref", sourceKey: "s", columns: DATASET.columns } },
    }),
    shown: "そのまま描く（`ref` のデータセットは照らし合わせない）",
    check: (d) => expect(statuses(d)).toEqual(["ok"]),
  },
  value_too_deep: { ...frozen("nested too deep"), shown: BLOCK, check: () => {} },
  blocks_limit_exceeded: {
    ...frozen("too many blocks"),
    shown: "上限より後のブロックを落とす",
    check: (d) => expect(children(d)).toHaveLength(1),
  },
  dataset_rows_truncated: {
    ...frozen("too many rows"),
    shown: "先頭の上限の行数だけを使う",
    check: (d) => expect(d.truncated?.datasets).toEqual([{ id: "d", rows: true, values: false }]),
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
    check: (d) => expect(kept(d).title).toBeUndefined(),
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
    check: (d) => expect(props(d).claims).toHaveLength(1),
  },
  charts_limit_exceeded: {
    ...frozen("too many charts"),
    shown: "上限より後のグラフは「グラフの数が上限を超えたため、表示していません」になる",
    check: (d) => expect(statuses(d)).toEqual(["ok", "invalid"]),
  },
  diagnostics_truncated: {
    ...frozen("one id used many times"),
    shown: "画面は変わらない（診断の一覧を打ち切った知らせ）",
    check: () => {},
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

  test.each(["filter_state_invalid", "series_state_invalid", "section_state_invalid"] as const)(
    "%s drops only what does not fit",
    (code) => {
      expect(DIAGNOSTICS[code].shown).toContain("だけ");
    },
  );
});
